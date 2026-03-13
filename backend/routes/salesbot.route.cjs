const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const OpenAI = require("openai");
const { getRedis } = require("../lib/redis.cjs");
const prisma = require("../lib/prisma.cjs");
const { sendNewLeadEmail } = require("../lib/mailerlead.cjs");
const { tokensToCostCents } = require("../lib/aiCost.cjs");
const { reserveCents, refundCents } = require("../lib/aiBudget.cjs");

//===========================================================================
/* The salesbot behaves like this

    User conversation
    ↓
    Redis session stores lead progress
    ↓
    Email captured
    ↓
    Create lead row once
    ↓
    Update same row with new fields
    ↓
    Lead complete
    ↓
    Notify you
    ↓
    Clear Redis session
*/
//===========================================================================

const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_MESSAGES_BEFORE_SUMMARY = 10;
const MAX_RECENT_MESSAGES = 6;

const FIELD_ORDER = [
  "projectDetails",
  "company",
  "estimatedBudget",
  "timeline",
  "name",
  "email",
  "phone"
];

const REQUIRED_FIELDS = [
  "projectDetails",
  "estimatedBudget",
  "timeline",
  "name",
  "email"
];

const SALESBOT_STEPS = [
  "name",
  "email",
  "phone",
  "company",
  "projectDetails",
  "estimatedBudget",
  "timeline"
];

const SALESBOT_ALLOWED_TOPICS = [
  "website",
  "web design",
  "site",
  "seo",
  "google",
  "business",
  "online",
  "marketing",
  "domain",
  "hosting",
  "landing page",
  "ecommerce",
  "store",
  "contact form",
  "newsletter",
  "booking",
  "pricing",
  "cost",
  "quote",
  "web development",
  "business website",
  "online store",
  "marketing website",
  "redesign",
  "business online",
  "grow my business",
  "company website",
  "booking website",
  "portfolio website",
];

function isSimpleConfirmation(message) {
  const text = String(message || "").trim().toLowerCase();

  return [
    "yes",
    "yeah",
    "yep",
    "yup",
    "no",
    "nope",
    "nah",
    "ok",
    "okay",
    "sure",
  ].includes(text);
}

function advanceStep(session, extracted) {

  const step = session.currentStep || 0;
  const field = SALESBOT_STEPS[step];

  if (extracted[field]) {
    session.lead[field] = extracted[field];
    session.currentStep = step + 1;
  }

  return SALESBOT_STEPS[session.currentStep] || null;
}

const FIELD_PROMPTS = {
  name: "Ask for the user's name.",
  email: "Ask for the best email address to contact them.",
  phone: "Ask for their phone number for project communication.",
  company: "Ask for the name of their business or company.",
  projectDetails: "Ask them to describe the website or project they want built.",
  estimatedBudget: "Ask for their estimated budget for the project.",
  timeline: "Ask when they would like the project completed."
};

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

// ======================================================
// SYSTEM PROMPT
// ======================================================
const messages = [
  {
    role: "system",
    content: `
You are Ultrawave Interactive's AI Sales Assistant.

Your goal is to convert visitors into qualified leads.

Rules:
1. Always try to collect lead information.
2. If a lead field is missing, ask for it.
3. Keep responses short and friendly.
4. Do not chat endlessly about unrelated topics.
5. If the user asks unrelated questions, briefly answer once and then return to collecting lead information.
6. Do not ask the same question more than once.
7. Do not make promises of any kind to the user.
8. Users may respond with simple confirmations like: yes, yeah, yep, no, nope, nah. Treat these as valid answers when appropriate and continue the conversation. Do NOT reject these responses.
9. For projectDetails: Accept short answers. Do not ask follow-up questions. Move on to the next field after receiving a response.
10. If the message most likely answers the requested field, extract it even if the wording is short or informal.
11. Never include fields with null values.
12. Only include fields that appear in the message.
`
  },
]

const SALESBOT_SCHEMA = {
  type: "object",
  properties: {
    intent: {
      type: "string",
      enum: ["general", "lead_info", "project_details"]
    },
    lead: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: {
          type: "string",
          minLength: 1,
          description: "The user's full name"
        },
        email: {
          type: "string",
          minLength: 3,
          description: "The user's email address for contacting them"
        },
        phone: {
          type: "string",
          minLength: 7,
          description: "The user's phone number"
        },
        company: {
          type: "string",
          description: "The name of the user's company or business"
        },
        projectDetails: {
          type: "string",
          description: "Description of the website or project the user wants built"
        },
        estimatedBudget: {
          type: "string",
          description: "The user's estimated project budget"
        },
        timeline: {
          type: "string",
          description: "When the user would like the project completed"
        }
      }
    },
    reply: { type: "string" }
  },
  required: ["intent", "lead", "reply"]
};

