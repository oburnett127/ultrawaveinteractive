// Preserve the configured model prices. Integer microcents avoid rounding every
// small request down to zero while keeping Redis arithmetic exact.
const MODEL_PRICING_PER_1M = Object.freeze({'gpt-4o-mini':{input:0.15,output:0.60}});
const UNITS_PER_CENT = 1000000;
function costUnits({model,inputTokens,outputTokens}) {
  const price = typeof model === 'string' && Object.hasOwn(MODEL_PRICING_PER_1M,model) ? MODEL_PRICING_PER_1M[model] : null;
  if (!price || ![inputTokens,outputTokens].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1000000)) throw new Error('Invalid AI pricing inputs');
  return Math.ceil(inputTokens*price.input*100+outputTokens*price.output*100);
}
function reserveUnits(request) {
  if (!Array.isArray(request.messages) || !request.messages.length || !Number.isSafeInteger(request.max_tokens) || request.max_tokens<1 || request.max_tokens>1000) throw new Error('Invalid AI request bounds');
  if (request.messages.some(m=>!['system','user','assistant'].includes(m.role)||typeof m.content!=='string')) throw new Error('Invalid AI prompt');
  // Byte length is a conservative upper bound on byte-pair text tokens; include
  // serialized role/framing overhead and margin. Every actual call is bounded.
  const inputTokens = Buffer.byteLength(JSON.stringify(request.messages),'utf8') + 1024;
  if (inputTokens>100000) throw new Error('AI prompt too large');
  return costUnits({model:request.model,inputTokens,outputTokens:request.max_tokens});
}
module.exports = {MODEL_PRICING_PER_1M,UNITS_PER_CENT,costUnits,reserveUnits};
