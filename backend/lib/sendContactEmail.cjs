const { Resend } = require("resend");
const sanitizeHtml = require("sanitize-html");
const logger = require("./logger.cjs");

const resend = new Resend(
  process.env.RESEND_API_KEY
);

function escapeHtml(value) {
  return sanitizeHtml(String(value || ""), {
    allowedTags: [],
    allowedAttributes: {},
  });
}

async function sendContactEmail({
  fromEmail,
  name,
  phone,
  message,
}) {
  const safeName = escapeHtml(
    name || "Not provided"
  );

  const safeEmail = escapeHtml(fromEmail);

  const safePhone = escapeHtml(
    phone || "Not provided"
  );

  const safeSubjectName = escapeHtml(
    name || "Website Visitor"
  );

  const safeMessage = escapeHtml(message);

  const html = `
    <h2>New Contact Request</h2>

    <p>
      <strong>Name:</strong>
      ${safeName}
    </p>

    <p>
      <strong>Email:</strong>
      ${safeEmail}
    </p>

    <p>
      <strong>Phone:</strong>
      ${safePhone}
    </p>

    <h3>Message:</h3>

    <p>${safeMessage}</p>
  `;

  const text = `
New Contact Request

Name: ${name || "Not provided"}
Email: ${fromEmail}
Phone: ${phone || "Not provided"}

Message:
${message}
  `;

  try {
    const { error } =
      await resend.emails.send({
        from: `Website Contact Form <${process.env.EMAIL_FROM}>`,
        to: process.env.SALES_TEAM_EMAIL,
        replyTo: fromEmail,
        subject: `New Contact Message from ${safeSubjectName}`,
        text,
        html,
      });

    if (error) {
      logger.error(
        "Resend email error",
        error
      );

      throw new Error(error.message);
    }

    return true;
  } catch (err) {
    logger.error(
      "Error in sendContactEmail",
      {
        message: err.message,
        stack: err.stack,
      }
    );

    throw err;
  }
}

module.exports = sendContactEmail;