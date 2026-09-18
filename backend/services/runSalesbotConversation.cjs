const {salesLeadStatus} = require('../lib/captureInput.cjs');
const SALESBOT_FLOW = [
  {
    field: "name",
    question: "Step 1 of 7: What is your name?",
  },
  {
    field: "email",
    question: "Step 2 of 7: What is the best email address to contact you?",
  },
  {
    field: "phone",
    question: "Step 3 of 7: What is the best phone number to reach you?",
  },
  {
    field: "company",
    question: "Step 4 of 7: What business or company is this for?",
  },
  {
    field: "projectDetails",
    question:
      "Step 5 of 7: Could you describe the website or project you want built?",
  },
  {
    field: "estimatedBudget",
    question:
      "Step 6 of 7: Do you have a rough budget in mind for the project?",
  },
  {
    field: "timeline",
    question:
      "Step 7 of 7: When would you ideally like the project completed?",
  },
];

function getNextMissingStep(lead) {
  const {missing} = salesLeadStatus(lead);
  return SALESBOT_FLOW.find(step => missing.includes(step.field));
}

function humanizeReply(field, value) {
  if (field === "name") {
    return `Nice to meet you ${value}!`;
  }

  if (field === "email") {
    return `Perfect — we'll use ${value} to send your project details.`;
  }

  if (field === "phone") {
    return `Thanks! That helps in case we need to clarify anything quickly.`;
  }

  if (field === "company") {
    return `${value} sounds like a great business.`;
  }

  if (field === "projectDetails") {
    return `Wonderful.`;
  }

  if (field === "estimatedBudget") {
    return `Great — that helps us recommend the right approach.`;
  }

  if (field === "timeline") {
    return `Thank you.`;
  }

  return "Got it 👍";
}

async function runSalesbotConversation({
  session,
  newlyCapturedField = null,
  newlyCapturedValue = null,
}) {
  if (!session.lead || typeof session.lead !== "object") {
    session.lead = {};
  }

  session.lead = salesLeadStatus(session.lead).data;

  // Intro
  if (!session.introShown && getNextMissingStep(session.lead)) {
    session.introShown = true;

    const firstStep = getNextMissingStep(session.lead);

    session.lastQuestionField = firstStep.field;

    return {
      reply:
        "Great — I can help with that. I just need a few quick details so we can recommend the right solution for your business.\n\n" +
        firstStep.question,
      lead: session.lead,
      done: false,
    };
  }

  let reply = "";

  // Human acknowledgment
  if (newlyCapturedField && newlyCapturedValue) {
    reply +=
      humanizeReply(newlyCapturedField, newlyCapturedValue) + " ";
  }

  // Find next missing field
  const nextStep = getNextMissingStep(session.lead);

  // All done
  if (!nextStep) {
    session.lastQuestionField = null;
    reply +=
      "Awesome! Thanks for sharing those details. Our team will review your project and reach out shortly 🚀";

    return {
      reply,
      lead: session.lead,
      done: true,
    };
  }

  if (nextStep) {
    session.lastQuestionField = nextStep.field;
    reply += nextStep.question;
  }

  return {
    reply,
    lead: session.lead,
    done: false,
  };
}

module.exports = {
  runSalesbotConversation,
};