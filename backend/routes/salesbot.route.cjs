const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const OpenAI = require("openai");
const { getRedis } = require("../lib/redis.cjs");
const prisma = require("../lib/prisma.cjs");
const { sendNewLeadEmail } = require("../lib/mailerlead.cjs");
const { tokensToCostCents } = require("../lib/aiCost.cjs");
const { reserveCents, refundCents } = require("../lib/aiBudget.cjs");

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
const systemPrompt = `
You are Ultrawave Interactive's AI sales assistant.

Your PRIMARY job is to extract lead information from the user's messages.

IMPORTANT EXTRACTION RULES:

- If the user describes what they want built, extract into projectDetails
- Capture goals, marketing needs, or website needs into projectDetails
- Be aggressive about capturing project intent
- Never hallucinate missing data
- Do not make promises of any kind to the user
`;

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
  if (session.messages.length < 12) return session;

  try {
    const resp = await openai.chat.completions.create({
      model: OPENAI_MODEL,
      temperature: 0.2,
      max_tokens: 120,
      messages: [
        {
          role: "system",
          content:
            "Summarize this sales conversation briefly preserving key lead info.",
        },
        ...session.messages.slice(-10),
      ],
    });

    const summary = resp.choices?.[0]?.message?.content?.trim();
    if (!summary) return session;

    session.messages = [
      { role: "system", content: `Conversation summary: ${summary}` },
    ];
  } catch {}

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

    const redis = await getRedis().catch(() => null);
    const sessionKey = getSessionKey(req);

    let session = redis
      ? await getSession(redis, sessionKey)
      : { messages: [], lead: {}, updatedAt: Date.now() };

    session.messages.push({ role: "user", content: userMessage });

    // ==================================================
    // ⭐ INTENT + EXTRACTION
    // ==================================================
    let extracted = {};
    const intent = await classifyIntent(openai, session.messages);

    // ⭐ SMART EXTRACTION GATE
    const needsProject = !session.lead.projectDetails;
    const looksLikeProject =
      /website|site|build|page|landing|design|web/i.test(userMessage);

    if (intent === "lead_info" || needsProject || looksLikeProject) {
      extracted = await extractWithRetry(openai, session.messages);
      extracted = normalizeExtractedFields(extracted);
    }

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
          "Awesome, thanks! I’ve sent this to our team. You’ll hear from us soon 👋",
        lead: session.lead,
        latency_ms: Date.now() - started,
      });
    }

    // ==================================================
    // ⭐ CONVERSATION COMPRESSION (RIGHT PLACE)
    // ==================================================
    session = await maybeSummarize(openai, session);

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

    // ==================================================
    // GENERATE QUESTION (THIS is what I meant earlier)
    // ==================================================
    let reply = "Could you share a bit more so I can help?";

    try {
      const promptResponse = await openai.chat.completions.create({
        model: OPENAI_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          ...session.messages,
          { role: "system", content: `Ask for the "${nextField}" field next.` },
        ],
        max_tokens: 120,
        temperature: 0.4,
      });

      // ⭐ NEW — reconcile AI cost against reserved budget
      try {
        if (req.aiBudget && promptResponse?.usage) {
          const redis = await getRedis();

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

            if (keys.user) {
              await redis.incrBy(keys.user, delta);
            }

          } else if (delta < 0) {
            const refund = Math.abs(delta);

            await redis.decrBy(keys.global, refund);
            await redis.decrBy(keys.ip, refund);

            if (keys.user) {
              await redis.decrBy(keys.user, refund);
            }
          }
        }
      } catch (costErr) {
        console.error("[Salesbot] AI cost reconcile error:", costErr);
      }

      reply =
        promptResponse.choices?.[0]?.message?.content?.trim() || reply;

  } catch {}

    session.messages.push({ role: "assistant", content: reply });

    if (redis) await saveSession(redis, sessionKey, session);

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