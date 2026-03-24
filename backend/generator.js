const crypto = require('crypto');

// Generate a 256-bit (32-byte) random secret
const secret = crypto.randomBytes(32).toString('hex');
logger.info('Generated Secret:', secret);
