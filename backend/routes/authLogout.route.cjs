const express = require('express');
const { getRedis } = require('../lib/redis.cjs');
const { deleteAuthSession } = require('../lib/authSession.cjs');
const { clearAuthCookie, clearPreAuthCookie } = require('../lib/authCookies.cjs');
const { uuid, securityHandler } = require('../lib/securityInput.cjs');
const router = express.Router();
router.post('/', securityHandler(async (req,res) => {
  const redis = await getRedis();
  await deleteAuthSession(req.cookies?.token,redis);
  const sid = req.cookies?.otp_session;
  if (sid) { try { uuid(sid); } catch { clearAuthCookie(res); clearPreAuthCookie(res); return res.json({success:true}); }
    await redis.del(`otpSession:${sid}`);
  }
  clearAuthCookie(res); clearPreAuthCookie(res);
  res.json({success:true});
}));
module.exports = router;
