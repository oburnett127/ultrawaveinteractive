// Used by the standalone production image as well as npm start.
process.env.NODE_ENV ||= 'production';
try {
  const config = require('../lib/productionConfig.cjs').validateFrontendConfig();
  if (process.env.NODE_ENV === 'production') {
    const file = process.argv[2] === '--standalone' ? '../release-config.json' : '../.next/release-config.json';
    const built = require(file);
    if (built.backendOrigin !== config.backendOrigin || built.siteOrigin !== config.siteOrigin ||
        Object.entries(built.publicValues).some(([key,value]) => process.env[key] !== value)) {
      throw new Error('Build/runtime configuration differs; rebuild for this deployment topology.');
    }
  }
}
catch (error) { console.error(`Frontend configuration rejected: ${error.message}`); process.exit(1); }
if (process.argv[2] === '--standalone') {
  require('../server.js');
} else {
  const result = require('node:child_process').spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start'], { stdio: 'inherit' });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => result.kill(signal));
  result.on('exit', code => { process.exitCode = code ?? 1; });
}
