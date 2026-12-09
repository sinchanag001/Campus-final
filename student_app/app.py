import csv
import json
import os
import re
import sqlite3
import click
from flask import Flask, g, jsonify, request

BASE = os.path.dirname(os.path.abspath(__file__))
DB = os.environ.get("DB_PATH", os.path.join(BASE, "timetable.db"))
app = Flask(__name__, static_folder="static", static_url_path="")

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]
START = ["9:20", "10:15", "11:30", "12:25", "2:05", "3:00", "3:55"]
END = ["10:15", "11:10", "12:25", "1:20", "3:00", "3:55", "4:50"]

SUBJECTS = [
    ("S", "Statistics & Probability Distributions", "th"),
    ("J", "Object Oriented Programming using Java", "th"),
    ("L", "Logic Design & Computer Organization", "th"),
    ("D", "Data Structures & Applications", "th"),
    ("O", "Operating System", "th"),
    ("X", "Lab (Java / DS)", "lb"),
    ("Y", "Lab (DS / Java)", "lb"),
    ("C", "Community Project-1", "pj"),
    ("A", "AEC Lab", "ot"),
    ("M", "Additional Mathematics", "ot"),
    ("N", "NSS / PE / Yoga", "ot"),
]
THEORY = ["S", "J", "L", "D", "O"]
MULTI = set("XYACM")


def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys=ON")
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop("db", None)
    if d:
        d.close()


def norm_usn(s):
    s = re.sub(r"[\s-]", "", s.upper())
    return re.sub(r"(\d)T$", r"\1", s)


def parse_lab(v):
    return int(v) if v in ("1", "2", 1, 2) else None


def build_week(section, lab):
    q = db()
    sec = q.execute("SELECT * FROM sections WHERE id=?", (section,)).fetchone()
    if not sec:
        return None
    fac = {r["subject_code"]: r["faculty"] for r in q.execute(
        "SELECT * FROM section_faculty WHERE section=?", (section,))}
    names = {r["code"]: (r["name"], r["kind"])
             for r in q.execute("SELECT * FROM subjects")}
    grid = {}
    for r in q.execute("SELECT day, slot, code FROM timetable WHERE section=?", (section,)):
        grid.setdefault(r["day"], {})[r["slot"]] = r["code"]
    java = {1: sec["java_lab_b1"], 2: sec["java_lab_b2"]}
    java_room = java[lab] if lab else (
        java[1] if java[1] == java[2] else f"{java[1]} or {java[2]}")
    ds_fac = sec["ds_lab_faculty"] or fac.get("D", "")

    def block(code, i, j):
        name, kind = names[code]
        b = {"start": START[i], "end": END[j], "kind": kind,
             "name": name, "faculty": "", "room": "Not listed"}
        if code in THEORY:
            b.update(faculty=fac.get(code, ""), room=sec["class_room"])
        elif code == "C":
            b["room"] = java_room
        elif code in "XY":
            if lab:
                is_java = (code == "X") == (lab == 1)
                b.update(
                    name="Java Lab" if is_java else "DS Lab",
                    room=java_room if is_java else sec["ds_lab_room"],
                    faculty="" if is_java else ds_fac,
                )
            else:
                b1, b2 = ("Java Lab", "DS Lab") if code == "X" else (
                    "DS Lab", "Java Lab")
                b.update(
                    name=f"Batch 1: {b1} / Batch 2: {b2}",
                    room=f"{java_room} / {sec['ds_lab_room']}",
                    faculty="Pick your batch to see just yours",
                )
        return b

    days = []
    for d in range(5):
        row, blocks, i = grid.get(d, {}), [], 0
        while i < 7:
            c = row.get(i, "-")
            j = i
            if c in MULTI:
                while j + 1 < 7 and row.get(j + 1) == c:
                    j += 1
            if c != "-":
                blocks.append(block(c, i, j))
            i = j + 1
        days.append({"day": DAYS[d], "blocks": blocks})
    return {
        "section": section,
        "class_room": sec["class_room"],
        "class_teacher": sec["class_teacher"],
        "faculty": [{"subject": names[c][0], "name": fac.get(c, "")} for c in THEORY]
        + ([{"subject": "Data Structures Lab", "name": sec["ds_lab_faculty"]}]
           if sec["ds_lab_faculty"] else []),
        "lab_batch": lab,
        "days": days,
    }


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/sections")
def sections():
    return jsonify([r["id"] for r in db().execute("SELECT id FROM sections ORDER BY id")])


