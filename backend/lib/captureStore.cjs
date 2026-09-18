const {createHash,randomUUID} = require('node:crypto');
const {CaptureError,salesLeadStatus,completeSalesLead} = require('./captureInput.cjs');
const {leadEmail} = require('./mailerlead.cjs');
const {runSalesbotConversation} = require('../services/runSalesbotConversation.cjs');
const {contactEmail} = require('./sendContactEmail.cjs');
const {sendCaptureEmail} = require('./captureEmail.cjs');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function enqueue(tx,id,payload,payloadHash = hash(payload)) {
  try { return await tx.captureNotification.create({data:{id,payload,payloadHash}}); }
  catch (error) {
    if (error.code !== 'P2002') throw error;
    return tx.captureNotification.findUniqueOrThrow({where:{id}});
  }
}
async function acceptSalesOperation(db,conversationId,input,advance) {
  return db.$transaction(async tx => {
    // Serialize across processes; a timed-out transaction cannot publish stale
    // state. No expiring Redis lock can authorize an unfenced database write.
    const rows = await tx.$queryRaw`SELECT id FROM SalesConversation WHERE id = ${conversationId} FOR UPDATE`;
    if (!rows.length) throw new CaptureError('Conversation unavailable. Start a new conversation.',403);
    const key = {conversationId_requestId:{conversationId,requestId:input.requestId}};
    const previous = await tx.salesOperation.findUnique({where:key});
    const payloadHash = hash({message:input.message,revision:input.revision});
    if (previous) {
      if (previous.payloadHash !== payloadHash) throw new CaptureError('Request identity already used.',409);
      return previous.response;
    }
    const row = await tx.salesConversation.findUniqueOrThrow({where:{id:conversationId}});
    if (row.revision !== input.revision) throw new CaptureError('Conversation changed. Reload before answering the current question.',409);
    const state = row.state;
    let result = state.completed && salesLeadStatus(state.lead).complete
      ? {reply:'Your project details are already captured. Our team will review them shortly.',done:true}
      : await advance(state);
    const status = salesLeadStatus(state.lead);
    // Neither a stale completed flag nor a handler/AI closing reply grants eligibility.
    if (!status.complete && (result.done || state.completed)) {
      result = await runSalesbotConversation({session:state});
      if (state.messages?.at(-1)?.role === 'assistant') state.messages[state.messages.length-1].content = result.reply;
    }
    state.lead = status.data;
    state.completed = status.complete;
    if (status.data.email) {
      const lead = await tx.lead.upsert({where:{conversationId},create:{...status.data,conversationId},update:status.data});
      if (state.completed) await enqueue(tx,`sales:${conversationId}:complete`,leadEmail(completeSalesLead(lead)));
    }
    const revision = row.revision + 1;
    const response = {ok:true,reply:result.reply,revision,done:state.completed,messages:state.messages};
    await tx.salesConversation.update({where:{id:conversationId},data:{state,revision}});
    await tx.salesOperation.create({data:{conversationId,requestId:input.requestId,payloadHash,response}});
    return response;
  },{maxWait:5000,timeout:20000});
}
async function acceptContact(db,requestId,data) {
  const id = `contact:${requestId}`;
  const row = await enqueue(db,id,contactEmail(data),hash(data));
  if (row.payloadHash !== hash(data)) throw new CaptureError('Request identity already used.',409);
  return id;
}
async function acceptDirectLead(db,requestId,data) {
  const payloadHash = hash(data);
  // Native unique constraint resolves simultaneous first submissions, not a
  // check-then-insert. A conflicting payload cannot overwrite the first lead.
  let lead;
  try { lead = await db.lead.create({data:{...data,requestId,payloadHash}}); }
  catch (error) {
    if (error.code !== 'P2002') throw error;
    lead = await db.lead.findUnique({where:{requestId}});
  }
  if (!lead || lead.payloadHash !== payloadHash) throw new CaptureError('Request identity already used.',409);
  return lead;
}
async function deliverNotification(db,id,send = sendCaptureEmail) {
  // Retire legacy initial events, including direct dispatch attempts.
  if (id.startsWith('sales:') && !/^sales:[0-9a-f-]{36}:complete$/.test(id)) return;
  const leaseToken = randomUUID();
  const claimed = await db.$transaction(async tx => {
    const rows = await tx.$queryRaw`SELECT id FROM CaptureNotification WHERE id = ${id} FOR UPDATE`;
    if (!rows.length) return null;
    const row = await tx.captureNotification.findUniqueOrThrow({where:{id}});
    if (id.startsWith('sales:')) {
      const conversationId = id.split(':')[1];
      const conversation = await tx.salesConversation.findUnique({where:{id:conversationId}});
      const lead = await tx.lead.findUnique({where:{conversationId}});
      if (!conversation?.state.completed || !salesLeadStatus(lead).complete) return null;
      // Never alter an attempted payload under the provider's idempotency key.
      if (leadEmail(completeSalesLead(lead)).text !== row.payload.text) throw new CaptureError('Notification requires delivery review.',503);
    }
    const [{time}] = await tx.$queryRaw`SELECT UTC_TIMESTAMP(3) AS time`;
    if (row.state === 'SENT') return {sent:true};
    if (row.state === 'REVIEW') throw new CaptureError('Notification requires delivery review. Do not create a new submission.',503);
    if (row.firstSendAt && time - row.firstSendAt >= 23*60*60*1000) {
      await tx.captureNotification.update({where:{id},data:{state:'REVIEW'}});
      return {review:true};
    }
    if (row.leaseUntil && row.leaseUntil > time) return {busy:true};
    await tx.captureNotification.update({where:{id},data:{state:'SENDING',leaseToken,leaseUntil:new Date(time.getTime()+60000),firstSendAt:row.firstSendAt || time}});
    return row;
  });
  if (!claimed || claimed.sent) return;
  if (claimed.review || claimed.busy) throw new CaptureError('Notification delivery is not confirmed. Retry the same submission.',503);
  try {
    const current = await db.$queryRaw`SELECT id FROM CaptureNotification WHERE id = ${id} AND leaseToken = ${leaseToken} AND state = 'SENDING' AND leaseUntil > UTC_TIMESTAMP(3) AND firstSendAt > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 23 HOUR)`;
    if (!current.length) throw new Error('Notification claim expired');
    const providerId = await send(claimed.payload,id);
    if (typeof providerId !== 'string' || !providerId || providerId.length > 191) throw new Error('Invalid provider acknowledgement');
    const result = await db.captureNotification.updateMany({where:{id,leaseToken,state:'SENDING'},data:{state:'SENT',providerId,leaseUntil:null,leaseToken:null}});
    if (result.count !== 1) throw new Error('Notification lease changed');
  } catch {
    // Unknown outcomes retain the immutable payload, first-send time, and key.
    // A stale sender cannot revert SENT or a newer claim.
    await db.captureNotification.updateMany({where:{id,leaseToken,state:'SENDING'},data:{leaseUntil:null,leaseToken:null}});
    throw new CaptureError('Notification delivery is not confirmed. Retry the same submission.',503);
  }
}
async function deliverSalesNotifications(db,id,send) {
  await deliverNotification(db,`sales:${id}:complete`,send);
}
module.exports = {hash,acceptSalesOperation,acceptContact,acceptDirectLead,deliverNotification,deliverSalesNotifications};
