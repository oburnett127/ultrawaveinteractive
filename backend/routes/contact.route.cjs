const express = require('express');
const prisma = require('../lib/capturePrisma.cjs');
const {contactInput,uuid,text,CaptureError} = require('../lib/captureInput.cjs');
const {acceptContact,deliverNotification} = require('../lib/captureStore.cjs');
const verifyRecaptchaToken = require('../lib/verifyRecaptchaToken.cjs');
const logger = require('../lib/logger.cjs');
const asyncHandler = require('../lib/asyncHandler.cjs');
const router = express.Router();
router.post('/',asyncHandler(async(req,res) => {
  try {
    const data = contactInput(req.body);
    const requestId = uuid(req.body.requestId);
    const token = text(req.body.recaptchaToken,'reCAPTCHA token',8192);
    const verification = await verifyRecaptchaToken(token,'contact_form');
    if (!verification.success) throw new CaptureError('reCAPTCHA verification failed.');
    const id = await acceptContact(prisma,requestId,data);
    await deliverNotification(prisma,id);
    return res.json({ok:true,message:'Your message was accepted for delivery.'});
  } catch (error) {
    if (!(error instanceof CaptureError)) logger.error('Contact capture unavailable');
    return res.status(error instanceof CaptureError ? error.status : 503).json({ok:false,error:error instanceof CaptureError ? error.message : 'Submission unavailable. Retry the same submission.'});
  }
}));
module.exports = router;
