// Per-tab storage preserves reloads. Web Locks detects copied sessionStorage in
// duplicated tabs: the second tab starts a separately authorized conversation.
function makeSalesChatClient({storage,locks,uuid,fetchImpl,solvePuzzle}) {
  const key = 'salesbot.v2';
  const lifetime = new AbortController();
  const network = fetchImpl;
  fetchImpl = (url, options) => network(url, { ...options, signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000), ...(options.signal ? [options.signal] : [])]) });
  let current,ready,release,ownedId;
  const save = () => storage.setItem(key,JSON.stringify(current));
  async function own(id) {
    if (lifetime.signal.aborted) throw new Error("Chat initialization cancelled.");
    if (ownedId === id) return true;
    if (!locks) return true; // Server authorization and revision checks still protect reloads.
    return new Promise((resolve,reject) => {
      locks.request('salesbot:'+id,{ifAvailable:true},lock => {
        if (lifetime.signal.aborted) { resolve(false); return; }
        if (!lock) {resolve(false);return;}
        return new Promise(done => {ownedId=id;release=()=>{ownedId=null;done();};resolve(true);});
      }).catch(reject);
    });
  }
  async function initialize(signal) {
    const initializationSignal = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    if (ready) return ready;
    ready = (async () => {
      initializationSignal.throwIfAborted();
      try {current=JSON.parse(storage.getItem(key));} catch {current=null;}
      if (current && !await own(current.sessionId)) current=null;
      if (current) {
        const response=await fetchImpl('/api/salesbot/init',{method:'POST',headers:{'Content-Type':'application/json','X-Salesbot-Session':current.sessionId,'X-Salesbot-Token':current.token},credentials:'include',body:'{}',signal:initializationSignal});
        const data=await response.json();
        if (response.ok && data.ok===true) {
          current.revision=data.revision;current.messages=data.messages;save();return current;
        }
        if (response.status!==403) throw new Error('Chat unavailable. Please retry.');
        if (current.pending) throw new Error('Conversation authorization expired with an unconfirmed message. Contact our team before starting another submission.');
        release?.();current=null;storage.removeItem(key);
      }
      const issued=await fetchImpl('/api/salesbot/challenge',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',cache:'no-store',body:'{}',signal:initializationSignal});
      const challenge=await issued.json();
      if (!issued.ok || challenge.ok!==true) throw new Error('Chat unavailable. Please retry.');
      const solution=await solvePuzzle(challenge, { signal: initializationSignal });
      const response=await fetchImpl('/api/salesbot/init',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',cache:'no-store',body:JSON.stringify({challengeId:challenge.challengeId,solution}),signal:initializationSignal});
      const data=await response.json();
      if (!response.ok || !data.ok || !data.token || !data.sessionId) throw new Error('Chat initialization failed. Please retry for a fresh challenge.');
      current={sessionId:data.sessionId,token:data.token,revision:data.revision,messages:[]};
      if (locks && !await own(current.sessionId)) throw new Error('Conversation already open.');
      save();return current;
    })().catch(error=>{ready=null;throw error;});
    return ready;
  }
  async function send(message,signal) {
    await initialize(signal);
    if (current.pending && current.pending.message!==message) throw new Error('Retry your previous message before sending a different answer.');
    current.pending ||= {message,requestId:uuid(),revision:current.revision};
    save();
    const response=await fetchImpl('/api/salesbot',{method:'POST',headers:{'Content-Type':'application/json','X-Salesbot-Session':current.sessionId,'X-Salesbot-Token':current.token},credentials:'include',body:JSON.stringify(current.pending),signal});
    const data=await response.json();
    if (!response.ok || data.ok!==true) {
      if ([400,409].includes(response.status)) {delete current.pending;save();}
      throw new Error(data.error || 'Chat unavailable. Retry the same message.');
    }
    current.revision=data.revision;
    current.messages=data.messages;
    delete current.pending;save();return data;
  }
  return {initialize,send,close:()=>{lifetime.abort();release?.();ready=null;}};
}
module.exports={makeSalesChatClient};
