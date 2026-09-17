const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { validateDeploymentConfig } = require('../../lib/deploymentConfig.cjs');
const backend = require('../helpers/production-config.cjs');
const frontend = () => ({ NODE_ENV:'production', BACKEND_INTERNAL_URL:'http://backend:8080', NEXT_PUBLIC_SITE_URL:'https://ultrawaveinteractive.com', NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic', NEXT_PUBLIC_SQUARE_APPLICATION_ID:'synthetic', NEXT_PUBLIC_SQUARE_LOCATION_ID:'synthetic' });
for (const origin of ['https://ultrawaveinteractive.com','https://www.ultrawaveinteractive.com']) test(`paired production configuration accepts ${origin}`, () => {
  assert.deepEqual(validateDeploymentConfig({...backend(),FRONTEND_URL:origin},{...frontend(),NEXT_PUBLIC_SITE_URL:origin}),{frontendOrigin:origin,backendOrigin:'http://backend:8080'});
});
test('paired configuration rejects contradictory apex/www and unrelated frontend origins', () => {
  for (const origin of ['https://www.ultrawaveinteractive.com','https://other.example']) assert.throws(() => validateDeploymentConfig(backend(),{...frontend(),NEXT_PUBLIC_SITE_URL:origin}),/origins must match/);
});
test('paired configuration requires both production contracts and rejects malformed/private rewrite settings', () => {
  assert.throws(() => validateDeploymentConfig({...backend(),NODE_ENV:'test'},frontend()),/requires production/);
  for (const patch of [{NEXT_PUBLIC_SITE_URL:undefined},{BACKEND_INTERNAL_URL:'http://localhost:8080'},{BACKEND_INTERNAL_URL:'http://backend:8080/api'}]) assert.throws(() => validateDeploymentConfig(backend(),{...frontend(),...patch}));
});
test('deployment check CLI rejects mismatch without echoing environment secrets', () => {
  const env={...backend(),...frontend()};
  const run=patch=>spawnSync(process.execPath,[require.resolve('../../scripts/check-deployment-config.cjs')],{env:{...env,...patch},encoding:'utf8'});
  assert.equal(run({}).status,0);
  const failed=run({NEXT_PUBLIC_SITE_URL:'https://www.ultrawaveinteractive.com'});
  assert.equal(failed.status,1); assert.match(failed.stderr,/origins must match/); assert.doesNotMatch(failed.stderr,/synthetic-square|synthetic-only-jwt/);
});
