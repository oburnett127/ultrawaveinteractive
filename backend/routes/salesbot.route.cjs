const express = require("express");
const router = express.Router();
const OpenAI = require("openai");
const { getRedis } = require("../lib/redis.cjs");
const prisma = require("../lib/capturePrisma.cjs");
const {authorize} = require("../lib/salesbotIdentity.cjs");
const {salesInput,leadField,CaptureError} = require("../lib/captureInput.cjs");
const {acceptSalesOperation,deliverSalesNotifications} = require("../lib/captureStore.cjs");
const {makeBudgetedOpenAI} = require("../middleware/aiCostLimiter.cjs");
const {makeRateLimit} = require("../middleware/securityRateLimit.cjs");
const conversationLimit = makeRateLimit({name:"salesbotConversation",limit:Number(process.env.RL_SALESBOT_LIMIT || 20),windowSeconds:Number(process.env.RL_SALESBOT_WINDOW || 60)});
const { runSalesbotConversation } = require("../services/runSalesbotConversation.cjs");
const logger = require("../lib/logger.cjs");
const asyncHandler = require("../lib/asyncHandler.cjs");

const MAX_RECENT_MESSAGES = 6;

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

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";

const openai = new OpenAI({ apiKey: OPENAI_API_KEY, maxRetries: 0, timeout: 10000, fetch: require("../lib/providerFetch.cjs").providerFetch(10000) });

function looksLikeBotOrSpam(message) {
  const text = String(message || "").trim();

  if (!text) return true;

  if (text.length > 5000) return true;

  if ((text.match(/https?:\/\//gi) || []).length >= 2) return true;

  if (/(casino|viagra|crypto pump|forex signal|seo service|backlinks)/i.test(text)) {
    return true;
  }

  if (/<script|<\/script>|javascript:/i.test(text)) {
    return true;
  }

  if (/^[^\p{L}\p{N}]+$/u.test(text)) {
    return true;
  }

  return false;
}

function matchesAllowedTopic(message) {
  const text = String(message || "").toLowerCase();

  return SALESBOT_ALLOWED_TOPICS.some((topic) => text.includes(topic));
}

async function evaluateSalesbotGuardrail({
  openai,
  userMessage,
  isCollectingLead
}) {
  const text = String(userMessage || "").trim();

  // =========================
  // Layer 1: cheap local rules
  // =========================

  if (looksLikeBotOrSpam(text)) {
    logger.info('bot or spam detected');

    return { allow: false, reason: "bot_or_spam" };
  }

  // The current field was already type/length/email validated. Valid names,
  // company names and free-text budgets need no billable topic classification.
  if (isCollectingLead) return { allow: true, reason: "lead_answer" };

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

  const allowedByAI = await passesGuardrail(openai, text);

  if (allowedByAI) {
    return { allow: true, reason: "ai_guardrail_allow" };
  }

  return { allow: false, reason: "ai_guardrail_block" };
}

function classifyMessage(message) {
  const m = String(message || "").toLowerCase().trim();

  if (/^(hi|hello|hey|yo)$/i.test(m)) return "greeting";
  if (/^(ok|okay|thanks|thank you|cool|sounds good|ty|great)$/i.test(m)) return "ack";
  if (m.length < 4) return "short";

  return "complex";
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

// ======================================================
// THE ACTUAL ROUTE *********************
// ======================================================
router.post("/", asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control','private, no-store');
  try {
    const redis = await getRedis();
    const conversationId = await authorize(redis,req);
    const input = salesInput(req.body);
    req.salesbotIdentity = conversationId;
    req.redis = redis;
    let allowed = false;
    await conversationLimit(req,res,()=>{allowed=true;});
    if (!allowed) return;
    const ai = makeBudgetedOpenAI({client:openai,redis,req,conversationId});
    const response = await acceptSalesOperation(prisma,conversationId,input,async session => {
      const userMessage = input.message;
      const routeType = session.lastQuestionField ? "answer" : classifyMessage(userMessage);
      let result;
      if (routeType === 'greeting') {
        result = {reply:"Hi! I'd love to learn about your project. What kind of website are you looking to build?"};
      } else {
        if (routeType === 'ack') {
          result = await runSalesbotConversation({session});
        } else {
          // Validate the answer to the current question before any provider call.
          // Store legitimate text verbatim (apart from boundary whitespace).
          const answer = session.lastQuestionField ? leadField(session.lastQuestionField,userMessage) : null;
          const guardrail = await evaluateSalesbotGuardrail({openai:ai,userMessage,isCollectingLead:Boolean(session.lastQuestionField)});
          if (!guardrail.allow) result = {reply:"I'm here to help with website projects and growing your business online. Could you tell me about the website you're looking to build?"};
          else {
            if (answer) session.lead[session.lastQuestionField] = answer;
            result = await runSalesbotConversation({session});
          }
        }
      }
      session.messages.push({role:'user',content:userMessage},{role:'assistant',content:result.reply});
      session.messages = session.messages.slice(-MAX_RECENT_MESSAGES);
      return result;
    });
    // Failure here does not undo the accepted operation. Reusing its request ID
    // returns the saved reply and retries only the immutable pending notification.
    try { await deliverSalesNotifications(prisma,conversationId); }
    catch {
      return res.status(503).json({ok:false,accepted:true,revision:response.revision,error:'Details captured; notification delivery is not confirmed. Retry the same message.'});
    }
    return res.json(response);
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Salesbot capture unavailable');
    return res.status(error instanceof CaptureError ? error.status : 503).json({ok:false,error:error instanceof CaptureError ? error.message : 'Salesbot unavailable. Retry the same message.'});
  }
}));

module.exports = router;
