const SALESBOT_FLOW = [
  { field: "name", question: "Step 1 of 7: What is your name?" },
  { field: "email", question: "Step 2 of 7: What is the best email address to contact you?" },
  { field: "phone", question: "Step 3 of 7: What is the best phone number to reach you?" },
  { field: "company", question: "Step 4 of 7: What business or company is this for?" },
  { field: "projectDetails", question: "Step 5 of 7: Could you describe the website or project you want built?" },
  { field: "estimatedBudget", question: "Step 6 of 7: Do you have a rough budget in mind for the project?" },
  { field: "timeline", question: "Step 7 of 7: When would you ideally like the project completed?" }
];

function extractFieldWithRegex(message, field) {

  if (field === "email") {
    const m = message.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    if (m) return { email: m[0] };
  }

  if (field === "phone") {
    const m = message.match(/(\+?\d[\d\-\(\) ]{7,}\d)/);
    if (m) return { phone: m[0] };
  }

  if (field === "name") {
    if (message.split(" ").length <= 3) {
      return { name: message.trim() };
    }
  }

  if (field === "company") {
    return { company: message.trim() };
  }

  if (field === "projectDetails") {
    return { projectDetails: message.trim() };
  }

  if (field === "estimatedBudget") {
    const m = message.match(/\$?\d+(k|000)?/i);
    if (m) return { estimatedBudget: m[0] };
  }

  if (field === "timeline") {
    return { timeline: message.trim() };
  }

  return {};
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

async function runSalesbotConversation({ session, userMessage }) {

  if (typeof session.currentStep !== "number") {
    session.currentStep = 0;
  }

  if (!session.lead || typeof session.lead !== "object") {
    session.lead = {};
  }

  // INTRO MESSAGE IMPROVEMENT
  if (!session.introShown) {
    session.introShown = true;

    return {
      reply:
        "Great — I can help with that. I just need a few quick details so we can recommend the right solution for your business.\n\n" +
        SALESBOT_FLOW[0].question,
      lead: session.lead,
      done: false
    };
  }

  const step = SALESBOT_FLOW[session.currentStep];

  if (!step) {
    return {
      done: true,
      reply:
        "Awesome! Thanks for sharing those details. Our team will review your project and reach out shortly."
    };
  }

  // ==================================================
  // Extract current field
  // ==================================================

  const extracted = extractFieldWithRegex(userMessage, step.field);

  let capturedField = null;
  let capturedValue = null;

  if (extracted[step.field]) {
    capturedField = step.field;
    capturedValue = extracted[step.field];

    session.lead[capturedField] = capturedValue;
    session.currentStep++;
  }

  const nextStep = SALESBOT_FLOW[session.currentStep];

  let reply = "";

  // ==================================================
  // Human acknowledgement
  // ==================================================

  if (capturedField) {
    reply += humanizeReply(capturedField, capturedValue) + " ";
  }

  // ==================================================
  // Ask next question
  // ==================================================

  if (nextStep) {
    reply += nextStep.question;
  } else {
    reply =
      "Awesome! Thanks for sharing those details. Our team will review your project and reach out shortly 🚀";
  }

  return {
    reply,
    lead: session.lead,
    done: !nextStep
  };
}

module.exports = {
  runSalesbotConversation
};