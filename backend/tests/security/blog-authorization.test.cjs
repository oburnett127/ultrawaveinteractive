const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { credentialFingerprint, matchesCredential } = require('../../lib/credential.cjs');

function load(file, dependencies) {
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve(file), 'utf8'), {module,exports:module.exports,require:name => {
    if (name in dependencies) return dependencies[name];
    throw Error(`Unexpected dependency ${name}`);
  }});
  return module.exports;
}

for (const identity of ['anonymous', 'inactive', 'ordinary', 'admin', 'revoked', 'unavailable']) {
  test(`blog PUT/DELETE and current identity enforce live authorization: ${identity}`, async () => {
    let accesses = 0;
    const user = {id:7,email:'admin@example.test',isAdmin:['admin','inactive'].includes(identity),isActive:identity !== 'inactive',passwordHash:'synthetic-hash'};
    const session = {userId:7,credential:credentialFingerprint(user.passwordHash)};
    const logger = {error() {}};
    const guard = load('../../guards/requireOtpVerified.cjs', {
      '../lib/prisma.cjs':{user:{findUnique:async () => user}},
      '../lib/authSession.cjs':{getAuthSession:async token => {
        assert.equal(token, 'synthetic-token');
        if (identity === 'unavailable') throw Error('Store unavailable');
        return ['anonymous','revoked'].includes(identity) ? null : session;
      }},
      '../lib/credential.cjs':{matchesCredential},'../lib/logger.cjs':logger,
    });
    const routes = [];
    const router = {put:(path,...handlers) => routes.push({path,handlers}),delete:(path,...handlers) => routes.push({path,handlers})};
    load('../../routes/blogAdmin.route.cjs', {
      express:{Router:() => router},'sanitize-html':{},
      '../lib/prisma.cjs':{blogPost:{findUnique:async () => {accesses++;return null;}}},
      '../lib/logger.cjs':logger,'../lib/blogCache.cjs':{invalidateBlog:async () => {}},
      '../guards/requireOtpVerified.cjs':guard,'../lib/asyncHandler.cjs':fn => fn,
      '../lib/blogWrites.cjs':{makeBlogWrites:() => ({}),BlogConflict:class extends Error {}},
    });
    for (const route of routes) {
      assert.equal(route.path, '/:id');
      const req = {cookies:{token:'synthetic-token'},params:{id:'post-id'},body:{version:0,title:'Title',content:'Body'}};
      const res = {code:200,setHeader() {},status(code) {this.code=code;return this;},json(body) {this.body=body;return this;}};
      await route.handlers[0](req,res,() => route.handlers[1](req,res));
      assert.equal(res.code, identity === 'admin' ? 404 : identity === 'ordinary' ? 403 : identity === 'unavailable' ? 503 : 401);
    }
    assert.equal(accesses, identity === 'admin' ? 2 : 0);
    let me;
    load('../../routes/authMe.route.cjs', {
      express:{Router:() => ({get:(_path,handler) => {me=handler;}})},
      '../guards/requireOtpVerified.cjs':guard,'../lib/securityInput.cjs':{securityHandler:fn => fn},
    });
    const res = {code:200,status(code) {this.code=code;return this;},json(body) {this.body=body;return this;}};
    if (identity === 'unavailable') await assert.rejects(me({cookies:{token:'synthetic-token'}},res));
    else {
      await me({cookies:{token:'synthetic-token'}},res);
      assert.equal(res.code, ['admin','ordinary'].includes(identity) ? 200 : 401);
      assert.equal(JSON.stringify(res.body), JSON.stringify(['admin','ordinary'].includes(identity)
        ? {authenticated:true,user:{id:7,email:user.email,isAdmin:user.isAdmin}} : {authenticated:false}));
    }
  });
}