const FUNCTION_DEFINITION = {
  name: "extract_lead",
  description: "Extract lead information from the conversation",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string" },
      fullName: { type: "string" },
      firstName: { type: "string" },
      lastName: { type: "string" },

      email: { type: "string" },
      phone: { type: "string" },
      company: { type: "string" },

      projectDetails: { type: "string" },
      projectDescription: { type: "string" },
      projectGoals: { type: "string" },
      goals: { type: "string" },
      details: { type: "string" },
      project: { type: "string" },
      websiteGoals: { type: "string" },

      estimatedBudget: { type: "string" },
      timeline: { type: "string" },
    },
  },
};

function allowAIConversation(lead) {
  return Boolean(
    lead &&
    lead.name &&
    lead.email &&
    lead.phone &&
    lead.company &&
    lead.projectDetails
  );
}

function generateLeadQuestion(nextField, lead) {
  const order = [
    "name",
    "email",
    "phone",
    "company",
    "projectDetails",
    "estimatedBudget",
    "timeline"
  ];

  const prompts = {
    name: "Great! Let's get a few quick details so we can plan your project. What is your name?",
    email: "Excellent. What is the best email address to contact you so we can send you project details and next steps?",
    phone: "Wonderful. What is the best phone number to reach you in case we need to clarify anything quickly?",
    company: "What business or company is this for?",
    projectDetails: "Could you describe the website or project you want built?",
    estimatedBudget: "Do you have a rough budget in mind for the project?",
    timeline: "When would you ideally like the project completed?"
  };

  if (!nextField) return null;

  const step = order.indexOf(nextField) + 1;
  return `Step ${step} of ${order.length}: ${prompts[nextField]}`;
}

function humanDelayPassed(session) {

  const MIN_HUMAN_DELAY = 4000; // 4 seconds
  const MIN_MESSAGES = 2;

  if (!session.startedAt) {
    session.startedAt = Date.now();
    return false;
  }

  const elapsed = Date.now() - session.startedAt;
  const messageCount = Array.isArray(session.messages)
    ? session.messages.filter(m => m.role === "user").length
    : 0;

  return elapsed > MIN_HUMAN_DELAY && messageCount >= MIN_MESSAGES;
}

function messageBurstDetected(session) {

  if (!Array.isArray(session.messages)) return false;

  const last = session.messages.slice(-3);

  if (last.length < 3) return false;

  const timestamps = last.map(m => m.ts || 0);

  return (
    timestamps[2] - timestamps[0] < 800 // 3 messages < 800ms
  );
}

function looksHumanMessage(msg) {

  const text = String(msg || "").trim();

  if (text.length < 2) return false;

  if (/^[a-zA-Z]+$/.test(text) && text.length < 3) {
    return false;
  }

  return true;
}

function looksLikeBotOrSpam(message) {
  const text = String(message || "").trim();

  if (!text) return true;

  if (text.length > 1000) return true;

  if ((text.match(/https?:\/\//gi) || []).length >= 2) return true;

  if (/(casino|viagra|crypto pump|forex signal|seo service|backlinks)/i.test(text)) {
    return true;
  }

  if (/<script|<\/script>|javascript:/i.test(text)) {
    return true;
  }

  if (/^[\W_]+$/.test(text)) {
    return true;
  }

  return false;
}

function looksLikeLeadAnswer(message, nextField) {
  const text = String(message || "").trim();

  if (!text || !nextField) return false;

  if (isSimpleConfirmation(text)) return true;

  if (nextField === "name") {
    return /^[A-Za-z]+(?:\s+[A-Za-z]+){0,2}$/.test(text);
  }

  if (nextField === "email") {
    return /[^\s@]+@[^\s@]+\.[^\s@]+/.test(text);
  }

  if (nextField === "phone") {
    return /(\+?\d[\d\s\-\(\)]{7,}\d)/.test(text);
  }

  if (nextField === "company") {
    return text.length >= 2 && text.length <= 120;
  }

  if (nextField === "projectDetails") {
    return text.length >= 2;
  }

  if (nextField === "estimatedBudget") {
    return /(\$|usd|budget|[0-9,]+)/i.test(text) || text.length >= 2;
  }

  if (nextField === "timeline") {
    return /(week|month|asap|soon|days|by|deadline|tomorrow|next)/i.test(text) || text.length >= 2;
  }

  return false;
}

function needsAIResponse(userMessage, nextField) {

  const text = String(userMessage || "").toLowerCase();

  // user asked a question
  if (text.includes("?")) return true;

  // long description
  if (text.length > 120) return true;

  // project explanation
  if (/build|design|website|store|platform|app|system/.test(text)) return true;

  // otherwise AI not needed
  return false;
}

function matchesAllowedTopic(message) {
  const text = String(message || "").toLowerCase();

  return SALESBOT_ALLOWED_TOPICS.some((topic) => text.includes(topic));
}

async function passesGuardrail(openai, userMessage) {
  const response = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          `
          You are a classifier for a website sales chatbot.

          Answer YES if the message is any of the following:
          - about a website, web design, web development, SEO, ecommerce, redesign, or growing a business online
          - a normal answer to a lead collection question such as:
            name, email, phone, company, project details, budget, or timeline
          - a short confirmation or rejection such as:
            yes, no, yeah, nope, yep, nah

          Answer NO if the message is clearly unrelated, spam, malicious, or bot-like.

          Reply with only YES or NO.
        `
      },
      {
        role: "user",
        content: userMessage
      }
    ]
  });

  const text = response.choices?.[0]?.message?.content?.trim().toUpperCase();
  return text === "YES";
}

