const validator = require('validator');
class CaptureError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const limits = Object.freeze({name:191,email:191,phone:64,company:191,projectDetails:5000,estimatedBudget:191,timeline:191});
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CaptureError('Invalid request.');
  return value;
}
function keys(value, allowed) {
  object(value);
  if (Object.keys(value).some(key=>!allowed.includes(key))) throw new CaptureError("Unexpected request field.");
}
function text(value, field, max, min = 1) {
  if (typeof value !== 'string' || value.length > max || value.trim().length < min || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) throw new CaptureError(`Invalid ${field}.`);
  return value.trim();
}
function uuid(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) throw new CaptureError('Invalid request identity.');
  return value;
}
function leadField(field, value) {
  if (!Object.hasOwn(limits,field)) throw new CaptureError('Invalid lead field.');
  const result = text(value,field,limits[field]);
  if (field === 'email' && !validator.isEmail(result,{allow_display_name:false,allow_utf8_local_part:false})) throw new CaptureError('Invalid email.');
  return result;
}
// Salesbot fields are all required; the direct-lead API still supports drafts.
function salesLeadField(field, value) {
  const result = leadField(field, value);
  if (/^(?:not[ _-]*provided|not[ _-]*specified|undefined|null|n\/a|[-—]+)$/i.test(result)) throw new CaptureError(`Invalid ${field}. Please answer this question.`);
  return result;
}
function salesLeadStatus(lead = {}) {
  const data = {}, missing = [];
  for (const field of Object.keys(limits)) {
    try { data[field] = salesLeadField(field, lead?.[field]); }
    catch (error) { if (!(error instanceof CaptureError)) throw error; missing.push(field); }
  }
  return {data, missing, complete:missing.length === 0};
}
function completeSalesLead(lead) {
  const status = salesLeadStatus(lead);
  if (!status.complete) throw new CaptureError(`Missing or invalid ${status.missing.join(', ')}.`);
  return status.data;
}
// Explicitly labeled answers can arrive in any order, without guessing from prose.
function salesAnswers(message, currentField) {
  const aliases = {name:'name',email:'email',phone:'phone',company:'company',
    'project details':'projectDetails','project description':'projectDetails',projectdetails:'projectDetails',
    budget:'estimatedBudget','estimated budget':'estimatedBudget',estimatedbudget:'estimatedBudget',timeline:'timeline'};
  const lines = message.split(/\r?\n/);
  const matches = lines.map(line => /^([a-z ]+):\s*(.*)$/i.exec(line));
  if (matches.every(match => match && aliases[match[1].trim().toLowerCase()])) {
    const data = {};
    for (const match of matches) {
      const field = aliases[match[1].trim().toLowerCase()];
      data[field] = salesLeadField(field,match[2]);
    }
    return data;
  }
  return currentField ? {[currentField]:salesLeadField(currentField,message)} : {};
}
function leadInput(value) {
  keys(value,[...Object.keys(limits),"requestId"]);
  const data = {};
  for (const field of Object.keys(limits)) if (Object.hasOwn(value,field)) data[field] = leadField(field,value[field]);
  if (!data.name && !data.email && !data.phone) throw new CaptureError('Name, email, or phone is required.');
  return data;
}
function contactInput(value) {
  keys(value,["name","email","phone","message","requestId","recaptchaToken"]);
  const data = {name:text(value.name,'name',191),fromEmail:leadField('email',value.email),phone:'',message:text(value.message,'message',5000,5)};
  if (Object.hasOwn(value,'phone')) data.phone = text(value.phone,'phone',64,0);
  return data;
}
function salesInput(value) {
  keys(value,["message","requestId","revision"]);
  const requestId = uuid(value.requestId);
  if (!Number.isSafeInteger(value.revision) || value.revision < 0) throw new CaptureError('Invalid conversation revision.');
  return {requestId,revision:value.revision,message:text(value.message,'message',5000)};
}
module.exports = {salesLeadField,salesLeadStatus,completeSalesLead,salesAnswers,CaptureError,limits,object,keys,text,uuid,leadField,leadInput,contactInput,salesInput};
