const { createHash } = require('node:crypto');
const { getRedis } = require('../lib/redis.cjs');
const { getClientIp } = require('../utils/client-ip.cjs');
const { normalizeIp } = require('../utils/security.cjs');
const { email, uuid, SecurityError } = require('../lib/securityInput.cjs');
const { getOtpSession } = require('../utils/otpSessions.cjs');
const { getAuthSession } = require('../lib/authSession.cjs');
const { slidingWindowLimit } = require('../lib/slidingLimiter.cjs');
const logger = require('../lib/logger.cjs');
const POLICY = {
  salesbotConversation: ['salesbot'], salesbot: ['ip'], salesbotInit: ['ip'], salesbotChallenge: ['ip'], contact: ['ip'], leads: ['ip'],
  login: ['ip','email'], register: ['ip','emailText'], registrationVerify: ['ip','emailText'],
  forgotPasswordEmail: ['email'], forgotPasswordIp: ['ip'],
  otpStatus: ['ip'],
  otpInit: ['ip','ceremony','recipient'], otpSend: ['ip','ceremony','recipient'], otpVerify: ['ip','ceremony'],
  logout: ['ip','user'], authMe: ['ip','user'], authStatus: ['ip','user'],
  changePassword: ['ip','user'], payment: ['ip','user'], resetPasswordIp: ['ip'],
};
function makeRateLimit({ name, limit, windowSeconds, redisProvider = getRedis, clientIp = getClientIp, scope = 'all', production = process.env.NODE_ENV === 'production' }) {
  const identities = (POLICY[name] || ['ip']).filter(identity => scope === 'all' || (scope === 'ip' ? identity === 'ip' : identity !== 'ip'));
  return async (req,res,next) => {
    if (req.method === 'OPTIONS' || (!POLICY[name] && !production)) return next();
    try {
      const redis = req.redis || await redisProvider();
      const buckets = [];
      const add = (kind,value) => {
        if (typeof value !== 'string' || !value.length || value.length > 254) throw new SecurityError('Invalid rate-limit identity.');
        const digest = createHash('sha256').update(value).digest('hex');
        buckets.push({key:`rl:v2:${name}:${kind}:${digest}`,limit,windowSeconds});
      };
      let ceremony;
      for (const identity of identities) {
        if (identity === 'salesbot') add('conversation',uuid(req.salesbotIdentity));
        else if (identity === 'ip') add('ip',normalizeIp(clientIp(req)));
        else if (identity === 'email' || identity === 'emailText') add('account', email(req.body?.[identity]));
        else if (identity === 'ceremony' || identity === 'recipient') {
          const sid = uuid(req.cookies?.otp_session);
          ceremony ||= await getOtpSession(redis,sid,req);
          add(identity, identity === 'ceremony' ? sid : email(ceremony.email));
        } else if (identity === 'user' && req.cookies?.token) {
          const session = await getAuthSession(req.cookies.token,redis);
          if (session) add('user',String(session.userId));
        }
      }
      const result = await slidingWindowLimit({redis,buckets});
      if (!result.allowed) {
        logger.info('Request rate limited', { category: 'rate_limited', operation: name });
        res.setHeader('Retry-After',String(result.retryAfter));
        return res.status(429).json({error:'rate_limit_exceeded',message:'Too many requests. Please try again later.'});
      }
      return next();
    } catch (error) {
      if (error instanceof SecurityError) return res.status(error.status).json({error:error.message});
      logger.error('Rate-limit store unavailable', { category: 'limiter_unavailable', operation: name });
      if (POLICY[name]) return res.status(503).json({error:'limiter_unavailable'});
      return next(); // Preserve non-security endpoint availability policy.
    }
  };
}
module.exports = { makeRateLimit, POLICY };