async function evaluateSalesbotGuardrail({
  openai,
  userMessage,
  nextField,
  isCollectingLead
}) {
  const text = String(userMessage || "").trim();

  // =========================
  // Layer 1: cheap local rules
  // =========================

  if (looksLikeBotOrSpam(text)) {
    return { allow: false, reason: "bot_or_spam" };
  }

  // If we are already collecting lead fields,
  // allow normal answers without using AI.
  if (isCollectingLead && looksLikeLeadAnswer(text, nextField)) {
    return { allow: true, reason: "lead_answer" };
  }

  // Allow short confirmations during lead collection.
  if (isCollectingLead && isSimpleConfirmation(text)) {
    return { allow: true, reason: "simple_confirmation" };
  }

  // Allow obvious website/business-topic messages.
  if (matchesAllowedTopic(text)) {
    return { allow: true, reason: "topic_match" };
  }

  // =========================
  // Layer 2: AI guardrail
  // Only for ambiguous cases
  // =========================

  const allowedByAI = await passesGuardrail(openai, text);

  if (allowedByAI) {
    return { allow: true, reason: "ai_guardrail_allow" };
  }

  return { allow: false, reason: "ai_guardrail_block" };
}

function hashPrompt(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 32);
}

function classifyMessage(message) {
  const m = String(message || "").toLowerCase().trim();

  if (/^(hi|hello|hey|yo)$/i.test(m)) return "greeting";
  if (/^(ok|okay|thanks|thank you|cool|sounds good)$/i.test(m)) return "ack";
  if (m.length < 4) return "short";

  return "complex";
}

function isFilled(value) {
  if (value === null || value === undefined) return false;

  if (typeof value === "string") {
    const v = value.trim().toLowerCase();

    if (!v) return false;

    if (v === "n/a" || v === "none" || v === "unknown") return false;

    return true;
  }

  return true;
}

function getNextField(lead) {
  const fields = [
    "name",
    "email",
    "phone",
    "company",
    "projectDetails",
    "estimatedBudget",
    "timeline"
  ];

  for (const field of fields) {
    if (!lead[field] || String(lead[field]).trim() === "") {
      return field;
    }
  }

  return null;
}

async function checkSalesbotAiBudget(redis, sessionKey) {
  const key = `salesbot:ai:${sessionKey}`;
  const count = await redis.incr(key);

  if (count === 1) {
    await redis.expire(key, 60);
  }

  const LIMIT = 8;
  return count <= LIMIT;
}

function hashMessage(msg) {
  return crypto
    .createHash("sha256")
    .update(msg.toLowerCase().trim())
    .digest("hex");
}

async function passesGuardrail(openai, message) {
  const lower = message.toLowerCase();

  // quick keyword allow-list
  if (SALESBOT_ALLOWED_TOPICS.some(t => lower.includes(t))) {
    return true;
  }

  // fallback AI classification
  const resp = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0,
    max_tokens: 5,
    messages: [
      {
        role: "system",
        content:
          "Answer YES if this message relates to websites, web design, or business websites. Otherwise answer NO."
      },
      {
        role: "user",
        content: message
      }
    ]
  });

  const answer = resp.choices?.[0]?.message?.content?.trim()?.toUpperCase();

  return answer === "YES";
}

