const express = require('express');
const router = express.Router();
const verifyPuzzle = require('../lib/verifyPuzzle.cjs');
const {getRedis} = require('../lib/redis.cjs');
const prisma = require('../lib/capturePrisma.cjs');
const {authorize,issue} = require('../lib/salesbotIdentity.cjs');
const {CaptureError,text,keys} = require('../lib/captureInput.cjs');
const logger = require('../lib/logger.cjs');
const asyncHandler = require('../lib/asyncHandler.cjs');
router.post('/',asyncHandler(async (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  try {
    keys(req.body,["nonce"]);
    const redis = await getRedis();
    if (req.get('X-Salesbot-Token')) {
      const sessionId = await authorize(redis,req);
      const conversation = await prisma.salesConversation.findUnique({where:{id:sessionId}});
      if (!conversation) throw new CaptureError('Conversation unavailable.',403);
      return res.json({ok:true,sessionId,token:req.get('X-Salesbot-Token'),revision:conversation.revision,messages:conversation.state.messages || []});
    }
    // The puzzle input is only proof of work. It never selects stored state.
    const challenge = text(req.get('X-Salesbot-Session'),'challenge',128);
    const nonce = text(req.body?.nonce,'nonce',128);
    if (!verifyPuzzle(challenge,nonce)) throw new CaptureError('Salesbot verification failed.');
    const identity = await issue(redis,prisma);
    res.clearCookie('salesbot_session',{httpOnly:true,sameSite:'lax',secure:true});
    return res.json({ok:true,...identity});
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Salesbot initialization unavailable');
    return res.status(error instanceof CaptureError ? error.status : 503).json({ok:false,error:error instanceof CaptureError ? error.message : 'Salesbot unavailable.'});
  }
}));
module.exports = router;
