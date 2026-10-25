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
  let blogMode = 'healthy', blogVersion = 'Initial', blogRequests = 0;
  const blogPost = () => ({ id: 'fixture', slug: 'fixture', title: `${blogVersion} article`, content: '<p>Fixture content</p>', createdAt: '2026-01-01T00:00:00Z' });
  app.get('/api/blog/:slug', (req,res) => {
    blogRequests++;
    if (blogMode === '503') return res.status(503).json({ error: 'Unavailable' });
    if (blogMode === 'json') return res.type('text').send('invalid JSON');
    if (blogMode === 'shape') return res.json({ unexpected: true });
    if (req.params.slug === 'list') return res.json({ posts: blogMode === 'empty' ? [] : [blogPost()] });
    if (blogMode === 'deleted' && req.params.slug === 'fixture') return res.status(404).json({ error: 'Not found' });
    if (req.params.slug === 'missing') return res.status(404).json({ error: 'Not found' });
    return res.json(blogPost());
  });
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
  // Exercise the production implementation with one-second intervals only in
  // this disposable copy, avoiding several minutes of wall-clock waits.
  for (const file of ['app/blog/page.jsx', 'app/blog/[slug]/page.jsx', 'lib/blogData.cjs']) {
    const target = path.join(cwd, file), original = fs.readFileSync(target, 'utf8');
    assert.match(original, /revalidate(?::| =) 60/);
    fs.writeFileSync(target, original.replace(/revalidate: 60/g, 'revalidate: 1').replace(/revalidate = 60/g, 'revalidate = 1'));
  }
  const run = (script) => new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[script],{cwd,env,stdio:['ignore','pipe','pipe'],signal:t.signal,timeout:120000,killSignal:'SIGKILL'});let output='';
    child.stdout.on('data',c=>output+=c);child.stderr.on('data',c=>output+=c);
    child.once('error',reject); child.once('exit',code=>{fs.writeFileSync('/tmp/uw-frontend-build.log',output);code===0?resolve():reject(Error(output));});
  });
  // Control route reproduces the original caught-error pattern using the same
  // installed Next version. It exists only in this temporary test build.
  const probe = path.join(cwd, 'app/blog-caught-probe'); fs.mkdirSync(probe);
  fs.writeFileSync(path.join(probe, 'page.jsx'), `export const revalidate = 1;
    export default async function Page() {
      try {
        const res = await fetch(process.env.BACKEND_INTERNAL_URL + '/api/blog/list?limit=200', { next: { revalidate: 1 } });
        if (!res.ok) throw Error('API failure');
        await res.json();
        return <p>Probe healthy</p>;
      } catch { return <p>The blog is temporarily unavailable.</p>; }
    }`);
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
  const readBlog = async route => {
    const res = await fetch(base + route);
    return { res, html: await res.text() };
  };
  for (const route of ['/blog', '/blog/fixture']) {
    const { res, html } = await readBlog(route);
    assert.equal(res.status, 200); assert.match(html, /Initial article/);
    assert.match(res.headers.get('cache-control'), /s-maxage=1/);
    assert.ok(['HIT','STALE'].includes(res.headers.get('x-nextjs-cache')));
    assert.match(html, /rel="canonical"/); assert.match(html, /property="og:title"/);
    if (route.endsWith('fixture')) {
      const document = new JSDOM(html).window.document;
      const data = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent);
      assert.equal(data['@type'], 'BlogPosting'); assert.equal(data.headline, 'Initial article');
      assert.equal(data.mainEntityOfPage['@id'], env.NEXT_PUBLIC_SITE_URL + route);
      assert.match(html, /Fixture content/);
    } else assert.match(html, /href="\/blog\/fixture"/);
  }
  for (const failure of ['503', 'json', 'shape']) {
    blogMode = failure;
    await new Promise(resolve => setTimeout(resolve, 1200));
    const before = blogRequests;
    for (let round = 0; round < 3; round++) {
      for (const route of ['/blog', '/blog/fixture']) {
        const { res, html } = await readBlog(route);
        assert.equal(res.status, 200); assert.match(html, /Initial article/);
        assert.doesNotMatch(html, /temporarily unavailable|Something went wrong/);
      }
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.ok(blogRequests > before, 'failed backend refresh was actually attempted');
    if (failure === '503') {
      let poisoned;
      for (let i = 0; i < 30; i++) {
        poisoned = await readBlog('/blog-caught-probe');
        if (poisoned.res.headers.get('x-nextjs-cache') === 'HIT' && poisoned.html.includes('The blog is temporarily unavailable.')) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(poisoned.res.status, 200);
      assert.equal(poisoned.res.headers.get('x-nextjs-cache'), 'HIT');
      assert.match(poisoned.html, /The blog is temporarily unavailable/);
    }
  }
  const cold = await readBlog('/blog/cold');
  assert.equal(cold.res.status, 500);
  assert.match(cold.html, /Something went wrong|An error occurred|Internal Server Error/);
  assert.doesNotMatch(cold.res.headers.get('cache-control') || '', /s-maxage/);
  blogMode = 'healthy'; blogVersion = 'Recovered';
  const poll = async (route, pattern) => {
    for (let i = 0; i < 30; i++) {
      const result = await readBlog(route);
      if (result.res.status === 200 && pattern.test(result.html)) return result;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert.fail(`Blog did not recover: ${route}\n${output}`);
  };
  for (const route of ['/blog', '/blog/fixture', '/blog/cold']) await poll(route, /Recovered article/);
  assert.equal((await readBlog('/blog/missing')).res.status, 404);
  blogMode = 'deleted';
  for (let i = 0; i < 30; i++) {
    const result = await readBlog('/blog/fixture');
    if (result.res.status === 404) break;
    assert.ok(i < 29, 'deleted post must stop serving cached content');
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  blogMode = 'empty';
  await poll('/blog', /No blog posts have been published yet/);
  assert.match(output, /blog_retrieval_failed/);
  assert.match(output, /invalid_json/); assert.match(output, /invalid_response/);

});