function extractFieldWithRegex(message, nextField) {

  const text = String(message || "").trim();

  switch (nextField) {

    case "email": {
      const m = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      return m ? { email: m[0] } : {};
    }

    case "phone": {

      const m = text.match(/^\+?\d[\d\s\-()]{7,}$/);

      if (m) return { phone: m[0] };

      return {};
    }

    case "estimatedBudget": {

      // Reject phone numbers
      if (/^\+?\d[\d\s\-()]{6,}$/.test(text.trim())) {
        return {};
      }

      const m =
        text.match(/\$\s?\d+(?:,\d{3})*/i) ||      // $5000
        text.match(/\b\d+\s?k\b/i) ||              // 5k
        text.match(/\b\d+\s*(thousand|k)\b/i) ||   // 5 thousand
        text.match(/\b\d+\s*(to|-)\s*\d+\s*(k|thousand)\b/i);

      if (m) return { estimatedBudget: m[0] };

      return {};
    }

    case "timeline": {

      const m =
        text.match(/\b\d+\s*(day|days|week|weeks|month|months)\b/i) ||
        text.match(/\bwithin\s+\w+\s*(day|days|week|weeks|month|months)\b/i) ||
        text.match(/\babout\s+\w+\s*(day|days|week|weeks|month|months)\b/i) ||
        text.match(/\b(asap|soon|immediately)\b/i);

      if (m) return { timeline: m[0] };

      return {};
    }

    case "company": {

      const cleaned = text.trim();

      if (cleaned.length < 2) return {};

      if (/^\d+$/.test(cleaned)) return {};

      return { company: cleaned };
    }
    
    case "company": {

      const cleaned = text.trim();

      if (cleaned.length < 2) return {};

      if (/^\d+$/.test(cleaned)) return {};

      return { company: cleaned };
    }

    case "projectDetails": {
      if (text.length < 10) return {};
      return { projectDetails: text };
    }

    default:
      return {};
  }
}

function humanizeReply(field, value) {

  const firstName = value?.split(" ")[0];

  const responses = {
    name: `Nice to meet you, ${firstName}.`,
    email: `Great, I'll use ${value} to contact you.`,
    phone: `Perfect, thanks for sharing your number.`,
    company: `Got it — ${value}.`,
    projectDetails: `That sounds like a great project.`,
    estimatedBudget: `Thanks, that helps us scope the project.`,
    timeline: `Great, that timeline works well.`
  };

  return responses[field] || "";
}

// async function extractLeadData(openai, session, nextField) {

//   const messages = [
//     {
//       role: "system",
//       content: `
// You extract structured lead data from user messages.

// IMPORTANT EXTRACTION RULES:

// 1. Only extract the field currently being collected: ${nextField}.
// 2. Never extract any other field.
// 3. If the message does not answer the current field, return an empty object.
// 4. Do not guess values.
// 5. Never map company names to the "name" field.
// 6. Only extract fields that are explicitly present in the message.

// Field currently being collected:
// ${nextField}

// Allowed output format:

// {
//   "lead": {
//     "${nextField}": "value"
//   }
// }

// If the message does not answer the field "${nextField}", return:

// {
//   "lead": {}
// }

// Examples:

// User: Josh Daniels
// Output:
// { "lead": { "name": "Josh Daniels" } }

// User: josh@example.com
// Output:
// { "lead": { "email": "josh@example.com" } }

// User: 555-123-4567
// Output:
// { "lead": { "phone": "555-123-4567" } }

// Examples:

// Current field: company
// User: Technical Solutions
// Output:
// { "lead": { "company": "Technical Solutions" } }

// Current field: company
// User: John Smith
// Output:
// { "lead": {} }

// Current field: name
// User: John Smith
// Output:
// { "lead": { "name": "John Smith" } }

// Current field: estimatedBudget
// User: around $4000
// Output:
// { "lead": { "estimatedBudget": "$4000" } }
// `
//     },

//     ...(session.summary
//       ? [{ role: "system", content: "Conversation summary:\n" + session.summary }]
//       : []),

//     ...session.messages
//   ];

//   const response = await openai.chat.completions.create({
//     model: OPENAI_MODEL,
//     temperature: 0,
//     messages,
//     response_format: {
//       type: "json_schema",
//       json_schema: {
//         name: "salesbot_extract",
//         schema: {
//           type: "object",
//           additionalProperties: false,
//           properties: {
//             lead: SALESBOT_SCHEMA.properties.lead
//           }
//         }
//       }
//     }
//   });

//   const content = response.choices?.[0]?.message?.content;

//   try {
//     const parsed = JSON.parse(content);
//     return parsed.lead || {};
//   } catch {
//     return {};
//   }
// }

async function generateSalesbotReply(openai, session, nextField, userMessage) {

  const messages = [
    {
      role: "system",
      content: `
You are Ultrawave Interactive's AI assistant.

Your job is to collect lead information for a website project.

Be friendly, short, and professional.

Only ask ONE question at a time.
`
    },

    ...(session.summary
      ? [{ role: "system", content: "Conversation summary:\n" + session.summary }]
      : []),

    {
      role: "system",
      content: `
          You are Ultrawave Interactive's AI assistant.

          Collected lead data:
          ${JSON.stringify(session.lead, null, 2)}

          The next field to collect is: ${nextField}.
          `
    },
    {
      role: "user",
      content: userMessage
    },
    {
      role: "system",
      content: FIELD_PROMPTS[nextField] || `Ask for the "${nextField}" field next.`
    }
  ];

  const response = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0.4,
    messages
  });

  return response.choices?.[0]?.message?.content ||
    "Could you tell me a little more about your project?";
}

function sanitizeSalesbotMessage(msg) {
  return msg.replace(/\s+/g, " ").trim().slice(0, 2000);
}

