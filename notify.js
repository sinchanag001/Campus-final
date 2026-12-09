
// Email sender
// Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS,
// MAIL_FROM and SMTP_SECURE in your .env file.

let transporter = null;

console.log('SMTP enabled:', !!process.env.SMTP_HOST);

if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
  try {
    transporter = require('nodemailer').createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === '1',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });
  } catch (e) {
    console.warn('nodemailer not available:', e.message);
  }
}

async function send({ to, subject, text, html }) {
  if (!to) return false;

  if (!transporter) {
    console.log(`[email not sent] to=${to} | ${subject}`);
    return false;
  }

  try {
    await transporter.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      ...(html ? { html } : {})
    });
    return true;
  } catch (e) {
    console.error('email failed:', e.message);
    return false;
  }
}

module.exports = { send, enabled: !!transporter };
