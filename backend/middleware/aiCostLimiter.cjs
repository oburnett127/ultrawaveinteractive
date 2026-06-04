const { dayKeyUTC, reserveCents, refundCents } = require("../lib/aiBudget.cjs");
const { estimateReserveCents } = require("../lib/aiCost.cjs");
const logger = require("../lib/cloudflareNormalize.cjs");
const { normalizeIp } = require("../utils/security.cjs");

function getClientIp(req) {
  return req.realIp || req.ip || "unknown";
}

function makeAiCostLimiter({ getRedis, isProd }) {
  return async (req, res, next) => {
    if (!isProd) return next();

    try {
      const redis = await getRedis();
      if (!redis?.isOpen) return res.status(503).json({ error: "Service not ready" });

      const day = dayKeyUTC();
      const ttl = Number(process.env.AI_COST_TTL_SECONDS || 90000);

      const globalCap = Number(process.env.AI_DAILY_BUDGET_CENTS || 0);
      const ipCap = Number(process.env.AI_IP_DAILY_BUDGET_CENTS || 0);
      const userCap = Number(process.env.AI_USER_DAILY_BUDGET_CENTS || 0);

      // If you didn't set a cap, don't enforce it.
      const enforceGlobal = globalCap > 0;
      const enforceIp = ipCap > 0;
      const enforceUser = userCap > 0;

      const ip = normalizeIp(getClientIp(req));

      // Optional: if you have auth, set req.user.id earlier in your pipeline.
      const userId = req.user?.id ? String(req.user.id) : null;

      // Estimate a reservation for this request:
      // You can tune maxOutputTokens to your chat settings.
      const model = process.env.OPENAI_MODEL || "YOUR_MODEL_NAME";

      const message = typeof req.body?.message === "string" ? req.body.message : "";
      const promptChars = Math.min(message.length, 20_000);

      const reserve = estimateReserveCents({
        model,
        maxOutputTokens: 400,
        promptChars,
      });

      // If we can't estimate cost (unknown model pricing), choose behavior:
      // I recommend fail-closed for wallet safety in prod.
      if (reserve == null) {
        return res.status(500).json({ error: "AI pricing not configured" });
      }

      const keys = {
        global: `ai:cost:global:${day}`,
        ip: `ai:cost:ip:${day}:${ip}`,
        user: userId ? `ai:cost:user:${day}:${userId}` : null,
      };

      // Reserve in each bucket; if any bucket exceeds, refund what we reserved.
      // Note: this is sequential; if you want, you can pipeline it.
      let newGlobal = 0, newIp = 0, newUser = 0;

      if (enforceGlobal) newGlobal = await reserveCents(redis, keys.global, reserve, ttl);
      if (enforceIp) newIp = await reserveCents(redis, keys.ip, reserve, ttl);
      if (enforceUser && keys.user) newUser = await reserveCents(redis, keys.user, reserve, ttl);

      const overGlobal = enforceGlobal && newGlobal > globalCap;
      const overIp = enforceIp && newIp > ipCap;
      const overUser = enforceUser && keys.user && newUser > userCap;

      if (overGlobal || overIp || overUser) {
        // Refund whatever we reserved
        if (enforceGlobal) await refundCents(redis, keys.global, reserve);
        if (enforceIp) await refundCents(redis, keys.ip, reserve);
        if (enforceUser && keys.user) await refundCents(redis, keys.user, reserve);

        res.setHeader("Retry-After", "3600"); // tell them to try later
        return res.status(429).json({
          error: "AI usage limit reached. Please try again later.",
          limit: {
            global: enforceGlobal ? globalCap : undefined,
            ip: enforceIp ? ipCap : undefined,
            user: enforceUser ? userCap : undefined,
          },
        });
      }

      // Store reservation info so the route can reconcile later.
      req.aiBudget = {
        reserveCents: reserve,
        keys,
        ip,
        userId,
        day,
        model,
      };

      return next();
    } catch (err) {
      logger.error("[AiCostLimiter] fail-open:", err.message, err.stack);
      // You can choose fail-open or fail-closed here.
      // For cost control, many teams choose fail-closed in prod.
      return next();
    }
  };
}

module.exports = { makeAiCostLimiter };