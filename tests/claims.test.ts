import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import {projectWorkspace,fileAccess,type AccessSession} from '../lib/access.ts';
import {pendingAlerts} from '../lib/notifications.ts';
import {directMessage} from '../server/telegram.ts';

const person=(name:string,role:string):Actor=>({name,email:name.toLowerCase().replace(/ /g,'.')+'@example.test',role,governance:false,projects:[]});
const member=person('Aisha Ali','General member'),treasurer=person('Hassan Treasurer','Treasurer'),owner=person('Owner Person','System owner'),lead=person('Lead Person','Project lead');
const view=(d:ReturnType<typeof seedData>,a:Actor)=>projectWorkspace({data:d,revision:1,access:{name:a.name,email:a.email,role:a.role,governance:0,projects:'[]'},user:{email:a.email,displayName:a.name},members:[]} as AccessSession);
const receipt=(d:ReturnType<typeof seedData>,a:Actor)=>{const id='rcpt-'+d.files.length;d.files.push({id,title:'receipt.jpg',status:'Retained',scope:'claim',projectId:'',owner:a.email,key:'k'});return id;};
const claim=(d:ReturnType<typeof seedData>,a:Actor,values:Record<string,unknown>={})=>applyCommand(d,{type:'claim_submit',title:'Taxi to the venue',date:'2026-09-09',amount:120,category:'Transport',fileId:receipt(d,a),...values},a);

test('any member can claim an expense, and it is not counted until approved',()=>{
 const d=seedData();const before=d.transactions.length;
 const {id}=claim(d,member);const c=d.claims.find(x=>x.id===id)!;
 assert.equal(c.status,'Submitted');assert.equal(c.claimantEmail,member.email);assert.equal(c.claimant,'Aisha Ali');
 assert.equal(d.transactions.length,before,'a claim is not an expense yet');
 assert.throws(()=>claim(d,member,{fileId:undefined}),/Attach the receipt, or say why/);
 assert.equal(claim(d,member,{fileId:undefined,noReceiptReason:'Taxi gave no receipt'}).id!==undefined,true);
 assert.throws(()=>claim(d,member,{amount:0}),/more than zero/);
 assert.throws(()=>claim(d,member,{date:'2999-01-01'}),/future/);
 // Someone else's receipt cannot be attached.
 const other=receipt(d,lead);assert.throws(()=>applyCommand(d,{type:'claim_submit',title:'x',date:'2026-09-09',amount:5,fileId:other},member),/receipt you uploaded/);
 assert.throws(()=>claim(d,{...member,role:'Disabled'}),/disabled/);
});

test('only finance reviews, never their own claim, and approval creates one owed expense',()=>{
 const d=seedData();const {id}=claim(d,member);const c=d.claims.find(x=>x.id===id)!;
 assert.throws(()=>applyCommand(d,{type:'claim_review',id,action:'approve'},lead),/Only the Treasurer/);
 assert.throws(()=>applyCommand(d,{type:'claim_review',id,action:'approve'},member),/Only the Treasurer/);
 const own=claim(d,treasurer).id!;assert.throws(()=>applyCommand(d,{type:'claim_review',id:own,action:'approve'},treasurer),/Someone else must review/);
 assert.throws(()=>applyCommand(d,{type:'claim_review',id,action:'approve',amount:200},treasurer),/no more than the amount claimed/);
 assert.throws(()=>applyCommand(d,{type:'claim_review',id,action:'approve',amount:100},treasurer),/Say why less/);
 const before=d.transactions.length;
 const result=applyCommand(d,{type:'claim_review',id,action:'approve',amount:100,note:'Standard taxi rate'},treasurer);
 assert.equal(d.transactions.length,before+1);const t=d.transactions.find(x=>x.id===result.id)!;
 assert.deepEqual([t.type,t.amount,t.paidBy,t.payerEmail,t.reimbursement,t.claimId,t.fileId],['Expense',100,'Aisha Ali',member.email,'To reimburse',id,c.fileId]);
 assert.equal(c.status,'Approved');assert.equal(c.approvedAmount,100);
 assert.throws(()=>applyCommand(d,{type:'claim_review',id,action:'reject',reason:'x'},treasurer),/already been decided/);
 // Repaying the expense tells the claimant through their claim.
 applyCommand(d,{type:'reimbursement',action:'paid',id:t.id,date:'2026-09-12',reference:'BML 99'},treasurer);
 assert.equal(d.audit[0].action,'Expense claim reimbursed');assert.equal(d.audit[0].recordId,id);
 const mine=view(d,member).data.claims.find(x=>x.id===id)!;assert.equal(mine.reimbursement,'Reimbursed');assert.equal(mine.reimbursementRef,'BML 99');
});

