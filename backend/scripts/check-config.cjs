if (process.env.NODE_ENV !== 'production') require('dotenv').config({ path: require('node:path').resolve(__dirname, '../.env'), quiet: true });
try {
  require('../lib/startupConfig.cjs').validateStartupConfig();
  console.log('Backend configuration valid (provider connectivity and platform prerequisites are not tested).');
} catch (error) {
  console.error(`Configuration rejected: ${error.message}`);
  process.exitCode = 1;
}
