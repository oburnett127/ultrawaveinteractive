const express = require('express');
const crypto = require('node:crypto');
const prisma = require('../lib/capturePrisma.cjs');
const {leadInput,uuid,CaptureError} = require('../lib/captureInput.cjs');
const {acceptDirectLead} = require('../lib/captureStore.cjs');
const logger = require('../lib/logger.cjs');
const asyncHandler = require('../lib/asyncHandler.cjs');
const router = express.Router();
router.post('/',asyncHandler(async(req,res) => {
  try {
    if (process.env.NODE_ENV === 'production') {
      const provided = req.get('X-Leads-Api-Key'),expected = process.env.LEADS_API_TOKEN;
      if (typeof provided !== 'string' || !expected || !crypto.timingSafeEqual(crypto.createHash('sha256').update(provided).digest(),crypto.createHash('sha256').update(expected).digest())) throw new CaptureError('Forbidden.',403);
    }
    const data = leadInput(req.body);
    const requestId = uuid(req.body.requestId);
    const lead = await acceptDirectLead(prisma,requestId,data);
    return res.status(201).json({success:true,message:'Lead captured.',lead:{id:lead.id}});
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Lead capture unavailable');
    return res.status(error instanceof CaptureError ? error.status : 503).json({success:false,message:error instanceof CaptureError ? error.message : 'Submission unavailable. Retry the same submission.'});
  }
}));
module.exports = router;
