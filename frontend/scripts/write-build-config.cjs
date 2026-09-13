const fs = require('node:fs');
const path = require('node:path');
const config = require('../lib/productionConfig.cjs').validateFrontendConfig();
fs.writeFileSync(path.resolve(__dirname,'../.next/release-config.json'),JSON.stringify({
  ...config,
  publicValues: Object.fromEntries(['NEXT_PUBLIC_SITE_URL','NEXT_PUBLIC_RECAPTCHA_SITE_KEY','NEXT_PUBLIC_SQUARE_APPLICATION_ID','NEXT_PUBLIC_SQUARE_LOCATION_ID'].map(name=>[name,process.env[name]])),
}));