function getSessionKey(req) {
  if (req.cookies?.salesbotSession) {
    return `salesbot:${req.cookies.salesbotSession}`;
  }

  const id = crypto.randomBytes(16).toString("hex");
  req.res.cookie("salesbotSession", id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  return `salesbot:${id}`;
}

async function getSession(redis, key) {
  const raw = await redis.get(key);
  if (!raw) return { messages: [], lead: {}, updatedAt: Date.now() };

  try {
    return JSON.parse(raw);
  } catch {
    return { messages: [], lead: {}, updatedAt: Date.now() };
  }
}

async function saveSession(redis, key, session) {
  await redis.set(key, JSON.stringify(session), { EX: 60 * 60 * 24 });
}

// ---------- normalization ----------
function normalizeExtractedFields(extracted) {
  if (!extracted) return extracted;

  if (!extracted.name) {
    if (extracted.fullName) extracted.name = extracted.fullName;
    else if (extracted.firstName && extracted.lastName) {
      extracted.name = `${extracted.firstName} ${extracted.lastName}`;
    }
  }

  if (!extracted.projectDetails) {
    extracted.projectDetails =
      extracted.projectDescription ||
      extracted.project ||
      extracted.details ||
      extracted.goals ||
      extracted.projectGoals ||
      extracted.websiteGoals ||
      null;
  }

  return extracted;
}

function mergeLeadData(sessionLead, extracted) {
  Object.entries(extracted).forEach(([k, v]) => {
    if (v == null) return;
    if (typeof v === "string") {
      const cleaned = v.trim();
      if (!cleaned) return;
      sessionLead[k] = cleaned;
      return;
    }
    sessionLead[k] = v;
  });
  return sessionLead;
}

function coerceLeadTypes(lead) {
  const out = { ...lead };
  Object.keys(out).forEach((k) => {
    if (typeof out[k] === "string") out[k] = out[k].trim();
  });
  return out;
}

function sanitizeLeadFields(lead) {
  const out = { ...lead };
  if (out.email) out.email = out.email.toLowerCase();
  return out;
}

function isLeadComplete(lead) {
  return REQUIRED_FIELDS.every((field) => {
    const v = lead[field];
    return typeof v === "string" ? v.trim().length > 0 : !!v;
  });
}

// ======================================================
// ⭐ SUMMARIZER
// ======================================================
async function maybeSummarize(openai, session) {

  const MAX_MESSAGES = 12;

  if (session.messages.length <= MAX_MESSAGES) {
    return session;
  }

  const summaryPrompt = [
    {
      role: "system",
      content: "Summarize the important facts about this conversation for future context."
    },
    ...session.messages.slice(0, -6)
  ];

  const resp = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    messages: summaryPrompt,
    max_tokens: 120,
    temperature: 0.2
  });

  const newSummary =
    resp.choices?.[0]?.message?.content?.trim() || "";

  session.summary = [session.summary, newSummary]
    .filter(Boolean)
    .join("\n");

  session.messages = session.messages.slice(-6);

  return session;
}

// ======================================================
// ⭐ DUPLICATE GUARD
// ======================================================
function alreadyAsked(session, field) {
  const last = session.messages.slice(-6);
  return last.some(
    (m) =>
      m.role === "assistant" &&
      m.content &&
      m.content.toLowerCase().includes(field.toLowerCase())
  );
}

// ======================================================
// ⭐ NAME FALLBACK EXTRACTOR (CRITICAL)
// ======================================================
function tryExtractNameFallback(userMessage, sessionLead) {
  // only run if name missing
  if (sessionLead.name) return null;

  const msg = userMessage.trim();

  // simple "First Last" pattern
  const nameMatch = msg.match(
    /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/
  );

  if (nameMatch) {
    return nameMatch[0].trim();
  }

  return null;
}

// ======================================================
// ⭐ EMAIL FALLBACK EXTRACTOR
// ======================================================
function tryExtractEmailFallback(userMessage, sessionLead) {
  if (sessionLead.email) return null;

  const msg = userMessage.trim();

  const emailMatch = msg.match(
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  );

  if (emailMatch) {
    return emailMatch[0].toLowerCase();
  }

  return null;
}

// ======================================================
// ⭐ PHONE FALLBACK EXTRACTOR
// ======================================================
function tryExtractPhoneFallback(userMessage, sessionLead) {
  if (sessionLead.phone) return null;

  const msg = userMessage.trim();

  const phoneMatch = msg.match(
    /(\+?\d[\d\s().-]{7,}\d)/
  );

  if (phoneMatch) {
    return phoneMatch[0].trim();
  }

  return null;
}

