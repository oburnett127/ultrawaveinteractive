const express = require('express');
const router = express.Router();
const { redemptionInput, redeemChallenge } = require('../lib/salesbotChallenge.cjs');
const {getRedis} = require('../lib/redis.cjs');
const prisma = require('../lib/capturePrisma.cjs');
const {authorize,issue} = require('../lib/salesbotIdentity.cjs');
const {CaptureError,keys} = require('../lib/captureInput.cjs');
const logger = require('../lib/logger.cjs');
const asyncHandler = require('../lib/asyncHandler.cjs');
router.post('/',asyncHandler(async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  try {
    const resume = Boolean(req.get('X-Salesbot-Token'));
    if (resume) keys(req.body,[]); else redemptionInput(req.body);
    const redis = await getRedis();
    if (resume) {
      const sessionId = await authorize(redis,req);
      const conversation = await prisma.salesConversation.findUnique({where:{id:sessionId}});
      if (!conversation) throw new CaptureError('Conversation unavailable.',403);
      return res.json({ok:true,sessionId,token:req.get('X-Salesbot-Token'),revision:conversation.revision,messages:conversation.state.messages || []});
    }
    await redeemChallenge(redis,req.body);
    const identity = await issue(redis,prisma);
    res.clearCookie('salesbot_session',{httpOnly:true,sameSite:'lax',secure:true});
    return res.json({ok:true,...identity});
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Salesbot initialization unavailable');
    return res.status(error instanceof CaptureError ? error.status : 503).json({ok:false,error:error instanceof CaptureError ? error.message : 'Salesbot unavailable.'});
  }
}));
module.exports = router;
