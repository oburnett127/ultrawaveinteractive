const test = require('node:test');
const assert = require('node:assert/strict');
const {validateFrontendConfig} = require('../../../frontend/lib/productionConfig.cjs');
const valid = () => ({NODE_ENV:'production',BACKEND_INTERNAL_URL:'http://backend:8080',NEXT_PUBLIC_SITE_URL:'https://ultrawaveinteractive.com',NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic',NEXT_PUBLIC_SQUARE_APPLICATION_ID:'synthetic',NEXT_PUBLIC_SQUARE_LOCATION_ID:'synthetic'});
test('frontend uses a private rewrite with no public backend URL requirement',()=>{
  assert.deepEqual(validateFrontendConfig(valid()),{backendOrigin:'http://backend:8080',siteOrigin:'https://ultrawaveinteractive.com'});
});
for (const name of Object.keys(valid()).filter(n=>n!=='NODE_ENV')) test(`frontend requires ${name}`,()=>{
  const env=valid();delete env[name];assert.throws(()=>validateFrontendConfig(env),new RegExp(name));
});
for(const [name,value] of [
  ['BACKEND_INTERNAL_URL','http://localhost:8080'],['BACKEND_INTERNAL_URL','http://backend:8080/api'],
  ['BACKEND_INTERNAL_URL','http://user:secret@backend:8080'],['BACKEND_INTERNAL_URL','not-url'],
  ['NEXT_PUBLIC_SITE_URL','http://ultrawaveinteractive.com'],['NEXT_PUBLIC_SITE_URL','https://127.0.0.1'],
  ['NEXT_PUBLIC_API_URL','/api'],['NEXT_PUBLIC_BACKEND_URL','https://wrong.example.test'],
  ['NEXT_PUBLIC_JWT_SECRET','private-test-secret'],['NEXT_PUBLIC_SQUARE_APPLICATION_ID',' bad id '],
]) test(`frontend rejects invalid ${name} (${value.length} chars)`,()=>{
  assert.throws(()=>validateFrontendConfig({...valid(),[name]:value}),e=>{assert.ok(!e.message.includes('private-test-secret'));assert.ok(!e.message.includes('user:secret'));return true;});
});
test('development has explicit loopback defaults',()=>{
  assert.equal(validateFrontendConfig({NODE_ENV:'development'}).backendOrigin,'http://localhost:8080');
});

test('standalone startup rejects missing or changed configuration before loading its server', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const {spawnSync} = require('node:child_process');
  const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'uw-frontend-start-'));
  t.after(() => fs.rmSync(directory, {recursive:true, force:true}));
  for (const file of ['scripts/start.cjs','lib/productionConfig.cjs']) {
    fs.mkdirSync(path.dirname(path.join(directory,file)), {recursive:true});
    fs.copyFileSync(path.resolve(__dirname,'../../../frontend',file), path.join(directory,file));
  }
  const env = valid();
  fs.writeFileSync(path.join(directory,'release-config.json'), JSON.stringify({
    ...validateFrontendConfig(env),
    publicValues: Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('NEXT_PUBLIC_'))),
  }));
  fs.writeFileSync(path.join(directory,'server.js'), 'console.log("SERVER_BOUNDARY_REACHED");');
  const start = config => spawnSync(process.execPath, [path.join(directory,'scripts/start.cjs'),'--standalone'], {
    env:config, encoding:'utf8', timeout:5000,
  });
  const accepted = start(env);
  assert.equal(accepted.status,0,accepted.stderr);
  assert.match(accepted.stdout,/SERVER_BOUNDARY_REACHED/);
  const missing = {...env}; delete missing.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  for (const config of [missing, {...env,BACKEND_INTERNAL_URL:'http://different-backend:8080'},
    {...env,NEXT_PUBLIC_SQUARE_LOCATION_ID:'changed-public-location'}]) {
    const result = start(config);
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/Frontend configuration rejected/);
    assert.equal(result.stdout,'');
  }
});
