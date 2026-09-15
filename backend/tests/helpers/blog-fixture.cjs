// Disposable build data only. No proxying, provider calls, or repository secrets.
const http = require('node:http');
const os = require('node:os');
const host = Object.values(os.networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
if (!host) throw new Error('A private build-network address is required for the production configuration rehearsal');
const server = http.createServer((req,res) => {
  if (new URL(req.url, 'http://fixture.test').pathname !== '/api/blog/list') { res.writeHead(404);res.end();return; }
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({posts:[]}));
});
server.listen(0,'0.0.0.0',()=>{process.stdout.write(JSON.stringify({origin:`http://${host}:${server.address().port}`})+'\n');});
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(()=>process.exit(0)));
