const express = require("express");
const router = express.Router();
const OpenAI = require("openai");
const { getRedis } = require("../lib/redis.cjs");
const prisma = require("../lib/prisma.cjs");
const { sendNewLeadEmail } = require("../lib/mailerlead.cjs");
const { runSalesbotConversation } = require("../services/runSalesbotConversation.cjs");
const crypto = require("crypto");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const SESSION_TIMEOUT_MS = 10 * 60 * 1000
const MAX_MESSAGES_BEFORE_SUMMARY = 10;
const MAX_RECENT_MESSAGES = 6;

function hasValidValue(value) {
  if (value === undefined || value === null) {
    return false;
  }

  const cleaned = String(value).trim();

  if (!cleaned) {
    return false;
  }

  const invalidValues = [
    "not specified",
    "not provided",
    "unknown",
    "n/a",
    "na",
    "none",
    "null",
    "undefined",
  ];

  return !invalidValues.includes(cleaned.toLowerCase());
}

function getNextMissingStep(lead = {}) {
  return SALESBOT_FLOW.find((step) => {
    return !hasValidValue(lead[step.field]);
  });
}

function cleanExtractedFields(data = {}) {
  const cleaned = {};

  for (const [key, value] of Object.entries(data)) {
    if (!hasValidValue(value)) {
      continue;
    }

    cleaned[key] = String(value).trim();
  }

  return cleaned;
}

const SALESBOT_FLOW = [
  { field: "name", question: "Step 1 of 7: What is your name?" },
  { field: "email", question: "Step 2 of 7: What is the best email address to contact you?" },
  { field: "phone", question: "Step 3 of 7: What is the best phone number to reach you?" },
  { field: "company", question: "Step 4 of 7: What business or company is this for?" },
  { field: "projectDetails", question: "Step 5 of 7: Could you describe the website or project you want built (min. of 40 characters)?" },
  { field: "estimatedBudget", question: "Step 6 of 7: Do you have a rough budget in mind for the project?" },
  { field: "timeline", question: "Step 7 of 7: When would you ideally like the project completed?" }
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

function normalizeMessage(msg) {
  return msg
    .toLowerCase()
    .replace(/\bone\b/g, "1")
    .replace(/\btwo\b/g, "2")
    .replace(/\bthree\b/g, "3")
    .replace(/\bfour\b/g, "4")
    .replace(/\bfive\b/g, "5")
    .replace(/\bsix\b/g, "6")
    .replace(/\bseven\b/g, "7")
    .replace(/\beight\b/g, "8")
    .replace(/\bnine\b/g, "9")
    .replace(/\bten\b/g, "10")
    .trim();
}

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

function messageTooFast(session) {

  const MIN_HUMAN_DELAY = 1200;

  if (!session.lastMessageAt) {
    session.lastMessageAt = Date.now();
    return false;
  }

  const delta = Date.now() - session.lastMessageAt;
  session.lastMessageAt = Date.now();

  return delta < MIN_HUMAN_DELAY;
}

function messageBurstDetected(session) {

  const WINDOW = 10000; // 10 seconds
  const LIMIT = 6;

  if (!session.messageTimes) session.messageTimes = [];

  const now = Date.now();

  session.messageTimes.push(now);

  session.messageTimes =
    session.messageTimes.filter(t => now - t < WINDOW);

  return session.messageTimes.length > LIMIT;
}

function repeatedMessage(session, userMessage) {

  if (!session.lastMessages) session.lastMessages = [];

  const normalized = userMessage.trim().toLowerCase();

  session.lastMessages.push(normalized);

  if (session.lastMessages.length > 5) {
    session.lastMessages.shift();
  }

  const duplicates =
    session.lastMessages.filter(m => m === normalized).length;

  return duplicates >= 3;
}

function detectBotTraffic(session, userMessage) {

  if (messageTooFast(session)) {
    return true;
  }

  if (messageBurstDetected(session)) {
    return true;
  }

  if (repeatedMessage(session, userMessage)) {
    return true;
  }

  return false;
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
    return /^\+?\d[\d\s\-\(\)]{7,}\d$/.test(text);
  }

  if (nextField === "company") {

    // Reject email-like strings
    if (/@/.test(text)) return false;

    // Reject phone-like strings
    if (/^\+?\d[\d\s\-\(\)]{7,}\d$/.test(text)) return false;

    // Reject mostly-numeric input
    const digitCount = (text.match(/\d/g) || []).length;
    
    if (digitCount > 3) return false;

    // must contain at least one letter
    if (!/[a-zA-Z]/.test(text)) return false;

    return text.length >= 2 && text.length <= 120;
  }

  if (nextField === "projectDetails") {
    return text.length >= 2;
  }

  if (nextField === "estimatedBudget") {
    return /(\$|usd|budget|[0-9,]+)/i.test(text) || text.length >= 2;
  }

  if (nextField === "timeline") {
    return /(week|month|asap|soon|days|by|deadline|tomorrow|next|year)/i.test(text) || text.length >= 2;
  }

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
  isCollectingLead,
  sessionHeader,
  redis
}) {
  const text = String(userMessage || "").trim();

  // =========================
  // Layer 1: cheap local rules
  // =========================

  if (looksLikeBotOrSpam(text)) {
    logger.info('bot or spam detected');

    return { allow: false, reason: "bot_or_spam" };
  }

  // If we are already collecting lead fields, allow normal answers without using AI.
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

  // --------------------------------------------------
  // AI COST PROTECTION
  // --------------------------------------------------

  const aiKey = `salesbotAI:${sessionHeader}`;

  const aiCount = await redis.incr(aiKey);

  if (aiCount === 1) {
    await redis.expire(aiKey, 600);
  }

  if (aiCount > 5) {
    logger.warn("[Salesbot] AI limit reached");

    return { allow: true, reason: "ai_limit_reached" };
  }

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
  if (/^(ok|okay|thanks|thank you|cool|sounds good|ty|great)$/i.test(m)) return "ack";
  if (m.length < 4) return "short";

  return "complex";
}

