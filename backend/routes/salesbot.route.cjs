const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const OpenAI = require("openai");
const { getRedis } = require("../lib/redis.cjs");
const prisma = require("../lib/prisma.cjs");
const { sendNewLeadEmail } = require("../lib/mailerlead.cjs");
const { tokensToCostCents } = require("../lib/aiCost.cjs");
const { reserveCents, refundCents } = require("../lib/aiBudget.cjs");

const MAX_MESSAGES_BEFORE_SUMMARY = 10;

const FIELD_PROMPTS = {
  name: "Ask for the user's name.",
  email: "Ask for the best email address to contact them.",
  phone: "Ask for their phone number for project communication.",
  company: "Ask for the name of their business or company.",
  projectDetails: "Ask them to describe the website or project they want built.",
  estimatedBudget: "Ask for their estimated budget for the project.",
  timeline: "Ask when they would like the project completed."
};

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
  "quote"
];

function hashPrompt(text) {
  return crypto
    .createHash("sha256")
    .update(text)
    .digest("hex")
    .slice(0, 32);
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

// ======================================================
// REQUIRED FIELDS
// ======================================================
const REQUIRED_FIELDS = [
  "name",
  "email",
  "phone",
  "projectDetails",
  "estimatedBudget",
];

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
6. Do not make promises of any kind to the user.
`
},
]

// ======================================================
// FUNCTION DEFINITION
// ======================================================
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

// ======================================================
// HELPERS
// ======================================================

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

  const answer =
    resp.choices?.[0]?.message?.content?.trim()?.toUpperCase();

  return answer === "YES";
}

const SALESBOT_SCHEMA = {
  type: "object",
  properties: {
    intent: {
      type: "string",
      enum: ["general", "lead_info", "project_details"]
    },
    lead: {
      type: "object",
      properties: {
        name: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
        company: { type: "string" },
        projectDetails: { type: "string" },
        estimatedBudget: { type: "string" },
        timeline: { type: "string" }
      }
    },
    reply: { type: "string" }
  },
  required: ["intent", "lead", "reply"]
};

async function runSalesbot(openai, session, nextField) {

  const messages = [
    {
      role: "system",
      content: `
You are Ultrawave Interactive's AI assistant.

Goals:
1. Collect lead information naturally.
2. Extract structured lead data.
3. Ask the next question if data is missing.

Fields needed:
name
email
phone
company
projectDetails
estimatedBudget
timeline
`
    },
    ...(session.summary
      ? [{ role: "system", content: "Conversation summary:\n" + session.summary }]
      : []),
    ...session.messages,
    {
      role: "system",
      content: `The next missing field is "${nextField}".`
    },
    {
      role: "system",
      content: FIELD_PROMPTS[nextField] || `Ask for the "${nextField}" field next.`
    },
  ];

  const response = await openai.chat.completions.create({
    model: OPENAI_MODEL,
    temperature: 0.4,
    messages,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "salesbot_response",
        schema: SALESBOT_SCHEMA
      }
    }
  });

  const content = response.choices?.[0]?.message?.content;

  try {
    return JSON.parse(content);
  } catch {
    return {
      intent: "general",
      lead: {},
      reply: "Could you tell me a little more about your project?"
    };
  }
}

async function reconcileAiCost({ redis, aiBudget, usage }) {
  if (!aiBudget) return;

  const actual = tokensToCostCents({
    model: aiBudget.model,
    inputTokens: usage?.prompt_tokens || 0,
    outputTokens: usage?.completion_tokens || 0,
  });

  // If unknown pricing, just keep the reserve (safe).
  if (actual == null) return;

  const reserved = aiBudget.reserveCents;
  const delta = actual - reserved;

  // If actual > reserved, add extra charge.
  // If actual < reserved, refund the difference.
  const keys = aiBudget.keys;

  if (delta > 0) {
    await reserveCents(redis, keys.global, delta, Number(process.env.AI_COST_TTL_SECONDS || 90000));
    await reserveCents(redis, keys.ip, delta, Number(process.env.AI_COST_TTL_SECONDS || 90000));
    if (keys.user) await reserveCents(redis, keys.user, delta, Number(process.env.AI_COST_TTL_SECONDS || 90000));
  } else if (delta < 0) {
    const refund = Math.abs(delta);
    await refundCents(redis, keys.global, refund);
    await refundCents(redis, keys.ip, refund);
    if (keys.user) await refundCents(redis, keys.user, refund);
  }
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
// ⭐ INTENT CLASSIFIER
// ======================================================
async function classifyIntent(openai, messages) {
  try {
    const resp = await openai.chat.completions.create({
      model: OPENAI_MODEL,
      temperature: 0,
      max_tokens: 10,
      messages: [
        {
          role: "system",
          content:
            "Return ONLY one word: lead_info, question, or other.",
        },
        ...messages.slice(-2),
      ],
    });

    const text =
      resp.choices?.[0]?.message?.content?.toLowerCase() || "other";

    if (text.includes("lead")) return "lead_info";
    if (text.includes("question")) return "question";
    return "other";
  } catch {
    return "other";
  }
}

// ======================================================
// ⭐ EXTRACTION WITH RETRY
// ======================================================
async function extractWithRetry(openai, sessionMessages) {
  let extracted = {};

  try {
    const resp = await openai.chat.completions.create({
      model: OPENAI_MODEL,
      messages: [{ role: "system", content: systemPrompt }, ...sessionMessages],
      functions: [FUNCTION_DEFINITION],
      function_call: "auto",
      temperature: 0.2,
    });

    const msg = resp.choices?.[0]?.message || {};
    if (msg.function_call?.arguments) {
      extracted = JSON.parse(msg.function_call.arguments);
    }
  } catch {}

  return extracted || {};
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
  if (sessionLead.estimatedBudget) return null;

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
      return res.status(400).json({ error: "Message is required." });
    }

    // ==================================================
    // Guardrail BEFORE OpenAI calls
    // ==================================================

    const allowed = await passesGuardrail(openai, userMessage);

    if (!allowed) {
      return res.json({
        ok: true,
        reply:
          "I'm here to help with website projects and growing your business online. Could you tell me about the website you're looking to build?",
        latency_ms: Date.now() - started
      });
    }

    // ==================================================
    // Load session
    // ==================================================

    const redis = await getRedis().catch(() => null);
    const sessionKey = getSessionKey(req);

    let session = redis
      ? await getSession(redis, sessionKey)
      : { messages: [], lead: {}, updatedAt: Date.now() };

    session.messages.push({
      role: "user",
      content: userMessage
    });

    // ==================================================
    // FALLBACK EXTRACTION (cheap regex-based)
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

    // ==================================================
    // Determine next missing lead field
    // ==================================================

    const nextField =
      REQUIRED_FIELDS.find((f) => {
        const v = session.lead[f];
        return !v || (typeof v === "string" && !v.trim());
      }) || "projectDetails";

    // ==================================================
    // SINGLE OpenAI CALL
    // ==================================================

    const result = await runSalesbot(openai, session, nextField);

    const intent = result.intent;
    const extracted = normalizeExtractedFields(result.lead);
    let reply = result.reply;

    // ==================================================
    // Merge extracted lead data
    // ==================================================

    session.lead = mergeLeadData(session.lead, extracted);
    session.lead = coerceLeadTypes(session.lead);
    session.lead = sanitizeLeadFields(session.lead);

    // ==================================================
    // ⭐ NAME FALLBACK (ANTI-LOOP)
    // ==================================================
    if (!session.lead.name) {
      const fallbackName = tryExtractNameFallback(
        userMessage,
        session.lead
      );

      if (fallbackName) {
        session.lead.name = fallbackName;
        //console.log("[Salesbot] Name fallback hit:", fallbackName);
      }
    }

    // ==================================================
    // ⭐ EMAIL FALLBACK (ANTI-LOOP)
    // ==================================================
    if (!session.lead.email) {
      const fallbackEmail = tryExtractEmailFallback(
        userMessage,
        session.lead
      );

      if (fallbackEmail) {
        session.lead.email = fallbackEmail;
        //console.log("[Salesbot] Email fallback hit:", fallbackEmail);
      }
    }

    // ==================================================
    // ⭐ PHONE FALLBACK (ANTI-LOOP)
    // ==================================================
    if (!session.lead.phone) {
      const fallbackPhone = tryExtractPhoneFallback(
        userMessage,
        session.lead
      );

      if (fallbackPhone) {
        session.lead.phone = fallbackPhone;
        //console.log("[Salesbot] Phone fallback hit:", fallbackPhone);
      }
    }

    // ==================================================
    // ⭐ BUDGET FALLBACK (ANTI-LOOP)
    // ==================================================
    if (!session.lead.estimatedBudget) {
      const fallbackBudget = tryExtractBudgetFallback(
        userMessage,
        session.lead
      );

      if (fallbackBudget) {
        session.lead.estimatedBudget = fallbackBudget;
        //console.log("[Salesbot] Budget fallback hit:", fallbackBudget);
      }
    }

    // ==================================================
    // ✅ COMPLETE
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
        if (savedLead) await sendNewLeadEmail(savedLead);
      } catch {}

      if (redis) await redis.del(sessionKey);

      return res.json({
        ok: true,
        reply:
          "Awesome! Thanks for sharing those details. Our team will review your project and reach out shortly to discuss the next steps 🚀",
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // ⭐ CONVERSATION COMPRESSION (RIGHT PLACE)
    // ==================================================
    if (session.messages.length > MAX_MESSAGES_BEFORE_SUMMARY) {
      session = await maybeSummarize(openai, session);
    }

    // ==================================================
    // NEXT FIELD
    // ==================================================
    const nextField =
      REQUIRED_FIELDS.find((f) => {
        const v = session.lead[f];
        return !v || (typeof v === "string" && !v.trim());
      }) || "projectDetails";

    // ==================================================
    // ⭐ DUPLICATE GUARD (RIGHT PLACE)
    // ==================================================
    if (alreadyAsked(session, nextField)) {
      return res.json({
        ok: true,
        reply: `Got it 👍 Could you tell me your ${nextField.replace(
          /([A-Z])/g,
          " $1"
        ).toLowerCase()}?`,
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    if (redis && reply) {
      await redis.setEx(cacheKey, 86400, reply);
    }

    // ==================================================
    // GENERATE QUESTION
    // ==================================================

    reply = "Could you share a bit more so I can help?";

    // ---- Redis cache lookup BEFORE OpenAI ----
    const promptKey = hashPrompt(JSON.stringify(session.messages.slice(-2)));
    const cacheKey = `salesbot:cache:${promptKey}`;

    if (redis) {
      const cached = await redis.get(cacheKey);

      if (cached) {
        session.messages.push({ role: "assistant", content: cached });

        // keep only last 6 messages
        const MAX_RECENT_MESSAGES = 6;

        if (session.messages.length > MAX_RECENT_MESSAGES) {
          session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
        }

        if (redis) await saveSession(redis, sessionKey, session);

        return res.json({
          ok: true,
          reply: cached,
          cached: true,
          lead: session.lead,
          latency_ms: Date.now() - started,
        });
      }
    }

    try {

      maxTokens = nextField === "projectDetails" ? 120 : 60;

      const promptResponse = await openai.chat.completions.create({
        model: OPENAI_MODEL,
        messages: [
          { role: "system", content: systemPrompt },

          ...(session.summary
            ? [{ role: "system", content: "Conversation summary:\n" + session.summary }]
            : []),

          ...session.messages
        ],
        max_tokens: maxTokens,
        temperature: 0.4,
      });

      reply =
        promptResponse.choices?.[0]?.message?.content?.trim() || reply;

      // ==================================================
      // ⭐ AI COST RECONCILIATION
      // ==================================================

      try {
        if (req.aiBudget && promptResponse?.usage) {

          const usage = promptResponse.usage;

          const actualCost = tokensToCostCents({
            model: OPENAI_MODEL,
            inputTokens: usage.prompt_tokens,
            outputTokens: usage.completion_tokens,
          });

          const reserved = req.aiBudget.reserveCents;
          const delta = actualCost - reserved;
          const keys = req.aiBudget.keys;

          if (delta > 0) {
            await redis.incrBy(keys.global, delta);
            await redis.incrBy(keys.ip, delta);
            if (keys.user) await redis.incrBy(keys.user, delta);
          } else if (delta < 0) {
            const refund = Math.abs(delta);
            await redis.decrBy(keys.global, refund);
            await redis.decrBy(keys.ip, refund);
            if (keys.user) await redis.decrBy(keys.user, refund);
          }

        }
      } catch (costErr) {
        console.error("[Salesbot] AI cost reconcile error:", costErr);
      }

    } catch (err) {
      console.error("[Salesbot] OpenAI error:", err);
    }

    // ---- Cache the AI response AFTER generation ----
    if (redis && reply) {
      await redis.setEx(cacheKey, 86400, reply);
    }

    return res.json({
      ok: true,
      reply,
      lead: session.lead,
      latency_ms: Date.now() - started,
    });
  } catch (err) {
    console.error("[Salesbot] Unhandled error:", err);
    return res.status(500).json({ ok: false, error: "Internal server error" });
  }
});

module.exports = router;