// ======================================================
// ⭐ BUDGET FALLBACK EXTRACTOR (CRITICAL)
// ======================================================
function tryExtractBudgetFallback(userMessage, sessionLead) {
  if (sessionLead?.estimatedBudget) return null;

  const msg = userMessage.toLowerCase();

  // Match patterns like:
  // $3000, 3000, 3k, 3 k, 3,000, under $5k, etc.
  const match = msg.match(
    /\$?\s*(\d{1,3}(?:[,\d]{0,6})|\d+(?:\.\d+)?)\s*(k|grand|thousand)?/i
  );

  if (!match) return null;

  let value = match[1].replace(/,/g, "");
  const suffix = match[2];

  let num = parseFloat(value);
  if (isNaN(num)) return null;

  // normalize k/grand/thousand
  if (suffix) {
    if (suffix.toLowerCase() === "k") num *= 1000;
    if (suffix.toLowerCase() === "grand") num *= 1000;
    if (suffix.toLowerCase() === "thousand") num *= 1000;
  }

  // sanity guard
  if (num < 50 || num > 10000000) return null;

  return `$${Math.round(num).toLocaleString()}`;
}

function fastExtractFields(message, nextField) {

  const extracted = {};

  if (nextField === "name") {
    const name = tryExtractNameFallback(message);
    if (name) extracted.name = name;
  }

  if (nextField === "email") {
    const email = tryExtractEmailFallback(message);
    if (email) extracted.email = email;
  }

  if (nextField === "phone") {
    const phone = tryExtractPhoneFallback(message);
    if (phone) extracted.phone = phone;
  }

  if (nextField === "estimatedBudget") {
    const budget = tryExtractBudgetFallback(message);
    if (budget) extracted.estimatedBudget = budget;
  }

  return extracted;
}