@app.get("/api/section/<sid>")
def section_week(sid):
    out = build_week(sid.upper(), parse_lab(request.args.get("lab")))
    return (jsonify(out), 200) if out else (jsonify(error="Unknown section"), 404)


@app.get("/api/student/<usn>")
def student(usn):
    u = norm_usn(usn)
    s = db().execute("SELECT * FROM students WHERE usn=?", (u,)).fetchone()
    if not s:
        return jsonify(error=f"USN {u} not found"), 404
    lab = parse_lab(request.args.get("lab")) or s["lab_batch"]
    out = build_week(s["section"], lab)
    if not out:
        return jsonify(error=f"Section for USN {u} not found"), 404
    out["usn"] = u
    out["lab_batch_known"] = s["lab_batch"] is not None
    return jsonify(out)


@app.put("/api/student/<usn>/lab-batch")
def set_lab(usn):
    """Body: {"lab_batch": 1|2|null}. Add auth before exposing this publicly."""
    lab = parse_lab((request.get_json(silent=True) or {}).get("lab_batch"))
    cur = db().execute("UPDATE students SET lab_batch=? WHERE usn=?", (lab, norm_usn(usn)))
    db().commit()
    return (jsonify(ok=True, lab_batch=lab), 200) if cur.rowcount else (jsonify(error="USN not found"), 404)


@app.cli.command("init-db")
def init_db():
    """Create tables and load data/seed.json."""
    with open(os.path.join(BASE, "data", "seed.json")) as f:
        seed = json.load(f)
    con = sqlite3.connect(DB)
    with open(os.path.join(BASE, "schema.sql")) as f:
        con.executescript(f.read())
    con.executemany("INSERT INTO subjects VALUES(?,?,?)", SUBJECTS)
    # faculty order in seed: S, J, L, D, O
    idx = {c: i for i, c in enumerate(THEORY)}
    for sid, s in seed["sections"].items():
        jl = s["jl"] if isinstance(s["jl"], list) else [s["jl"], s["jl"]]
        con.execute(
            "INSERT INTO sections VALUES(?,?,?,?,?,?,?)",
            (sid, s["r"], s["t"], s["dl"], jl[0], jl[1], s.get("dlf")),
        )
        con.executemany(
            "INSERT INTO section_faculty VALUES(?,?,?)",
            [(sid, c, s["f"][idx[c]]) for c in THEORY],
        )
        for d, row in enumerate(seed["timetable"][sid]):
            con.executemany(
                "INSERT INTO timetable VALUES(?,?,?,?)",
                [(sid, d, k, ch) for k, ch in enumerate(row)],
            )
    con.executemany(
        "INSERT INTO students(usn, section) VALUES(?,?)", seed["usn"].items())
    con.commit()
    n = con.execute("SELECT COUNT(*) FROM students").fetchone()[0]
    click.echo(
        f"Database ready: {len(seed['sections'])} sections, {n} students -> {DB}")


@app.cli.command("import-lab-batches")
@click.argument("csv_path")
def import_lab_batches(csv_path):
    """CSV with columns usn,lab_batch (1 or 2) -> updates students."""
    con, ok, miss = sqlite3.connect(DB), 0, []
    with open(csv_path, newline="") as f:
        for r in csv.DictReader(f):
            u, lab = norm_usn(r["usn"]), parse_lab(r["lab_batch"].strip())
            if con.execute("UPDATE students SET lab_batch=? WHERE usn=?", (lab, u)).rowcount:
                ok += 1
            else:
                miss.append(u)
    con.commit()
    click.echo(f"Updated {ok}. Not found: {miss or 'none'}")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("STUDENT_PORT", "5000")), debug=False)
