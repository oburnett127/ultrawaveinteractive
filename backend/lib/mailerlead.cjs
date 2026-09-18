const { completeSalesLead } = require('./captureInput.cjs');
const { render } = require('./captureEmail.cjs');
function leadEmail(lead) {
  const data = completeSalesLead(lead);
  return render('New Lead from Ultrawave Salesbot',[
    ['Name',data.name],['Email',data.email],['Phone',data.phone],['Company',data.company],
    ['Project Details',data.projectDetails],['Estimated Budget',data.estimatedBudget],['Timeline',data.timeline],
  ]);
}
module.exports = {leadEmail};
