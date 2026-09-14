const {createHash} = require('node:crypto');
const {dayKeyUTC,reserve,settle} = require('../lib/aiBudget.cjs');
const {UNITS_PER_CENT,costUnits,reserveUnits} = require('../lib/aiCost.cjs');
const {CaptureError} = require('../lib/captureInput.cjs');
const {getClientIp} = require('../utils/client-ip.cjs');
const {normalizeIp} = require('../utils/security.cjs');
const {slidingWindowLimit} = require('../lib/slidingLimiter.cjs');
const logger = require('../lib/logger.cjs');
function integer(env,name,fallback,max) {
  const raw = env[name] ?? String(fallback);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw)>max) throw new Error('Invalid AI budget configuration');
  return Number(raw);
}
function makeBudgetedOpenAI({client,redis,req,conversationId,env=process.env}) {
  return {chat:{completions:{create:async request => {
    let reservation;
    try {
      if (!conversationId || req.salesbotIdentity!==conversationId) throw new CaptureError('Invalid salesbot authorization.',403);
      const units = reserveUnits(request);
      const ttl = integer(env,'AI_COST_TTL_SECONDS',90000,604800);
      if (ttl<86400) throw new Error('Invalid AI budget TTL');
      const day = dayKeyUTC();
      const digest = value => createHash('sha256').update(value).digest('hex');
      const identities = {global:'global',ip:digest(normalizeIp(getClientIp(req))),user:conversationId};
      const names = {global:'AI_DAILY_BUDGET_CENTS',ip:'AI_IP_DAILY_BUDGET_CENTS',user:'AI_USER_DAILY_BUDGET_CENTS'};
      const buckets = Object.keys(names).map(kind=>({key:`ai:cost:v3:${kind}:${day}:${identities[kind]}`,cap:integer(env,names[kind],0,100000000)*UNITS_PER_CENT})).filter(b=>b.cap>0);
      // Existing per-conversation AI count protection, now only for real calls.
      const limit = await slidingWindowLimit({redis,buckets:[{key:`salesbot:ai:${conversationId}`,limit:11,windowSeconds:60}]});
      if (!limit.allowed) throw new CaptureError('AI request limit reached. Please try again later.',429);
      if (buckets.length) reservation = await reserve(redis,buckets,units,ttl);
      let result;
      try { result = await client.chat.completions.create(request,{maxRetries:0,timeout:10000}); }
      catch (error) {
        // Explicit provider rejection before generation: no billable completion.
        // Network errors/timeouts/5xx are uncertain and retain the reservation.
        if (reservation && [400,401,403,404,422,429].includes(error.status)) await settle(redis,reservation,0);
        throw new CaptureError('AI service unavailable. Please retry.',503);
      }
      if (reservation && result.usage) {
        const actual = costUnits({model:request.model,inputTokens:result.usage.prompt_tokens,outputTokens:result.usage.completion_tokens});
        await settle(redis,reservation,actual);
        if (actual>units) throw new Error('AI usage exceeded reserved bounds');
      }
      return result;
    } catch (error) {
      if (error instanceof CaptureError) throw error;
      logger.error('AI accounting unavailable');
      throw new CaptureError('AI accounting unavailable. Please retry later.',503);
    }
  }}}};
}
module.exports = {makeBudgetedOpenAI};
