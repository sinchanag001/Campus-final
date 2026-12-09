// npm i express better-sqlite3
require('dotenv').config();
console.log('SMTP_HOST loaded:', process.env.SMTP_HOST);

const fs = require('fs');
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const { createAvailability, toMin, toHHMM } = require('./availability');
const notify = require('./notify');

const db = new Database('campus.db');

if (!db.prepare("SELECT name FROM sqlite_master WHERE name='faculty'").get()) {
  db.exec(fs.readFileSync('schema.sql', 'utf8'));
  db.exec(fs.readFileSync('seed.sql', 'utf8'));
}

db.exec(fs.readFileSync('schema_booking.sql', 'utf8'));

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const availability = createAvailability(db);
const findSql = db.prepare(fs.readFileSync('find_teacher.sql', 'utf8'));

const istNow = () =>
  new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16);

// One place -> one shape.
const place = (block, room, floor, mapNode, floorSource) =>
  room == null
    ? null
    : {
        block,
        room,
        floor: floor ?? null,
        floorSource: floor == null ? null : floorSource ?? null,
        mapNode: mapNode ?? null
      };

function shape(r) {
  const cabin = place(
    r.cabin_block,
    r.cabin_room,
    r.cabin_floor,
    r.cabin_map_node,
    r.cabin_floor_source
  );

  return {
    id: r.faculty_id,
    name: r.name,
    designation: r.designation,
    mobile: r.mobile,
    email: r.email,
    status: r.status,
    currentClass: r.current_class,
    until: r.until,
    note: r.note,

    cabin: cabin
      ? { assigned: true, ...cabin }
      : {
          assigned: false,
          block: null,
          room: null,
          floor: null,
          floorSource: null,
          mapNode: null,
          label: 'Cabin not assigned'
        },

    currentLocation: place(
      r.current_block,
      r.current_room,
      r.current_floor,
      r.current_map_node,
      r.current_floor_source
    ),

    locationSource: r.location_source,
    locationConfidence: r.location_confidence,
    locationNote: r.location_note
  };
}

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static('public'));

// ================= FACULTY FINDER =================

app.get('/api/teachers/find', (req, res) => {
  const q = (req.query.q || '').trim();

  const freeOnly = ['1', 'true'].includes(
    String(req.query.freeNow || '').toLowerCase()
  );

  const now = req.query.at
    ? String(req.query.at).replace('T', ' ').slice(0, 16)
    : istNow();

  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(now)) {
    return res.status(400).json({
      error: 'Invalid time. Use YYYY-MM-DDTHH:MM'
    });
  }

  const rows = findSql.all({ q, now });

  if (!rows.length) {
    return res.status(404).json({
      error: 'Teacher not found'
    });
  }

  const avail = availability.forTeachers(
    rows.map((r) => r.faculty_id),
    now
  );

  let results = rows.map((r) => ({
    ...shape(r),
    availability: avail.get(r.faculty_id)
  }));

  if (freeOnly) {
    results = results
      .filter(
        (t) =>
          t.availability.freeNow &&
          (t.availability.hasTimetable || t.status === 'AVAILABLE')
      )
      .sort(
        (a, b) =>
          b.availability.remainingMinutes -
            a.availability.remainingMinutes ||
          a.name.localeCompare(b.name)
      );
  }

  res.json({
    at: now,
    freeNowOnly: freeOnly,
    results
  });
});

// ================= MEETING BOOKINGS =================

const LEAD_MIN = 10;
const STEP_MIN = 15;
const MAX_ACTIVE = 3;
const LENGTHS = [15, 30];

const clean = (v, max) =>
  String(v ?? '').trim().slice(0, max);

// ================= EMAIL ACTION TOKENS =================

const EMAIL_ACTION_SECRET = process.env.EMAIL_ACTION_SECRET;

function createEmailActionToken(bookingId, facultyId, action) {
  if (!EMAIL_ACTION_SECRET) {
    throw new Error('EMAIL_ACTION_SECRET is missing from .env');
  }

  const payload = {
    bookingId,
    facultyId,
    action,
    expires: Date.now() + 48 * 60 * 60 * 1000
  };

  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');

  const signature = crypto
    .createHmac('sha256', EMAIL_ACTION_SECRET)
    .update(data)
    .digest('base64url');

  return `${data}.${signature}`;
}

