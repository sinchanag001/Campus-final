
// UniVerse email sender using Resend HTTPS API

async function send({ to, subject, text, html }) {
  if (!to) return false;

  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || 'UniVerse <onboarding@resend.dev>';

  if (!apiKey) {
    console.error('Email not sent: RESEND_API_KEY is missing.');
    return false;
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        ...(html ? { html } : {})
      })
    });

    const result = await response.json();

    if (!response.ok) {
      console.error('Resend email failed:', result);
      return false;
    }

    console.log('Email sent successfully:', result.id);
    return true;

  } catch (error) {
    console.error('Email delivery error:', error.message);
    return false;
  }
}

module.exports = {
  send,
  get enabled() {
    return !!process.env.RESEND_API_KEY;
  }
};
