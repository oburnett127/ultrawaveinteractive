const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const valid = require('../helpers/production-config.cjs');
const { validateStartupConfig, RATE_POLICIES } = require('../../lib/startupConfig.cjs');
test('representative production config is valid and validation is pure', () => {
  const env = valid(), before = {...env};
  assert.equal(validateStartupConfig(env).port,8080); assert.deepEqual(env,before);
  delete env.PORT; assert.equal(validateStartupConfig(env).port,8080);
});
for (const name of Object.keys(valid()).filter(n => !['PORT'].includes(n))) {
  test(`missing required ${name} fails without secret disclosure`, () => {
    const env=valid(); delete env[name];
    assert.throws(()=>validateStartupConfig(env), error => {
      assert.match(error.message,new RegExp(name));
      for(const secret of ['synthetic-recaptcha','synthetic-resend','synthetic-square','synthetic-webhook','synthetic-openai','synthetic-leads',env.PAYMENT_DATA_KEY]) if(secret) assert.ok(!error.message.includes(secret));
      return true;
    });
  });
}
for (const [name, values] of Object.entries({
  NODE_ENV:['Production','', 'staging'], PORT:['','0','65536','8080x','1.5','1e3','-1'],
  DATABASE_URL:['not-a-url','postgres://test@db/test','mysql://test@db/','mysql://test@localhost/test'],
  REDIS_URL:['','https://redis:6379','redis://localhost:6379','redis://redis/not-a-db','redis://redis/0?x=y'],
  JWT_SECRET:['short',''], PAYMENT_DATA_KEY:['secret-do-not-print','aa'.repeat(31),'zz'.repeat(32)],
  RECAPTCHA_ALLOWED_HOSTNAMES:['localhost','https://example.com','*.example.com','example.com:443','bad..com','-bad.com','ultrawaveinteractive.com,'],
  RECAPTCHA_MIN_SCORE:['','0.49','1.1','Infinity','0x1'], EMAIL_FROM:['Name <sender@example.test>','bad','sender@example.test\nBcc:x@y.test'],
  SALES_TEAM_EMAIL:['bad'], RESEND_FROM_EMAIL:['bad','Name\r\n <sender@example.test>'],
  FRONTEND_URL:['http://localhost:3000','https://127.0.0.1','https://ultrawaveinteractive.com/path','https://user:private@ultrawaveinteractive.com','https://wrong.example.com'],
  RL_LOGIN_LIMIT:['0','Infinity','3x','10001'], RL_REGISTRATIONVERIFY_LIMIT:['0','10001'], RL_REGISTRATIONVERIFY_WINDOW:['0','604801'], RL_SALESBOTCHALLENGE_LIMIT:['0','Infinity','10001'], RL_SALESBOTCHALLENGE_WINDOW:['0','1.5','604801'], RL_OTPSEND_WINDOW:['','1.2','604801'],
  AI_DAILY_BUDGET_CENTS:['-1','1.5',''], SLOW_REQUEST_MS:['0','oops'],
  CSP_REPORT_ONLY:['yes'], LOG_LEVEL:['unknown'], TRUST_PROXY:['true'], CORS_ORIGIN:['https://example.test'],
})) for (const [index,value] of values.entries()) test(`invalid ${name} case ${index+1} fails sanitized`, () => {
  assert.throws(()=>validateStartupConfig({...valid(),[name]:value}), error => {
    assert.match(error.message,new RegExp(name));
    assert.ok(!error.message.includes('secret-do-not-print'));assert.ok(!error.message.includes('user:private'));
    return true;
  });
});
test('optional settings and explicit production origin are accepted',()=>{
  validateStartupConfig({...valid(),FRONTEND_URL:'https://www.ultrawaveinteractive.com',RESEND_FROM_EMAIL:'Recovery <sender@example.test>',RECAPTCHA_MIN_SCORE:'0.8',RL_LOGIN_LIMIT:'3',CSP_REPORT_ONLY:'false',LOG_LEVEL:'warn',AI_DAILY_BUDGET_CENTS:'100',OPENAI_MODEL:'gpt-4o-mini'});
});
test('enabled cost caps require the existing priced model configuration',()=>{
  assert.throws(()=>validateStartupConfig({...valid(),AI_DAILY_BUDGET_CENTS:'100'}),/OPENAI_MODEL/);
  assert.throws(()=>validateStartupConfig({...valid(),AI_DAILY_BUDGET_CENTS:'100',OPENAI_MODEL:'unknown'}),/OPENAI_MODEL/);
});
test('rate override contract covers every active app policy',()=>{
  const source=fs.readFileSync(path.resolve(__dirname,'../../app.cjs'),'utf8').split('const LIMIT_CONFIG = {')[1].split('// Health & readiness')[0];
  const names=[...source.matchAll(/^  (\w+): \{/gm)].map(m=>m[1]);assert.deepEqual(names.sort(),[...RATE_POLICIES].sort());
});
for (const name of ['DATABASE_URL','REDIS_URL','JWT_SECRET','RECAPTCHA_SECRET_KEY','RESEND_API_KEY','SQUARE_ACCESS_TOKEN','PAYMENT_DATA_KEY']) test(`invalid startup ${name} exits before app, listener, or worker`,()=>{
  const env=valid();delete env[name];
  const result=spawnSync(process.execPath,['--require',path.resolve(__dirname,'../helpers/startup-tripwire.cjs'),path.resolve(__dirname,'../../server.cjs')],{env,encoding:'utf8',timeout:5000});
  assert.equal(result.status,1,result.stderr);assert.match(result.stderr,/Startup configuration rejected/);
  assert.ok(!result.stderr.includes('STARTUP_BOUNDARY_REACHED'));assert.equal(result.stdout,'');
});

test('operator configuration command validates without importing listener or worker boundaries', () => {
  const command = [
    '--require', path.resolve(__dirname,'../helpers/startup-tripwire.cjs'),
    path.resolve(__dirname,'../../scripts/check-config.cjs'),
  ];
  const accepted = spawnSync(process.execPath,command,{env:valid(),encoding:'utf8',timeout:5000});
  assert.equal(accepted.status,0,accepted.stderr);
  assert.match(accepted.stdout,/Backend configuration valid/);
  assert.equal(accepted.stderr,'');
  const env = valid(); env.PAYMENT_DATA_KEY = 'synthetic-secret-never-log';
  const rejected = spawnSync(process.execPath,command,{env,encoding:'utf8',timeout:5000});
  assert.equal(rejected.status,1,rejected.stderr);
  assert.match(rejected.stderr,/PAYMENT_DATA_KEY/);
  assert.ok(!rejected.stderr.includes(env.PAYMENT_DATA_KEY));
  assert.ok(!rejected.stderr.includes('STARTUP_BOUNDARY_REACHED'));
});