function verifyEmailActionToken(token) {
  if (!EMAIL_ACTION_SECRET || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');

  if (parts.length !== 2) {
    return null;
  }

  const [data, signature] = parts;

  const expected = crypto
    .createHmac('sha256', EMAIL_ACTION_SECRET)
    .update(data)
    .digest();

  let supplied;

  try {
    supplied = Buffer.from(signature, 'base64url');
  } catch {
    return null;
  }

  if (
    supplied.length !== expected.length ||
    !crypto.timingSafeEqual(supplied, expected)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(data, 'base64url').toString('utf8')
    );

    if (!payload.bookingId || !payload.facultyId) {
      return null;
    }

    if (!['confirm', 'decline'].includes(payload.action)) {
      return null;
    }

    if (Date.now() > payload.expires) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

// ================= TEACHER DASHBOARD LINKS =================

{
  const missing = db
    .prepare(`
      SELECT faculty_id
      FROM faculty
      WHERE faculty_id NOT IN (
        SELECT faculty_id FROM faculty_token
      )
    `)
    .all();

  const ins = db.prepare(
    'INSERT INTO faculty_token(faculty_id, token) VALUES (?, ?)'
  );

  for (const r of missing) {
    ins.run(r.faculty_id, crypto.randomBytes(24).toString('hex'));
  }

  if (missing.length) {
    const rows = db
      .prepare(`
        SELECT f.name, f.email, t.token
        FROM faculty f
        JOIN faculty_token t USING (faculty_id)
        ORDER BY f.name
      `)
      .all();

    fs.writeFileSync(
      'teacher_links.csv',
      'name,email,dashboard_link\n' +
        rows
          .map(
            (r) =>
              `"${r.name}","${r.email || ''}",${BASE_URL}/teacher.html#t=${r.token}`
          )
          .join('\n') +
        '\n'
    );

    console.log(
      `Created ${missing.length} teacher dashboard links in teacher_links.csv`
    );
  }
}

// ================= AVAILABLE BOOKING SLOTS =================

function openSlots(facultyId, now, len, maxDays = 99) {
  const a = availability
    .forTeachers([facultyId], now, { withWindows: true })
    .get(facultyId);

  const today = now.slice(0, 10);
  const earliestToday = toMin(now.slice(11, 16)) + LEAD_MIN;

  const busy = db
    .prepare(`
      SELECT slot_date d, start_time s, end_time e
      FROM booking
      WHERE faculty_id = ?
        AND status IN ('PENDING','CONFIRMED')
        AND slot_date >= ?
    `)
    .all(facultyId, today);

  const days = new Map();

  for (const w of a.windows) {
    for (const [s, e] of w.segments) {
      for (
        let t = Math.ceil(toMin(s) / 5) * 5;
        t + len <= toMin(e);
        t += STEP_MIN
      ) {
        if (w.date === today && t < earliestToday) {
          continue;
        }

        if (
          busy.some(
            (x) =>
              x.d === w.date &&
              t < toMin(x.e) &&
              t + len > toMin(x.s)
          )
        ) {
          continue;
        }

        if (!days.has(w.date)) {
          days.set(w.date, {
            date: w.date,
            day: w.day,
            starts: []
          });
        }

        days.get(w.date).starts.push({
          start: toHHMM(t),
          end: toHHMM(t + len)
        });
      }
    }
  }

  return [...days.values()].slice(0, maxDays);
}

// ================= SLOTS API =================

app.get('/api/teachers/:id/slots', (req, res) => {
  const len = LENGTHS.includes(Number(req.query.len))
    ? Number(req.query.len)
    : 15;

  const f = db
    .prepare('SELECT faculty_id, name FROM faculty WHERE faculty_id = ?')
    .get(req.params.id);

  if (!f) {
    return res.status(404).json({
      error: 'Teacher not found'
    });
  }

  res.json({
    teacher: f.name,
    len,
    days: openSlots(f.faculty_id, istNow(), len, 5)
  });
});

// ================= CREATE BOOKING =================

app.post('/api/bookings', (req, res) => {
  const b = req.body || {};

  console.log('BOOKING FORM DATA:', b);

  const len = LENGTHS.includes(Number(b.len))
    ? Number(b.len)
    : 15;

  const name = clean(b.studentName, 80);
  const usn = clean(b.usn, 20).toUpperCase();
  const email = clean(b.email, 120);
  const phone = clean(b.phone, 20);
  const purpose = clean(b.purpose, 300);
  const date = clean(b.date, 10);
  const start = clean(b.start, 5);

  if (name.length < 2 || purpose.length < 3) {
    return res.status(400).json({
      error: 'Enter your name and the reason for the meeting.'
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({
      error: 'Enter a valid email address.'
    });
  }

  if (phone && !/^[0-9+\-\s]{7,20}$/.test(phone)) {
    return res.status(400).json({
      error: 'Enter a valid phone number or leave it blank.'
    });
  }

  const f = db
    .prepare('SELECT faculty_id, name, email FROM faculty WHERE faculty_id = ?')
    .get(Number(b.facultyId));

  if (!f) {
    return res.status(404).json({
      error: 'Teacher not found'
    });
  }

  const now = istNow();

  const open = openSlots(f.faculty_id, now, len).some(
    (d) =>
      d.date === date &&
      d.starts.some((x) => x.start === start)
  );

  if (!open) {
    return res.status(409).json({
      error: 'That time was just taken or is no longer free. Please pick another.'
    });
  }

  const active = db
    .prepare(`
      SELECT COUNT(*) n
      FROM booking
      WHERE student_email = ?
        AND status IN ('PENDING','CONFIRMED')
        AND slot_date >= ?
    `)
    .get(email, now.slice(0, 10)).n;

  if (active >= MAX_ACTIVE) {
    return res.status(429).json({
      error: `You already have ${MAX_ACTIVE} upcoming requests. Wait for a reply or ask for one to be cancelled.`
    });
  }

  const end = toHHMM(toMin(start) + len);

  let id;

  try {
    id = db
      .prepare(`
        INSERT INTO booking(
          faculty_id,
          slot_date,
          start_time,
          end_time,
          student_name,
          student_usn,
          student_email,
          student_phone,
          purpose
        )
        VALUES (?,?,?,?,?,?,?,?,?)
      `)
      .run(
        f.faculty_id,
        date,
        start,
        end,
        name,
        usn || null,
        email,
        phone || null,
        purpose
      ).lastInsertRowid;
  } catch (e) {
    return res.status(409).json({
      error: 'That time was just taken. Please pick another.'
    });
  }

  const who = `${name}${usn ? ' (' + usn + ')' : ''}`;

  db.prepare(`
    INSERT INTO notification(faculty_id, booking_id, message)
    VALUES (?,?,?)
  `).run(
    f.faculty_id,
    id,
    `${who} wants to meet on ${date}, ${start} to ${end}: ${purpose}`
  );

  const acceptToken = createEmailActionToken(
    id,
    f.faculty_id,
    'confirm'
  );

  const rejectToken = createEmailActionToken(
    id,
    f.faculty_id,
    'decline'
  );

  const acceptLink =
    `${BASE_URL}/booking-response?token=${encodeURIComponent(acceptToken)}`;

  const rejectLink =
    `${BASE_URL}/booking-response?token=${encodeURIComponent(rejectToken)}`;

  // Teacher notification email
  notify.send({
    to: 'wrazaonly@gmail.com',

    subject: `Meeting request from ${name} for ${date} ${start}`,

    text: `${who} has requested a meeting.

Date: ${date}
Time: ${start} to ${end}
Reason: ${purpose}
Student email: ${email}

ACCEPT: ${acceptLink}
REJECT: ${rejectLink}`,

    html: `
      <div style="font-family:Arial;padding:20px">
        <h2>New Meeting Request</h2>

        <p><b>Student:</b> ${who}</p>
        <p><b>Date:</b> ${date}</p>
        <p><b>Time:</b> ${start} to ${end}</p>
        <p><b>Reason:</b> ${purpose}</p>
        <p><b>Email:</b> ${email}</p>

        <a href="${acceptLink}"
          style="background:green;color:white;padding:12px 20px;text-decoration:none;border-radius:5px">
          ACCEPT
        </a>

        <a href="${rejectLink}"
          style="background:red;color:white;padding:12px 20px;text-decoration:none;border-radius:5px;margin-left:10px">
          REJECT
        </a>

        <p>Click a button and confirm your decision on the next page.</p>
      </div>
    `
  }).then((ok) => {
    if (ok) {
      db.prepare(
        'UPDATE notification SET emailed = 1 WHERE booking_id = ?'
      ).run(id);
    }
  });

  // Initial acknowledgement to the student
  notify.send({
    to: email,
    subject: `Request sent to ${f.name}`,
    text:
      `Hi ${name},\n\n` +
      `Your request to meet ${f.name} on ${date}, ${start} to ${end} has been sent. ` +
      `You will get another email when they reply.\n`
  });

  res.status(201).json({
    bookingId: id,
    status: 'PENDING',
    date,
    start,
    end,
    teacher: f.name,
    emailsEnabled: notify.enabled
  });
});
// ================= EMAIL ACCEPT / REJECT =================

// Opening the email link only displays a confirmation page.
// It does NOT change the booking yet.

app.get('/booking-response', (req, res) => {
  const payload = verifyEmailActionToken(req.query.token);

  if (!payload) {
    return res.status(400).send(
      'This link is invalid or has expired.'
    );
  }

  const booking = db.prepare(`
    SELECT b.*, f.name AS teacher_name
    FROM booking b
    JOIN faculty f ON f.faculty_id = b.faculty_id
    WHERE b.booking_id = ? AND b.faculty_id = ?
  `).get(payload.bookingId, payload.facultyId);

  if (!booking) {
    return res.status(404).send('Booking not found.');
  }

  if (booking.status !== 'PENDING') {
    return res.send(
      `This appointment has already been ${booking.status.toLowerCase()}.`
    );
  }

  const actionText =
    payload.action === 'confirm' ? 'ACCEPT' : 'REJECT';

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Confirm Appointment Response</title>
    </head>

    <body style="font-family:Arial;text-align:center;padding:40px 15px">

      <h2>Confirm Your Decision</h2>

      <p>Appointment with ${booking.student_name}</p>

      <p>
        ${booking.slot_date},
        ${booking.start_time} to ${booking.end_time}
      </p>

      <h3>
        Are you sure you want to ${actionText} this request?
      </h3>

      <form method="POST" action="/booking-response">

        <input
          type="hidden"
          name="token"
          value="${req.query.token}"
        >

        <button
          type="submit"
          style="
            padding:13px 28px;
            background:#16834a;
            color:white;
            border:0;
            border-radius:6px;
            font-size:16px;
            cursor:pointer
          "
        >
          Confirm ${actionText}
        </button>

      </form>

    </body>
    </html>
  `);
});

// This POST actually updates the booking and sends the student email.

app.post('/booking-response', (req, res) => {
  const payload = verifyEmailActionToken(req.body.token);

  if (!payload) {
    return res.status(400).send(
      'This link is invalid or has expired.'
    );
  }

  const booking = db.prepare(`
    SELECT b.*, f.name AS teacher_name
    FROM booking b
    JOIN faculty f ON f.faculty_id = b.faculty_id
    WHERE b.booking_id = ? AND b.faculty_id = ?
  `).get(payload.bookingId, payload.facultyId);

  if (!booking) {
    return res.status(404).send('Booking not found.');
  }

  if (booking.status !== 'PENDING') {
    return res.status(409).send(
      `This appointment has already been ${booking.status.toLowerCase()}.`
    );
  }

  const status =
    payload.action === 'confirm' ? 'CONFIRMED' : 'DECLINED';

  const result = db.prepare(`
    UPDATE booking
    SET status = ?
    WHERE booking_id = ?
      AND faculty_id = ?
      AND status = 'PENDING'
  `).run(
    status,
    booking.booking_id,
    booking.faculty_id
  );

  if (result.changes !== 1) {
    return res.status(409).send(
      'This appointment has already been responded to.'
    );
  }

  // Send decision email to the student's saved email address.
  notify.send({
    to: booking.student_email,

    subject: `${booking.teacher_name} ${
      status === 'CONFIRMED' ? 'accepted' : 'rejected'
    } your appointment`,

    text:
      `Hi ${booking.student_name},\n\n` +
      `${booking.teacher_name} has ${
        status === 'CONFIRMED' ? 'accepted' : 'rejected'
      } your appointment request.\n\n` +
      `Date: ${booking.slot_date}\n` +
      `Time: ${booking.start_time} to ${booking.end_time}\n\n` +
      `Regards,\nCampus Navigation System`
  }).then((ok) => {
    console.log(
      'Student outcome email:',
      ok ? 'SENT' : 'FAILED'
    );

    console.log(
      'Student email recipient:',
      booking.student_email
    );
  });

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Appointment Response</title>
    </head>

    <body style="font-family:Arial;text-align:center;padding:50px">

      <h2>
        Appointment ${
          status === 'CONFIRMED' ? 'Accepted' : 'Rejected'
        } Successfully
      </h2>

      <p>The student's email address has been notified.</p>

    </body>
    </html>
  `);
});

// ================= END EMAIL ACCEPT / REJECT =================


// ================= TEACHER DASHBOARD API =================

function teacherAuth(req, res, next) {
  const token = req.get('x-teacher-token') || '';

  const row =
    token.length >= 32 &&
    db.prepare(
      'SELECT faculty_id FROM faculty_token WHERE token = ?'
    ).get(token);

  if (!row) {
    return res.status(401).json({
      error: 'This dashboard link is not valid.'
    });
  }

  req.fid = row.faculty_id;
  next();
}

app.get('/api/teacher/me', teacherAuth, (req, res) => {
  const f = db
    .prepare(
      'SELECT name, designation FROM faculty WHERE faculty_id = ?'
    )
    .get(req.fid);

  res.json({
    ...f,
    emailsEnabled: notify.enabled
  });
});

app.get('/api/teacher/bookings', teacherAuth, (req, res) => {
  res.json(
    db.prepare(`
      SELECT
        booking_id id,
        slot_date date,
        start_time start,
        end_time end,
        student_name name,
        student_usn usn,
        student_email email,
        student_phone phone,
        purpose,
        status,
        teacher_note note,
        created_at createdAt
      FROM booking
      WHERE faculty_id = ?
        AND slot_date >= date(?, '-7 days')
      ORDER BY slot_date, start_time
    `).all(req.fid, istNow().slice(0, 10))
  );
});

app.get('/api/teacher/notifications', teacherAuth, (req, res) => {
  const items = db.prepare(`
    SELECT
      notification_id id,
      booking_id bookingId,
      message,
      is_read isRead,
      created_at createdAt
    FROM notification
    WHERE faculty_id = ?
    ORDER BY notification_id DESC
    LIMIT 30
  `).all(req.fid);

  res.json({
    unread: items.filter((i) => !i.isRead).length,
    items
  });
});

app.post('/api/teacher/notifications/read', teacherAuth, (req, res) => {
  db.prepare(
    'UPDATE notification SET is_read = 1 WHERE faculty_id = ?'
  ).run(req.fid);

  res.json({ ok: true });
});

app.post('/api/teacher/bookings/:id/respond', teacherAuth, (req, res) => {
  const action = req.body && req.body.action;

  if (!['confirm', 'decline'].includes(action)) {
    return res.status(400).json({
      error: 'Action must be confirm or decline.'
    });
  }

  const bk = db.prepare(`
    SELECT *
    FROM booking
    WHERE booking_id = ? AND faculty_id = ?
  `).get(req.params.id, req.fid);

  if (!bk) {
    return res.status(404).json({
      error: 'Booking not found'
    });
  }

  if (bk.status !== 'PENDING') {
    return res.status(409).json({
      error: `Already ${bk.status.toLowerCase()}.`
    });
  }

  const status =
    action === 'confirm' ? 'CONFIRMED' : 'DECLINED';

  const note = clean(req.body.note, 300);

  db.prepare(`
    UPDATE booking
    SET status = ?, teacher_note = ?
    WHERE booking_id = ?
  `).run(status, note || null, bk.booking_id);

  const t = db.prepare(
    'SELECT name FROM faculty WHERE faculty_id = ?'
  ).get(req.fid).name;

  notify.send({
    to: bk.student_email,

    subject: `${t} ${
      status === 'CONFIRMED' ? 'confirmed' : 'declined'
    } your meeting request`,

    text:
      `Hi ${bk.student_name},\n\n` +
      `${t} has ${
        status === 'CONFIRMED' ? 'confirmed' : 'declined'
      } your request for ${bk.slot_date}, ` +
      `${bk.start_time} to ${bk.end_time}.` +
      `${note ? '\n\nNote from them: ' + note : ''}\n`
  });

  res.json({
    ok: true,
    status
  });
});


// ================= CAMPUS MAP APIs =================

app.get('/api/map-nodes', (_req, res) => {
  res.json(
    db.prepare(`
      SELECT
        map_node_id AS mapNode,
        block,
        room_no AS room,
        floor,
        kind
      FROM location
      WHERE map_node_id IS NOT NULL
      ORDER BY block, room_no
    `).all()
  );
});

app.get('/api/rooms', (_req, res) => {
  const rows = db.prepare(`
    SELECT
      l.location_id,
      l.block,
      l.room_no,
      l.floor,
      l.floor_source,
      l.map_node_id,
      f.name
    FROM location l
    LEFT JOIN faculty f
      ON f.cabin_location_id = l.location_id
    ORDER BY l.block, l.room_no, f.name
  `).all();

  const rooms = new Map();

  for (const r of rows) {
    if (!rooms.has(r.location_id)) {
      rooms.set(r.location_id, {
        block: r.block,
        room: r.room_no,
        floor: r.floor,
        floorSource: r.floor_source,
        mapNode: r.map_node_id,
        teachers: []
      });
    }

    if (r.name) {
      rooms.get(r.location_id).teachers.push(r.name);
    }
  }

  res.json([...rooms.values()]);
});


// ================= AVAILABILITY OVERRIDES =================

app.post('/api/overrides', (req, res) => {
  const {
    facultyId,
    startAt,
    endAt,
    status,
    locationId = null,
    note = null
  } = req.body;

  const info = db.prepare(`
    INSERT INTO availability_override(
      faculty_id,
      start_at,
      end_at,
      status,
      location_id,
      note
    )
    VALUES (?,?,?,?,?,?)
  `).run(
    facultyId,
    startAt,
    endAt,
    status,
    locationId,
    note
  );

  res.status(201).json({
    overrideId: info.lastInsertRowid
  });
});


// ================= CAMPUS SOS API =================

const sosAlerts = [];

app.post('/api/sos', (req, res) => {
  const { type, location } = req.body || {};

  const alert = {
    id: sosAlerts.length + 1,
    type: type || 'other',
    location: location || null,
    time: new Date().toISOString()
  };

  sosAlerts.push(alert);

  console.log('\n🚨 CAMPUS SOS ALERT 🚨');
  console.log(alert);

  res.status(201).json({
    success: true,
    message: 'SOS alert recorded',
    alertId: alert.id
  });
});

app.get('/api/sos', (req, res) => {
  const key = process.env.SECURITY_KEY;

  if (!key || req.get('x-security-key') !== key) {
    return res.sendStatus(401);
  }

  res.json(sosAlerts);
});

// ================= END CAMPUS SOS API =================


// ================= STUDENT TIMETABLE SERVICE =================

const studentDir = path.join(__dirname, 'student_app');

let studentProcess = null;

function startStudentService() {
  const py =
    process.env.PYTHON ||
    (process.platform === 'win32' ? 'python' : 'python3');

  studentProcess = spawn(py, ['app.py'], {
    cwd: studentDir,

    env: {
      ...process.env,
      DB_PATH: path.join(studentDir, 'timetable.db'),
      STUDENT_PORT: '5000'
    },

    stdio: 'inherit'
  });

  studentProcess.on('error', (err) => {
    console.error(
      'Could not start Student Search Flask service. Install Python requirements and check PYTHON setting.',
      err.message
    );
  });

  studentProcess.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(
        'Student Search service exited with code',
        code
      );
    }
  });
}

app.use('/student-api', (req, res) => {
  const options = {
    hostname: '127.0.0.1',
    port: 5000,

    path: req.originalUrl.replace(/^\/student-api/, ''),

    method: req.method,

    headers: {
      ...req.headers,
      host: '127.0.0.1:5000'
    }
  };

  const proxy = http.request(options, (upstream) => {
    res.writeHead(
      upstream.statusCode || 502,
      upstream.headers
    );

    upstream.pipe(res);
  });

  proxy.on('error', () => {
    res.status(503).json({
      error: 'Student Search service is starting or unavailable. Restart the app after installing requirements.'
    });
  });

  req.pipe(proxy);
});


// ================= START SERVER =================

if (require.main === module) {
  startStudentService();

  app.listen(3000, () => {
    console.log('Open http://localhost:3000');
  });

  const stop = () => {
    if (studentProcess) {
      studentProcess.kill();
    }

    process.exit(0);
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

module.exports = {
  app,
  shape
};