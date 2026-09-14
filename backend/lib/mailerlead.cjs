const { leadInput } = require('./captureInput.cjs');
const { render,sendCaptureEmail } = require('./captureEmail.cjs');
function leadEmail(lead) {
  const data = leadInput(lead);
  return render('New Lead from Ultrawave Salesbot',[
    ['Name',data.name],['Email',data.email],['Phone',data.phone],['Company',data.company],
    ['Project Details',data.projectDetails],['Estimated Budget',data.estimatedBudget],['Timeline',data.timeline],
  ]);
}
async function sendNewLeadEmail(lead,key,client) { return sendCaptureEmail(leadEmail(lead),key,client); }
module.exports = {leadEmail,sendNewLeadEmail};
