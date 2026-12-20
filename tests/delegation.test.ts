import test from 'node:test';
import assert from 'node:assert/strict';
import {seedData} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import {signableTurns,recordSignature,visibleResolutions,awaitingSignature,todayMaldives} from '../lib/resolutions.ts';
import {pendingAlerts} from '../lib/notifications.ts';

const directory=[{email:'president@example.test',name:'Ahmed Shareef',role:'ExCo member'},{email:'vp@example.test',name:'Azzam Rafeeq',role:'ExCo member'},{email:'gone@example.test',name:'Former',role:'Disabled'}];
const person=(email:string,name:string):Actor=>({name,email,role:'ExCo member',governance:false,projects:[],signerDirectory:directory});
const president=person('president@example.test','Ahmed Shareef'),vp=person('vp@example.test','Azzam Rafeeq');
const day=(offset:number)=>{const d=new Date(todayMaldives()+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);};
function fixture(){
 const d=seedData();d.mode='live';
 d.resolutions=[{id:'r1',title:'Appointment of contact point',number:'BR/2026/003',status:'Out for signature',sequential:false,version:1,documentSha256:'abc',history:[],
  signers:[{id:'s1',order:1,name:'Ahmed Shareef',office:'President',email:'president@example.test',status:'Pending'},{id:'s2',order:2,name:'Azzam Rafeeq',office:'Vice President',email:'vp@example.test',status:'Pending'}]}];
 return d;
}
const sign=(d:ReturnType<typeof fixture>,a:Actor,signerId?:string)=>recordSignature(d,d.resolutions[0],a,{signerId,method:'typed',typedName:a.name,sha256:'x',ip:'1.1.1.1',userAgent:'test',mail:false});

test('a person can let someone sign for them, with or without an end date',()=>{
 const d=fixture();
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_create',delegateEmail:'president@example.test'},president),/someone other than yourself/);
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_create',delegateEmail:'gone@example.test'},president),/workspace user/);
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test',from:day(-1)},president),/today or later/);
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test',from:day(2),until:day(1)},president),/on or after/);
 applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test',reason:'Travelling'},president);
 const x=d.signingDelegations[0];assert.deepEqual([x.principalEmail,x.delegateEmail,x.until,x.status],['president@example.test','vp@example.test','','Active']);
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test',from:day(3),until:day(5)},president),/already have a delegation/);
 // A general member who signs resolutions can delegate too.
 assert.equal(applyCommand(d,{type:'signing_delegation_create',delegateEmail:'president@example.test'},{...vp,role:'General member'}).id!==undefined,true);
});

test('the delegate signs for the principal, and the record names both',()=>{
 const d=fixture();applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test'},president);
 const turns=signableTurns(d,d.resolutions[0],vp.email);
 assert.deepEqual(turns.map(t=>[t.signer.id,!!t.delegation]),[['s2',false],['s1',true]]);
 assert.equal(awaitingSignature(d,vp.email).length,1);
 assert.throws(()=>sign(d,vp),/Choose whose signature/,'two turns need a choice');
 sign(d,vp,'s1');const s1=d.resolutions[0].signers[0];
 assert.equal(s1.status,'Signed');assert.deepEqual(s1.signedBy,{name:'Azzam Rafeeq',email:'vp@example.test'});assert.equal(s1.delegation.until,'');
 assert.match(d.audit[0].detail,/signed on their behalf by Azzam Rafeeq/);
 assert.equal(d.resolutions[0].signers[1].status,'Pending','their own signature is still separate');
 sign(d,vp);assert.equal(d.resolutions[0].signers[1].status,'Signed');
});

test('a delegation only works inside its dates and stops when ended',()=>{
 const d=fixture();
 applyCommand(d,{type:'signing_delegation_create',delegateEmail:'vp@example.test',from:day(1),until:day(10)},president);
 assert.equal(signableTurns(d,d.resolutions[0],vp.email).some(t=>t.delegation),false,'not started yet');
 const x=d.signingDelegations[0];x.from=todayMaldives();
 assert.equal(signableTurns(d,d.resolutions[0],vp.email).some(t=>t.delegation),true);
 // The delegate sees the principal's resolution and gets a Telegram alert for it.
 const seen=visibleResolutions(d,{...vp,role:'General member'});assert.equal(seen.length,1);
 assert.ok(pendingAlerts(d,vp.email).some(a=>a.heading==='Signature requested for Ahmed Shareef'));
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_end',id:x.id},{...person('other@example.test','Other')}),/Only the person who delegated/);
 applyCommand(d,{type:'signing_delegation_end',id:x.id,reason:'Back early'},vp);
 assert.equal(x.status,'Ended');assert.equal(signableTurns(d,d.resolutions[0],vp.email).some(t=>t.delegation),false);
 assert.throws(()=>applyCommand(d,{type:'signing_delegation_end',id:x.id},president),/already ended/);
});