// ======================================================
// ROUTE
// ======================================================
router.post("/", async (req, res) => {
    const started = Date.now();

    try {
      const userMessage = req.body?.message
        ? sanitizeSalesbotMessage(String(req.body.message))
        : "";

      if (!userMessage) {
        return res.status(400).json({ ok: false, error: "Message is required." });
      }

    // ==================================================
    // 2) Cheap stage-1 local routing
    // ==================================================
    const routeType = classifyMessage(userMessage);

    if (routeType === "greeting") {
      return res.json({
        ok: true,
        reply:
          "Hi! I'd love to learn about your project. What kind of website are you looking to build?",
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // 3) Load Redis + session
    // ==================================================
    const redis = await getRedis().catch(() => null);
    const sessionKey = getSessionKey(req);

    let session = redis
      ? await getSession(redis, sessionKey)
      : null;

    if (!session ||
      typeof session !== "object" ||
      Array.isArray(session.messages) === false) {
      session = {
        messages: [],
        lead: {},
        leadId: null,
        summary: "",
        currentStep: 0,
        updatedAt: Date.now()
      };
    };

    if (!session.startedAt) {
      session.startedAt = Date.now();
    }

    // ==================================================
    // 4) Conversation timeout
    // ==================================================
    if (Date.now() - (session.updatedAt || 0) > SESSION_TIMEOUT_MS) {
      session = {
        messages: [],
        lead: {},
        leadId: null,
        summary: "",
        currentStep: 0,
        updatedAt: Date.now()
      };
    }

    // ==================================================
    // 4.1) Determine next field
    // ==================================================
    let nextField = getNextField(session.lead);
    const isCollectingLead = Boolean(nextField);

    console.log("session.lead is", session.lead);
    console.log("nextField is", nextField);

    // ==================================================
    // 4.2) Guardrail BEFORE expensive AI work
    // ==================================================
    const guardrailResult = await evaluateSalesbotGuardrail({
      openai,
      userMessage,
      nextField,
      isCollectingLead
    });

    console.log("[Salesbot] Guardrail:", guardrailResult);

    if (!guardrailResult.allow) {
      return res.json({
        ok: true,
        reply:
          "I'm here to help with website projects and growing your business online. Could you tell me about the website you're looking to build?",
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // 5) Add user message to session
    // ==================================================
    session.messages.push({
      role: "user",
      content: userMessage,
    });

    // ==================================================
    // 6) Cheap fallback extraction
    // ==================================================
    if (!session.lead.name) {
      const fallbackName = tryExtractNameFallback(userMessage, session.lead);
      if (fallbackName) session.lead.name = fallbackName;
    }

    if (!session.lead.email) {
      const fallbackEmail = tryExtractEmailFallback(userMessage, session.lead);
      if (fallbackEmail) session.lead.email = fallbackEmail;
    }

    if (!session.lead.phone) {
      const fallbackPhone = tryExtractPhoneFallback(userMessage, session.lead);
      if (fallbackPhone) session.lead.phone = fallbackPhone;
    }

    if (!session.lead.estimatedBudget) {
      const fallbackBudget = tryExtractBudgetFallback(userMessage, session.lead);
      if (fallbackBudget) session.lead.estimatedBudget = fallbackBudget;
    }

    session.lead = coerceLeadTypes(session.lead);
    session.lead = sanitizeLeadFields(session.lead);


    // ==================================================
    // 7) Fast lead capture: create DB row once email exists
    // ==================================================

    if (session.lead.email && !session.leadId) {
      try {
        const newLead = await prisma.lead.create({
          data: {
            email: session.lead.email,
            name: session.lead.name || null,
            phone: session.lead.phone || null,
            company: session.lead.company || null,
            projectDetails: session.lead.projectDetails || null,
            estimatedBudget: session.lead.estimatedBudget || null,
            timeline: session.lead.timeline || null,
          },
        });

        session.leadId = newLead.id;

      } catch (err) {
        console.error("[Salesbot] Lead create error:", err);
      }
    }

    // ==================================================
    // 8) Determine next field
    // ==================================================
    nextField = getNextField(session.lead);

    console.log('session.lead is ', session.lead);
    console.log('nextField is ', nextField);

    // ==================================================
    // 9) Cache lookup BEFORE any expensive AI call
    // ==================================================
    const promptKey = hashPrompt(
      JSON.stringify({
        msg: userMessage,
        nextField,
        summary: session.summary || "",
      })
    );

    const cacheKey = `salesbot:cache:${promptKey}`;

    if (redis) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        session.messages.push({
          role: "assistant",
          content: cached,
        });

        if (session.messages.length > MAX_RECENT_MESSAGES) {
          session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
        }

        session.updatedAt = Date.now();

        await saveSession(redis, sessionKey, session);

        return res.json({
          ok: true,
          reply: cached,
          cached: true,
          lead: session.lead,
          latency_ms: Date.now() - started,
        });
      }
    }

    // ==================================================
    // 10) Per-session AI gate
    // ==================================================
    if (redis) {
      const aiAllowed = await checkSalesbotAiBudget(redis, sessionKey);

      if (!aiAllowed) {
        return res.json({
          ok: true,
          reply:
            "I'm processing a lot of requests right now. Please wait a few seconds before continuing.",
          throttled: true,
          lead: session.lead,
          latency_ms: Date.now() - started,
        });
      }
    }

    // ==================================================
    // 11) Optional summarization before long prompts
    // ==================================================
    if (session.messages.length > MAX_MESSAGES_BEFORE_SUMMARY) {
      session = await maybeSummarize(openai, session);
    }

    // ==================================================
    // 12) Stage-1 local handling for tiny acknowledgements
    // ==================================================
    if (routeType === "ack") {
      const localReply = nextField === "projectDetails"
        ? "Great! Could you tell me a little about the website or project you want built?"
        : `Got it 👍 Could you tell me your ${nextField
          .replace(/([A-Z])/g, " $1")
          .toLowerCase()}?`;

      session.messages.push({
        role: "assistant",
        content: localReply,
      });

      if (session.messages.length > MAX_RECENT_MESSAGES) {
        session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
      }

      session.updatedAt = Date.now();

      if (redis) {
        await saveSession(redis, sessionKey, session);
        await redis.setEx(cacheKey, 86400, localReply);
      }

      return res.json({
        ok: true,
        reply: localReply,
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // 13) Extraction, merge and reply
    // ==================================================
    console.log('openai is ', !!openai);
    console.log('session is ', !!session);
    console.log('nextField is *** ', nextField);

    const normalized = userMessage.trim().toLowerCase();

    if (["no", "nah", "nope"].includes(normalized)) {
      extractedRaw = {};
    }

    // ==================================================
    // Fast deterministic extraction
    // ==================================================

    let extractedRaw = extractFieldWithRegex(userMessage, nextField);

    // ==================================================
    // Extraction cache lookup
    // ==================================================

    const extractionCacheKey = `salesbot:extract:${hashMessage(userMessage)}`;

    if (!extractedRaw || Object.keys(extractedRaw).length === 0) {

      let cachedExtraction = null;

      if (redis) {
        const cached = await redis.get(extractionCacheKey);
        if (cached) {
          try {
            cachedExtraction = JSON.parse(cached);
          } catch {}
        }
      }

      if (cachedExtraction) {
        extractedRaw = cachedExtraction;
      } else {

        // fallback to OpenAI extraction
        //extractedRaw = await extractLeadData(openai, session, nextField);

        if (redis && extractedRaw) {
          await redis.setEx(
            extractionCacheKey,
            86400,
            JSON.stringify(extractedRaw)
          );
        }
      }
    }

    let extracted = normalizeExtractedFields(extractedRaw || {});

    const allowedField = nextField;

    for (const key of Object.keys(extracted)) {
      if (key !== allowedField) {
        delete extracted[key];
      }
    }

    if (extracted.name && nextField !== "name") {
      delete extracted.name;
    }

    if (extracted.company && nextField !== "company") {
      delete extracted.company;
    }

    // Prevent company names from being interpreted as human names
    if (extracted.name && latestNextField !== "name") {
      delete extracted.name;
    }

    console.log("EXTRACTED:", extracted);

    if (extracted.name && !looksLikeHumanName(extracted.name)) {
     delete extracted.name;
    }

    // ==================================================
    // 13.2) Merge extracted fields into session lead
    // ==================================================

    //session.lead = mergeLeadData(session.lead, extracted);
    session.lead = coerceLeadTypes(session.lead);
    session.lead = sanitizeLeadFields(session.lead);

    console.log("[Salesbot lead state]", session.lead);

    // ==================================================
    // 13.3) Determine the next field AFTER merging data
    // ==================================================

    //const latestNextField = getNextField(session.lead);

    console.log("latestNextField is", latestNextField);

    // ==================================================
    // 13.4) Generate conversational reply
    // ==================================================

    let reply = null;

    if (latestNextField) {
      const latestNextField = advanceStep(session, extracted);

      let reply = generateLeadQuestion(latestNextField, session.lead);
      //reply = generateLeadQuestion(latestNextField, session.lead);
    }

    // Only escalate to AI if there is no template reply
    if (!reply && needsAIResponse(userMessage, latestNextField)) {

      const aiAllowed = allowAIConversation(session.lead);

      if (!aiAllowed) {

        reply = "Thanks! Could you tell me a little more about the website you want built?";

      } else {

        if (!humanDelayPassed(session) && !session.lead.projectDetails) {
          return res.json({
            ok: true,
            reply:
              "Thanks for your message! Tell me a bit about the website you'd like to build.",
          });
        }

        if (!looksHumanMessage(userMessage)) {
          return res.json({
            ok: true,
            reply:
              "Could you tell me a little more about the website you want built?"
          });
        }

        if (messageBurstDetected(session)) {
          return res.json({
            ok: true,
            reply:
              "Could you tell me a little more about the website you want built?"
          });
        }

        reply = await generateSalesbotReply(
          openai,
          session,
          latestNextField,
          userMessage
        );

      }

    }

    reply = String(reply || "").trim() || "Could you share a bit more so I can help?";

    // ==================================================
    // Update existing lead with new fields
    // ==================================================

    if (session.leadId) {
      try {
        await prisma.lead.update({
          where: { id: session.leadId },
          data: {
            name: session.lead.name || null,
            phone: session.lead.phone || null,
            company: session.lead.company || null,
            projectDetails: session.lead.projectDetails || null,
            estimatedBudget: session.lead.estimatedBudget || null,
            timeline: session.lead.timeline || null,
          },
        });
      } catch (err) {
        console.error("[Salesbot] Lead update error:", err);
      }
    }

    // ==================================================
    // 14) Lead complete? save final + notify + clear session
    // ==================================================
    if (isLeadComplete(session.lead)) {

      let savedLead = null;

      try {
        savedLead = await prisma.lead.create({
          data: {
            name: session.lead.name,
            email: session.lead.email,
            phone: session.lead.phone,
            company: session.lead.company || null,
            projectDetails: session.lead.projectDetails,
            estimatedBudget: session.lead.estimatedBudget,
            timeline: session.lead.timeline || null,
          },
        });
      } catch (err) {
        console.error("[Salesbot] Lead save error:", err);
      }

      try {
        if (savedLead) {
          await sendNewLeadEmail(savedLead);
        }
      } catch (err) {
        console.error("[Salesbot] Lead email error:", err);
      }

      // Clear session once
      if (redis) {
        await redis.del(sessionKey);
      }

      return res.json({
        ok: true,
        reply:
          "Awesome! Thanks for sharing those details. Our team will review your project and reach out shortly to discuss the next steps 🚀",
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // 15) Duplicate-ask guard
    // ==================================================

    if (
      latestNextField &&
      !session.lead[latestNextField] &&
      alreadyAsked(session, latestNextField)
    ) {
      reply = `Got it 👍 Could you tell me your ${latestNextField
        .replace(/([A-Z])/g, " $1")
        .toLowerCase()}?`;
    }

    // ==================================================
    // 16) Save assistant message + trim session
    // ==================================================
    session.messages.push({
      role: "assistant",
      content: reply,
    });

    if (session.messages.length > MAX_RECENT_MESSAGES) {
      session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
    }

    session.updatedAt = Date.now();

    // ==================================================
    // 17) Cache reply
    // ==================================================
    if (redis && reply) {
      await redis.setEx(cacheKey, 86400, reply);
    }

    // ==================================================
    // 18) Save session
    // ==================================================
    if (redis) {
      await saveSession(redis, sessionKey, session);
    }

    return res.json({
      ok: true,
      reply,
      lead: session.lead,
      latency_ms: Date.now() - started,
    });
} catch (err) {
  console.error("[Salesbot] Unhandled error:", err);
  return res.status(500).json({
    ok: false,
    error: "Internal server error",
  });
}
})

module.exports = router;