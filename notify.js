
// UniVerse email sender using Mailjet API

async function send({ to, subject, text, html }) {
  if (!to) return false;

  const apiKey = process.env.MAILJET_API_KEY;
  const secretKey = process.env.MAILJET_SECRET_KEY;
  const fromEmail = process.env.MAILJET_FROM_EMAIL;
  const fromName = process.env.MAILJET_FROM_NAME || 'UniVerse';

  if (!apiKey || !secretKey || !fromEmail) {
    console.error('Mailjet environment variables are missing.');
    return false;
  }

  try {
    const response = await fetch(
      'https://api.mailjet.com/v3.1/send',
      {
        method: 'POST',
        headers: {
          'Authorization':
            'Basic ' + Buffer.from(`${apiKey}:${secretKey}`).toString('base64'),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          Messages: [{
            From: {
              Email: fromEmail,
              Name: fromName
            },
            To: [{ Email: to }],
            Subject: subject,
            TextPart: text || '',
            ...(html ? { HTMLPart: html } : {})
          }]
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      console.error('Mailjet email failed:', result);
      return false;
    }

    const message = result.Messages?.[0];

    if (message?.Status !== 'success') {
      console.error('Mailjet rejected email:', result);
      return false;
    }

    console.log('Mailjet email sent successfully:', to);
    return true;

  } catch (error) {
    console.error('Mailjet delivery error:', error.message);
    return false;
  }
}

module.exports = {
  send,
  get enabled() {
    return !!(
      process.env.MAILJET_API_KEY &&
      process.env.MAILJET_SECRET_KEY &&
      process.env.MAILJET_FROM_EMAIL
    );
  }
};