test('a claimant can withdraw or be told why a claim was not approved',()=>{
 const d=seedData();const a=claim(d,member).id!,b=claim(d,member).id!;
 assert.throws(()=>applyCommand(d,{type:'claim_withdraw',id:a},lead),/Only the person who made this claim/);
 applyCommand(d,{type:'claim_withdraw',id:a,reason:'Paid by the venue'},member);assert.equal(d.claims.find(x=>x.id===a)!.status,'Withdrawn');
 assert.throws(()=>applyCommand(d,{type:'claim_review',id:a,action:'approve'},treasurer),/already been decided/);
 assert.throws(()=>applyCommand(d,{type:'claim_review',id:b,action:'reject'},treasurer),/Reason is required/);
 applyCommand(d,{type:'claim_review',id:b,action:'reject',reason:'Personal travel'},owner);
 assert.equal(d.claims.find(x=>x.id===b)!.decisionNote,'Personal travel');
});

test('people see only their own claims and receipts; finance sees all',()=>{
 const d=seedData();const mine=claim(d,member).id!;const theirs=claim(d,lead).id!;
 assert.deepEqual(view(d,member).data.claims.map(c=>c.id),[mine]);
 assert.deepEqual(view(d,lead).data.claims.map(c=>c.id),[theirs]);
 assert.deepEqual(view(d,treasurer).data.claims.map(c=>c.id).sort(),[mine,theirs].sort());
 const f=d.files.find(x=>x.id===d.claims[0].fileId)!;
 assert.ok(view(d,member).data.files.some(x=>x.id===f.id),'the claimant can open their receipt');
 assert.ok(!view(d,lead).data.files.some(x=>x.id===f.id),'others cannot');
 const s=(a:Actor)=>({data:d,revision:1,access:{name:a.name,email:a.email,role:a.role,governance:0,projects:'[]'},user:{email:a.email,displayName:a.name},members:[]}) as AccessSession;
 assert.equal(fileAccess(s(treasurer),f),true);assert.equal(fileAccess(s(lead),f),false);
 assert.equal(fileAccess(s(member),{scope:'claim',projectId:''},true),true,'anyone may upload a claim receipt');
 assert.equal(fileAccess(s({...member,role:'Disabled'}),{scope:'claim',projectId:''},true),false);
});

test('Telegram alerts: reviewers see waiting claims, claimants hear the outcome',()=>{
 const d=seedData();d.mode='live';const id=claim(d,member).id!;d.claims[0].submittedAt=new Date().toISOString();
 assert.deepEqual(pendingAlerts(d,treasurer.email,new Date(),'Treasurer').map(a=>a.key),['claim:'+id]);
 assert.deepEqual(pendingAlerts(d,lead.email,new Date(),'Project lead'),[],'not a reviewer');
 assert.deepEqual(pendingAlerts(d,member.email,new Date(),'General member'),[],'nothing to say yet');
 applyCommand(d,{type:'claim_review',id,action:'approve'},treasurer);
 assert.deepEqual(pendingAlerts(d,member.email,new Date(),'General member').map(a=>a.heading),['Your expense claim was approved']);
});

test('a direct Telegram message names the sender and escapes their text',()=>{
 const m=directMessage('Azzam <VP>','Meet at 5 & bring <docs>','https://ops.example.test');
 assert.match(m.text,/Message from Azzam &lt;VP&gt;/);assert.match(m.text,/Meet at 5 &amp; bring &lt;docs&gt;/);assert.match(m.text,/not passed on/);
 assert.equal((m as {reply_markup?:{inline_keyboard:{url:string}[][]}}).reply_markup?.inline_keyboard[0][0].url,'https://ops.example.test');
});
