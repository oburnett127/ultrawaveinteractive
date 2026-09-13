const path = require('node:path');
const { spawnSync } = require('node:child_process');
const frontend = path.resolve(__dirname,'..');
process.env.NODE_ENV = 'production';
// Match Next's build env loading once in this parent so validation and the saved
// build contract see exactly the public values that Next compiles into bundles.
require(require.resolve('@next/env',{paths:[require.resolve('next/package.json')]})).loadEnvConfig(frontend,false);
try { require('../lib/productionConfig.cjs').validateFrontendConfig(); }
catch(error){console.error(`Frontend configuration rejected: ${error.message}`);process.exit(1);}
const result=spawnSync(process.execPath,[require.resolve('next/dist/bin/next'),'build'],{cwd:frontend,env:process.env,stdio:'inherit'});
if(result.status!==0)process.exit(result.status??1);
require('./write-build-config.cjs');
