const express = require('express');
const { Resend } = require('resend');
const prisma = require('../lib/prisma.cjs');
const { getRedis } = require('../lib/redis.cjs');
const { email, SecurityError, securityHandler } = require('../lib/securityInput.cjs');
const verifyRecaptcha = require('../lib/verifyRecaptchaToken.cjs');
const { createResetToken, storeResetToken } = require('../lib/passwordReset.cjs');
const logger = require('../lib/logger.cjs');
const resend = new Resend(process.env.RESEND_API_KEY);
const router = express.Router();
const safeResponse = { ok: true, message: 'Request received. If the account is eligible and email delivery succeeds, you will receive a reset link. If no email arrives, try again later.' };
router.post('/forgot-password', securityHandler(async (req, res) => {
  const address = email(req.body?.email);
  if (!(await verifyRecaptcha(req.body?.recaptchaToken, 'forgot_password')).success) throw new SecurityError('Unable to verify this request. Please try again.');
  const user = await prisma.user.findUnique({ where: { email: address }, select: { id: true, email: true, isActive: true, passwordHash: true } });
  if (user?.isActive) {
    // Account-specific delivery/storage errors receive the same response as an
    // unknown account. Never claim that delivery has been confirmed to a browser.
    try {
      const token = createResetToken();
      const base = process.env.FRONTEND_URL || 'https://ultrawaveinteractive.com';
      const resetUrl = `${base}/reset-password/${token}`;
      const result = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || 'Ultrawave Interactive <no-reply@auth.ultrawaveinteractive.com>',
        to: user.email, subject: 'Reset your Ultrawave Interactive password',
        text: `Reset your password using this link: ${resetUrl}\n\nThis link expires in 30 minutes. If you did not request this, ignore this email.`,
        // Disable provider click tracking for this transactional bearer link in
        // the sending domain configuration; do not wrap it in an analytics URL.
      }, { signal: AbortSignal.timeout(10000) });
      if (result?.error || !result?.data?.id) throw new Error('Recovery delivery unconfirmed');
      // Explicit rejection (or ambiguous provider failure) creates no authority.
      await storeResetToken(await getRedis(), token, user);
    } catch { logger.error('Recovery delivery or activation unavailable'); }
  }
  res.json(safeResponse);
}));
module.exports = router;