async function checkSalesbotAiBudget(redis, sessionKey) {
  const key = `salesbot:ai:${sessionKey}`;
  const count = await redis.incr(key);

  if (count === 1) {
    await redis.expire(key, 60);
  }

  const LIMIT = 11;
  return count <= LIMIT;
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

function sanitizeSalesbotMessage(msg) {
  return msg.replace(/\s+/g, " ").trim().slice(0, 2000);
}

function getSessionKey(req, res) {
  let sessionId = req.cookies?.salesbot_session;

  if (!sessionId) {
    sessionId = require("crypto").randomUUID();

    res.cookie("salesbot_session", sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
    });
  }

  return `salesbot:${sessionId}`;
}

async function saveSession(redis, sessionKey, session) {
  await redis.set(sessionKey, JSON.stringify(session), { EX: 3600 });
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

function extractLeadFields(userMessage, sessionLead = {}) {
  const msg = userMessage.trim();
  const lower = msg.toLowerCase();

  const out = {};

  // =========================
  // EMAIL
  // =========================
  if (!sessionLead.email) {
    const m = msg.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    if (m) out.email = m[0].toLowerCase();
  }

  // =========================
  // PHONE
  // =========================
  if (!sessionLead.phone) {
    const m = msg.match(/(\+?\d[\d\-\(\) ]{7,}\d)/);
    if (m) out.phone = m[0].trim();
  }

  // =========================
  // NAME (simple "First Last")
  // =========================
  if (!sessionLead.name) {
    const m = msg.match(/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/);
    if (m) out.name = m[0].trim();
  }

  // =========================
  // COMPANY
  // =========================
  if (!sessionLead.company) {
    let m = msg.match(
      /\b(my company is|company is|it'?s called|we'?re called)\s+(.{2,60})$/i
    );
    if (m) {
      out.company = m[2].trim();
    }
  }

  // =========================
  // BUDGET
  // =========================
  if (!sessionLead.estimatedBudget) {
    let m = msg.match(/\$\s?\d{3,6}/);
    if (m) out.estimatedBudget = m[0];

    m = msg.match(/\b(\d{3,6})\s?(usd|dollars)?\b/i);
    if (!out.estimatedBudget && m) out.estimatedBudget = m[1];
  }

  // =========================
  // TIMELINE
  // =========================
  if (!sessionLead.timeline) {
    if (/\b(asap|urgent|immediately)\b/i.test(msg)) {
      out.timeline = "ASAP";
    } else {
      let m = msg.match(/\b\d{1,2}\s*(days?|weeks?|months?)\b/i);
      if (m) out.timeline = m[0];

      m = msg.match(/\b\d{1,2}\s*-\s*\d{1,2}\s*(days?|weeks?|months?)\b/i);
      if (!out.timeline && m) out.timeline = m[0];

      m = msg.match(/\bby\s+(next\s+)?(week|month|year|[a-z]+)\b/i);
      if (!out.timeline && m) out.timeline = m[0];
    }
  }

 // =========================
  // PROJECT DETAILS (FIXED)
  // =========================
  if (!sessionLead.projectDetails) {
    if (
      /\b(i need|i want|looking for|build|create|develop)\b/i.test(msg) ||
      (msg.length > 40 && msg.split(" ").length > 6)
    ) {
      out.projectDetails = msg;
    }
  }

  return out;
}

function applyStepFallback({ session, userMessage }) {
  if (!session || !session.lead) return;

  const field = session.lastQuestionField;

  if (!field) return;

  const rawMsg = userMessage.trim();
  const msg = normalizeMessage(rawMsg);

  if (!msg) return;

  // If already filled, do not overwrite it
  if (hasValidValue(session.lead[field])) return;

  switch (field) {
    case "name": {
      if (
        rawMsg.includes("@") ||
        /\d/.test(rawMsg) ||
        rawMsg.length < 2 ||
        rawMsg.length > 50
      ) {
        break;
      }

      const parts = rawMsg.split(/\s+/).filter(Boolean);

      if (parts.length >= 1 && parts.length <= 4) {
        session.lead.name = parts
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
          .join(" ");
      }

      break;
    }

    case "email": {
      const m = rawMsg.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);

      if (m) {
        session.lead.email = m[0].toLowerCase();
      }

      break;
    }

    case "phone": {
      const m = rawMsg.match(/(\+?\d[\d\-\(\) ]{7,}\d)/);

      if (m) {
        session.lead.phone = m[0].trim();
      }

      break;
    }

    case "company": {
      if (
        rawMsg.length >= 2 &&
        rawMsg.length <= 80 &&
        !rawMsg.includes("@") &&
        !/\d{3}[-.\s]?\d{3}/.test(rawMsg)
      ) {
        session.lead.company = rawMsg.replace(/[.,!?]+$/, "");
      }

      break;
    }

    case "projectDetails": {
      if (rawMsg.length >= 10) {
        session.lead.projectDetails = rawMsg;
      }

      break;
    }

    case "estimatedBudget": {
      let m;

      // $6000
      m = rawMsg.match(/\$\s?\d{3,7}/);

      if (m) {
        session.lead.estimatedBudget = m[0].trim();
        break;
      }

      // 6k / 2.5k
      m = rawMsg.match(/\b(\d+(?:\.\d+)?)\s*k\b/i);

      if (m) {
        const num = Math.round(parseFloat(m[1]) * 1000);
        session.lead.estimatedBudget = String(num);
        break;
      }

      // 6000
      m = rawMsg.match(/\b\d{3,7}\b/);

      if (m) {
        session.lead.estimatedBudget = m[0];
        break;
      }

      // Accept non-numeric budget answers too
      if (
        /\b(not sure|unsure|flexible|open|no budget|don't know|do not know|need quote|quote|estimate)\b/i.test(
          rawMsg
        )
      ) {
        session.lead.estimatedBudget = rawMsg;
      }

      break;
    }

    case "timeline": {
      let m;

      if (/\b(asap|urgent|immediately)\b/i.test(rawMsg)) {
        session.lead.timeline = "ASAP";
        break;
      }

      // within one month / within 2 weeks
      m = rawMsg.match(
        /\bwithin\s+((?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:day|days|week|weeks|month|months))\b/i
      );

      if (m) {
        session.lead.timeline = `within ${m[1]}`;
        break;
      }

      // one month / 2 weeks
      m = rawMsg.match(
        /\b((?:one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:day|days|week|weeks|month|months))\b/i
      );

      if (m) {
        session.lead.timeline = m[1];
        break;
      }

      break;
    }

    default:
      break;
  }
}

