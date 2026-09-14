const { contactInput } = require('./captureInput.cjs');
const { render,sendCaptureEmail } = require('./captureEmail.cjs');
function contactEmail(input) {
  const data = contactInput({name:input.name,email:input.fromEmail,phone:input.phone,message:input.message});
  return render('New Contact Request',[
    ['Name',data.name],['Email',data.fromEmail],['Phone',data.phone],['Message',data.message],
  ],data.fromEmail);
}
async function sendContactEmail(input,key,client) { return sendCaptureEmail(contactEmail(input),key,client); }
module.exports = sendContactEmail;
module.exports.contactEmail = contactEmail;
