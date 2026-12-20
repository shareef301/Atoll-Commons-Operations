import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import {duesSummary} from '../lib/governance.ts';
import {duesPlans,planState} from '../lib/dues.ts';

const owner:Actor={name:'Administrator',email:'owner@example.test',role:'System owner',governance:false,projects:[]};
// Two members: person0 holds an ExCo seat from October 2026; person1 never does.
function fixture(){
 const d=seedData();d.mode='live';
 d.members=[0,1].map(i=>({id:'member'+i,title:'Person '+i,status:'Active',email:'person'+i+'@example.test'}));
 d.committee=[{id:'seat0',title:'Treasurer',person:'Person 0',memberId:'member0',status:'Active',date:'2026-10-01',end:'2099-12-31'}];
 for(const m of d.members)applyCommand(d,{type:'dues_account',memberId:m.id,startMonth:'2026-09',opening:0,confirm:true,reason:'Confirmed zero prior balance'},owner);
 return d;
}
const plan=(d:ReturnType<typeof fixture>,values:Record<string,unknown>)=>applyCommand(d,{type:'dues_plan_create',title:'ExCo contribution',amount:50,currency:'USD',frequency:'Monthly',dueDay:10,appliesTo:'exco',effectiveFrom:'2026-11-01',reason:'ExCo resolution BR/2026/004',...values},owner).id!;

test('without plans every member owes the original MVR 50 a month',()=>{
 const d=fixture();assert.equal(duesPlans(d)[0].id,'standard-monthly');
 const s=duesSummary(d,d.members[1],'2026-10-05');assert.deepEqual(s.owed,{MVR:100});assert.deepEqual(s.overdueBy,{MVR:100});assert.equal(s.status,'Payment not recorded');
});

test('an ExCo-only USD plan charges seat holders from its effective month, alongside earlier plans',()=>{
 const d=fixture();
 // The first plan keeps the original setting as a recorded plan, so September and October do not move.
 plan(d,{});assert.equal(d.duesPlans.length,2);assert.equal(d.duesPlans[0].id,'standard-monthly');
 const exco=duesSummary(d,d.members[0],'2026-11-09'),other=duesSummary(d,d.members[1],'2026-11-09');
 assert.deepEqual(exco.owed,{MVR:150,USD:50});assert.deepEqual(exco.overdueBy,{MVR:150},'USD is not late before the 10th');
 assert.deepEqual(other.owed,{MVR:150},'non-ExCo members do not pay the ExCo plan');
 assert.ok(exco.plans.includes('ExCo contribution'));
 assert.deepEqual(duesSummary(d,d.members[0],'2026-11-10').overdueBy,{MVR:150,USD:50});
});

test('ending the standard plan and changing an amount keep earlier months as they were',()=>{
 const d=fixture();const id=plan(d,{});
 applyCommand(d,{type:'dues_plan_end',id:'standard-monthly',lastMonth:'2026-10',reason:'AGM decision: dues for ExCo only'},owner);
 assert.deepEqual(duesSummary(d,d.members[1],'2027-03-15').owed,{MVR:100},'only September and October');
 applyCommand(d,{type:'dues_plan_change',id,amount:75,effectiveFrom:'2027-01-01',reason:'ExCo resolution BR/2026/009'},owner);
 const old=d.duesPlans.find(p=>p.id===id)!,next=d.duesPlans.find(p=>p.previousId===id)!;
 assert.equal(old.effectiveTo,'2026-12');assert.equal(next.amountCents,7500);assert.equal(next.currency,'USD');assert.equal(next.appliesTo,'exco');
 assert.equal(planState(old,'2027-01'),'Ended');assert.equal(planState(next,'2026-12'),'Scheduled');
 // Nov + Dec at USD 50, Jan + Feb + Mar at USD 75.
 assert.deepEqual(duesSummary(d,d.members[0],'2027-03-15').owed,{MVR:100,USD:325});
 assert.throws(()=>applyCommand(d,{type:'dues_plan_change',id:next.id,amount:80,effectiveFrom:'2026-12-01',reason:'x'},owner),/must start after/);
});

test('quarterly and selected-member plans, payments by currency, and who may set plans',()=>{
 const d=fixture();applyCommand(d,{type:'dues_plan_end',id:'standard-monthly',lastMonth:'2026-08',reason:'Replaced'},owner);
 plan(d,{title:'Patron',amount:300,currency:'MVR',frequency:'Quarterly',appliesTo:'selected',memberIds:['member1'],effectiveFrom:'2026-09-01',dueDay:5});
 assert.deepEqual(duesSummary(d,d.members[1],'2027-01-06').owed,{MVR:600},'September and December');
 assert.deepEqual(duesSummary(d,d.members[0],'2027-01-06').owed,{},'not selected');
 d.transactions.push({id:'rcpt',title:'Patron receipt',status:'Reconciled',type:'Income',date:'2026-12-20',amount:300});
 applyCommand(d,{type:'dues_payment',memberId:'member1',transactionId:'rcpt',amount:300,currency:'MVR',reason:'December patron dues'},owner);
 assert.deepEqual(duesSummary(d,d.members[1],'2027-01-06').owed,{MVR:300});
 assert.throws(()=>plan(d,{appliesTo:'selected',memberIds:[]}),/at least one member/);
 assert.throws(()=>plan(d,{dueDay:31}),/1 to 28/);
 assert.throws(()=>plan(d,{currency:'EUR'}),/MVR or USD/);
 assert.throws(()=>plan(d,{reason:''}),/reference is required/);
 assert.throws(()=>applyCommand(d,{type:'dues_plan_create',title:'x',amount:1,effectiveFrom:'2027-01',reason:'x'},{...owner,role:'Treasurer'}),/Only ExCo or the system owner/);
});
