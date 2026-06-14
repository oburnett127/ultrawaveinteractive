// lib/mailerlead.cjs
const { Resend } = require("resend");

const resend = new Resend(
  process.env.RESEND_API_KEY
);

async function sendNewLeadEmail(lead) {
  const htmlBody = `
    <h2>New Lead from Ultrawave Salesbot</h2>
    <p><strong>Name:</strong> ${lead.name}</p>
    <p><strong>Email:</strong> ${lead.email}</p>
    <p><strong>Phone:</strong> ${lead.phone}</p>
    <p><strong>Company:</strong> ${lead.company || "N/A"}</p>
    <p><strong>Project Details:</strong> ${lead.projectDetails}</p>
    <p><strong>Estimated Budget:</strong> ${lead.estimatedBudget}</p>
    <p><strong>Timeline:</strong> ${lead.timeline || "N/A"}</p>
  `;

  const { error } = await resend.emails.send({
    from: `Ultrawave Salesbot <${process.env.EMAIL_FROM}>`,
    to: process.env.SALES_TEAM_EMAIL,
    subject: `New Lead: ${lead.name}`,
    html: htmlBody,
  });

  if (error) {
    throw new Error(
      `Failed to send lead email: ${error.message}`
    );
  }
}

module.exports = { sendNewLeadEmail };