// ======================================================
// THE ACTUAL ROUTE *********************
// ======================================================
router.post("/", asyncHandler(async (req, res) => {
  const started = Date.now();

  try {
    const { message } = req.body;

    const token = req.get("X-Salesbot-Token");
    const sessionHeader = req.get("X-Salesbot-Session");

    if (!token) {
      console.log('missing X-Salesbot-Token');
      return res.status(403).json({ error: "missing token" });
    }

    if (!sessionHeader) {
      return res.status(400).json({ error: "missing session header" });
    }

    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "invalid message" });
    }

    const redis = await getRedis();

    // token → stored session
    const storedSession = await redis.get(`salesbotToken:${token}`);

    if (!storedSession) {
      console.log('!storedSession');
      return res.status(403).json({ error: "invalid token" });
    }

    // prevent token reuse across sessions
    if (storedSession !== sessionHeader) {
      console.log('storedSession !== sessionHeader');
      return res.status(403).json({ error: "session mismatch" });
    }

    redis.expire(`salesbotToken:${token}`, 600).catch(() => {});

    const cleanMessage = message.trim();

    if (!cleanMessage) {
      return res.status(400).json({ error: "empty message" });
    }
  
    const userMessage = message ? sanitizeSalesbotMessage(String(message)) : "";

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
    const sessionId = req.get("X-Salesbot-Session");
    const sessionKey = getSessionKey(req, res);

    // -----------------------------
    // Load session
    // -----------------------------
    let session = null;

    const raw = await redis.get(sessionKey);

    if (raw) {
      session = JSON.parse(raw);
    }

    // -----------------------------
    // Normalize session (NO reset)
    // -----------------------------
    if (!session || typeof session !== "object") {
      session = {};
      session.budgetTimelineNotSent = true;
    }

    if (!Array.isArray(session.messages)) {
      session.messages = [];
    }

    if (!session.lead || typeof session.lead !== "object") {
      session.lead = {};
    }

    if (typeof session.introShown !== "boolean") {
      session.introShown = false;
    }

    if (typeof session.summary !== "string") {
      session.summary = "";
    }

    if (!session.startedAt) {
      session.startedAt = Date.now();
    }

    if(!session.budgetTimelineNotSent) {
      session.budgetTimelineNotSent = true;
    }

    // -----------------------------
    // Conversation timeout
    // -----------------------------
    const now = Date.now();

    if (now - (session.updatedAt || 0) > SESSION_TIMEOUT_MS) {

      session = {
        messages: [],
        lead: {},
        leadId: null,
        summary: "",
        introShown: false,
        updatedAt: now,
        startedAt: now,
      };
    }

    // IMPORTANT: update AFTER timeout check
    session.updatedAt = now;

    if (detectBotTraffic(session, userMessage)) {
        return res.json({
          ok: true,
          reply:
            "Please take a moment before sending another message so I can assist you properly.",
          blocked: true
        });
    }

    if (!sessionId) {
      return res.status(400).json({ error: "Missing session" });
    }

  // ==================================================
  // 4.1) Determine next field from step engine
  // ==================================================

    const nextStep = getNextMissingStep(session.lead);

    const nextField = nextStep?.field || null;

    const isCollectingLead = Boolean(nextField);

    // ==================================================
    // 4.2) Guardrail BEFORE expensive AI work
    // ==================================================
    const guardrailResult = await evaluateSalesbotGuardrail({ openai, userMessage, nextField, isCollectingLead, sessionHeader, redis });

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
    
    // Important:
    // Do not run broad extraction during the strict FSM flow.
    // It can accidentally fill future fields and cause skipped questions.
    // applyStepFallback() captures only the field that was actually asked.
    
    // const extracted = extractLeadFields(
    //   userMessage,
    //   session.lead
    // );

    // const cleanedExtracted = cleanExtractedFields(extracted);

    // Object.assign(session.lead, cleanedExtracted);

    const currentStep = getNextMissingStep(session.lead);

    const field = currentStep?.field;

    if (field === "company" && !session.lead.company) {
      const msg = userMessage.trim();

      // Accept simple company names ONLY when we are on company step
      if (
        msg.length >= 2 &&
        msg.length <= 80 &&
        !msg.includes("@") &&
        !/\d{3}[-.\s]?\d{3}/.test(msg)
      ) {
        session.lead.company = msg;
      }
    }

    session.lead = coerceLeadTypes(session.lead);
    session.lead = sanitizeLeadFields(session.lead);

    // ==================================================
    // 8) Cache lookup BEFORE any expensive AI call
    // ==================================================
    const promptKey = hashPrompt(
      JSON.stringify({
        msg: userMessage,
        nextField,
        summary: session.summary || "",
      })
    );

    const cacheKey = `salesbot:cache:${promptKey}`;

    // if (redis) {
    //   const cached = await redis.get(cacheKey);

    //   if (cached) {
    //     session.messages.push({
    //       role: "assistant",
    //       content: cached,
    //     });

    //     if (session.messages.length > MAX_RECENT_MESSAGES) {
    //       session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
    //     }

    //     session.updatedAt = Date.now();

    //     await saveSession(redis, sessionKey, session);

    //     return res.json({
    //       ok: true,
    //       reply: cached,
    //       cached: true,
    //       lead: session.lead,
    //       latency_ms: Date.now() - started,
    //     });
    //   }
    // }

    // ==================================================
    // 9) Per-session AI gate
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
    // 10) Optional summarization before long prompts
    // ==================================================
    if (session.messages.length > MAX_MESSAGES_BEFORE_SUMMARY) {
      session = await maybeSummarize(openai, session);
    }

    // ==================================================
    // 11) Stage-1 local handling for tiny acknowledgements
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
        await redis.setEx(cacheKey, 600, localReply);
      }

      return res.json({
        ok: true,
        reply: localReply,
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    // 2. Step-aware fallback (NEW)
    applyStepFallback({ session, userMessage });

    const result = await runSalesbotConversation({ session });

    session.updatedAt = Date.now();

    // ✅ SAVE SESSION
    await redis.setEx(sessionKey, 60 * 60 * 24, JSON.stringify(session));

    let reply = result.reply;

    // ==================================================
    // 7) Fast lead capture: create once, then update
    // ==================================================

    // 7.1 CREATE (only once)
    if (!session.leadId && session.lead.email) {
      try {
        const newLead = await prisma.lead.create({
          data: {
            email: session.lead.email || undefined,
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
        logger.error("[Salesbot] Lead create error:", err.message, err.stack);
      }
    }

    // 7.2 UPDATE (after create)
    if (session.leadId) {
      try {
        const hasNewData = Object.keys({
          name: session.lead.name,
          phone: session.lead.phone,
          company: session.lead.company,
          projectDetails: session.lead.projectDetails,
          estimatedBudget: session.lead.estimatedBudget,
          timeline: session.lead.timeline,
        }).some(Boolean);

        if (session.leadId && hasNewData) {
          await prisma.lead.update({
            where: { id: session.leadId },
            data: session.lead
          });
        }
      } catch (err) {
        logger.error("[Salesbot] Lead update error:", err.message, err.stack);
      }
    }

    const leadReadyForEmail = session.lead.email && session.lead.name && session.lead.projectDetails;

    if (session.leadId && leadReadyForEmail && !session.leadEmailSent) {
      try {
        await sendNewLeadEmail({
          leadId: session.leadId,
          email: session.lead.email,
          name: session.lead.name,
          phone: session.lead.phone,
          company: session.lead.company,
          projectDetails: session.lead.projectDetails,
          estimatedBudget: session.lead.estimatedBudget,
          timeline: session.lead.timeline,
        });

        session.leadEmailSent = true;
      } catch (err) {
        logger.error("[Salesbot] Lead email error", {
          message: err.message,
          stack: err.stack,
        });
      }
    }

    console.log('session.estimatedBudget=', session.lead.estimatedBudget);
    console.log('session.timeline=', session.lead.timeline);
    console.log('session.budgetTimelineNotSent=', session.lead.budgetTimelineNotSent);

    if(session.lead.estimatedBudget && session.lead.timeline && session.budgetTimelineNotSent === true) {
      try {
        await sendNewLeadEmail({
          leadId: session.leadId,
          email: session.lead.email,
          name: session.lead.name,
          phone: session.lead.phone,
          company: session.lead.company,
          projectDetails: session.lead.projectDetails,
          estimatedBudget: session.lead.estimatedBudget,
          timeline: session.lead.timeline,
        });

        session.budgetTimelineNotSent = false;
      } catch (err) {
        logger.error("[Salesbot] Lead email error", {
          message: err.message,
          stack: err.stack,
        });
      }
    }

    // ==================================================
    // 12) Save assistant message + trim session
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
    // 13) Cache reply
    // ==================================================
    // if (redis && reply) {
    //   await redis.setEx(cacheKey, 600, reply);
    // }

    // ==================================================
    // 14) Save session
    // ==================================================
    await saveSession(redis, sessionKey, session);

    return res.json({
      ok: true,
      reply,
      lead: session.lead,
      latency_ms: Date.now() - started,
    });
} catch (err) {
  logger.error("[Salesbot] Unhandled error:", err.message, err.stack);
  return res.status(500).json({
    ok: false,
    error: "Internal server error",
  });
}
}));

module.exports = router;