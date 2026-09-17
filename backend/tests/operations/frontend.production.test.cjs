const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
if (process.env.OPERATIONS_FRONTEND !== '1') test('production document verification requires OPERATIONS_FRONTEND=1', {skip:true},()=>{});
else test('real production Next HTML headers and public sitemap proxy with changing authoritative data', {timeout:180000}, async t => {
  // This fixture runs the actual backend sitemap generator, with synthetic data
  // at its MySQL boundary. Real MySQL semantics are covered in publishing.test.
  let posts = [];
  const id = require.resolve('../../lib/prisma.cjs');
  require.cache[id] = {id,filename:id,loaded:true,exports:{blogPost:{findMany:async()=>posts}}};
  process.env.FRONTEND_URL='https://ultrawaveinteractive.com';
  const express = require('express'), app=express();
  const browserPolicy = require('../../lib/browserSecurity.cjs').makeBrowserSecurity({NODE_ENV:'production',FRONTEND_URL:'https://ultrawaveinteractive.com'});
  app.use(browserPolicy.cors, browserPolicy.csrf);
  app.post('/api/browser-security-probe', (req,res) => {
    res.cookie('token','synthetic-proxy-cookie',{httpOnly:true,secure:true,sameSite:'lax',path:'/'});
    res.json({cookieReceived:req.get('Cookie') === 'token=synthetic-proxy-cookie'});
  });
  app.get('/api/blog/list',(req,res)=>res.json({posts:[]}));
  app.use(require('../../routes/sitemap.route.cjs'));
  const backend=app.listen(0,'0.0.0.0'); await new Promise(r=>backend.once('listening',r));t.after(()=>backend.close());
  const host=Object.values(os.networkInterfaces()).flat().find(a=>a.family==='IPv4'&&!a.internal)?.address;
  assert.ok(host);
  const env={...process.env,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',BACKEND_INTERNAL_URL:`http://${host}:${backend.address().port}`,NEXT_PUBLIC_SITE_URL:'https://ultrawaveinteractive.com',NEXT_PUBLIC_RECAPTCHA_SITE_KEY:'synthetic',NEXT_PUBLIC_SQUARE_APPLICATION_ID:'synthetic',NEXT_PUBLIC_SQUARE_LOCATION_ID:'synthetic'};
  const source=path.resolve(__dirname,'../../..');
  const context=require('../../scripts/release-tools.cjs').cleanContext();
  t.after(()=>fs.rmSync(context,{recursive:true,force:true}));
  // Exclude local env files by using the release context; copy installed packages
  // so production Turbopack resolves entirely within that isolated build root.
  for(const directory of ['node_modules','frontend/node_modules']) fs.cpSync(path.join(source,directory),path.join(context,directory),{recursive:true,mode:fs.constants.COPYFILE_FICLONE});
  const cwd=path.join(context,'frontend');
  const run = (script) => new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[script],{cwd,env,stdio:['ignore','pipe','pipe'],signal:t.signal,timeout:120000,killSignal:'SIGKILL'});let output='';
    child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
    child.once('error',reject); child.once('exit',code=>{fs.writeFileSync('/tmp/uw-frontend-build.log',output);code===0?resolve():reject(Error(output));});
  });
  await run('scripts/build.cjs');
  const portServer=http.createServer();await new Promise(r=>portServer.listen(0,'127.0.0.1',r));const port=portServer.address().port;await new Promise(r=>portServer.close(r));
  const child=spawn(process.execPath,[require.resolve('next/dist/bin/next',{paths:[cwd]}),'start','-p',String(port),'-H','127.0.0.1'],{cwd,env,stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
  t.after(async()=>{
    if(child.exitCode !== null || child.signalCode !== null)return;
    const exited=new Promise(r=>child.once('exit',r));
    const timer=setTimeout(()=>child.kill('SIGKILL'),3000);
    try{child.kill('SIGTERM');await exited;}finally{clearTimeout(timer);}
  });
  const base=`http://127.0.0.1:${port}`;
  let response;
  for(let i=0;i<100;i++){try{response=await fetch(base,{signal:AbortSignal.timeout(1000)});break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.ok(response,output);assert.equal(response.status,200);
  assert.match(await response.text(),/<html/);
  const csp=response.headers.get('content-security-policy');
  for(const value of ["default-src 'self'","frame-ancestors 'none'","object-src 'none'",'https://web.squarecdn.com','https://www.google.com/recaptcha/',"worker-src 'self'"])assert.ok(csp.includes(value),value);
  assert.ok(!csp.includes('unsafe-eval'));assert.ok(!csp.includes('*'));
  for(const [key,value] of [['x-frame-options','DENY'],['x-content-type-options','nosniff'],['referrer-policy','strict-origin-when-cross-origin'],['strict-transport-security','max-age=31536000']])assert.equal(response.headers.get(key),value);
  assert.match(response.headers.get('permissions-policy'),/camera=\(\)/);
  const proxyPost = headers => fetch(base+'/api/browser-security-probe',{method:'POST',headers});
  const proxied = await proxyPost({Origin:env.NEXT_PUBLIC_SITE_URL,'Sec-Fetch-Site':'same-origin',Cookie:'token=synthetic-proxy-cookie'});
  assert.equal(proxied.status,200); assert.equal((await proxied.json()).cookieReceived,true);
  const cookie = proxied.headers.getSetCookie()[0];
  assert.match(cookie,/; HttpOnly/); assert.match(cookie,/; Secure/); assert.match(cookie,/; SameSite=Lax/); assert.doesNotMatch(cookie,/; Domain=/i);
  assert.equal((await proxyPost({Origin:'https://hostile.example'})).status,403);
  assert.equal((await proxyPost({})).status,403);
  const sitemap=async()=>{const res=await fetch(base+'/sitemap.xml');assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/application\/xml/);const xml=await res.text();const doc=new JSDOM(xml,{contentType:'application/xml'}).window.document;assert.equal(doc.querySelector('parsererror'),null);return xml;};
  const initial=await sitemap();assert.ok(initial.includes('/portfolio'));assert.ok(initial.includes('/services/catering'));
  posts=[{slug:'new-post',updatedAt:new Date()}];assert.ok((await sitemap()).includes('/blog/new-post'));
  posts=[];assert.ok(!(await sitemap()).includes('/blog/new-post'));
});
