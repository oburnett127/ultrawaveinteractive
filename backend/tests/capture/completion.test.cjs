const test = require('node:test');
const assert = require('node:assert/strict');
const {salesLeadStatus,completeSalesLead,salesAnswers,limits} = require('../../lib/captureInput.cjs');
const {runSalesbotConversation} = require('../../services/runSalesbotConversation.cjs');
const {leadEmail} = require('../../lib/mailerlead.cjs');
const full = {name:'Alice',email:'alice@example.com',phone:'5551234567',company:'Acme',projectDetails:'Booking website',estimatedBudget:'$2,500–$5,000',timeline:'Next month'};
for (const field of Object.keys(full)) {
  for (const value of [undefined,null,'','  ','Not provided','not specified','undefined','null','N/A',{},123,'x'.repeat(limits[field]+1)]) {
    test(`completion requires valid ${field}: ${JSON.stringify(value)?.slice(0,35)}`,async()=>{
      const lead = {...full,[field]:value};
      assert.equal(salesLeadStatus(lead).complete,false);
      assert.throws(()=>completeSalesLead(lead));
      assert.throws(()=>leadEmail(lead));
      const session={lead,introShown:true};
      const result=await runSalesbotConversation({session});
      assert.equal(result.done,false);assert.equal(session.lastQuestionField,field);
    });
  }
}
test('invalid email cannot satisfy completion',()=>assert.equal(salesLeadStatus({...full,email:'not-email'}).complete,false));
test('free-text ranges and explicit uncertainty remain valid',()=>{
  for (const value of ['$2,500–$5,000','unknown','undecided','flexible']) {
    assert.equal(completeSalesLead({...full,estimatedBudget:value,timeline:value}).estimatedBudget,value);
  }
});
test('labeled out-of-order answers skip only the supplied fields',async()=>{
  const session={lead:{...full},introShown:true};delete session.lead.estimatedBudget;delete session.lead.timeline;
  Object.assign(session.lead,salesAnswers('Timeline: flexible','estimatedBudget'));
  assert.equal((await runSalesbotConversation({session})).done,false);
  assert.equal(session.lastQuestionField,'estimatedBudget');
  Object.assign(session.lead,salesAnswers('Budget: undecided','estimatedBudget'));
  assert.equal((await runSalesbotConversation({session})).done,true);
  assert.equal(session.lastQuestionField,null);
});
test('precollected complete lead does not crash introduction or ask again',async()=>{
  assert.equal((await runSalesbotConversation({session:{lead:{...full}}})).done,true);
});
