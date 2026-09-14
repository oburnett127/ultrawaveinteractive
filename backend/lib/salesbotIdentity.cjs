const {createHash,randomBytes,randomUUID} = require('node:crypto');
const {CaptureError,uuid} = require('./captureInput.cjs');
const key = token => 'salesbot:v2:token:'+createHash('sha256').update(token).digest('hex');
async function authorize(redis,req) {
  const token = req.get('X-Salesbot-Token');
  const id = req.get('X-Salesbot-Session');
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new CaptureError('Invalid salesbot authorization.',403);
  try { uuid(id); } catch { throw new CaptureError('Invalid salesbot authorization.',403); }
  if (Object.hasOwn(req.cookies || {},'salesbot_session') && req.cookies.salesbot_session !== id) throw new CaptureError('Conversation identity mismatch.',403);
  const stored = await redis.get(key(token));
  if (stored !== id) throw new CaptureError('Invalid salesbot authorization.',403);
  if (!await redis.expire(key(token),600)) throw new CaptureError('Invalid salesbot authorization.',403);
  return id;
}
async function issue(redis,db) {
  const sessionId = randomUUID(),token = randomBytes(32).toString('hex');
  await db.salesConversation.create({data:{id:sessionId,state:{lead:{},messages:[],introShown:false}}});
  await redis.setEx(key(token),600,sessionId);
  return {sessionId,token,revision:0};
}
module.exports = {authorize,issue};
