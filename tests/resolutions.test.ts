import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {seedData,type Entry} from '../lib/model.ts';
import {applyCommand,type Actor} from '../lib/domain.ts';
import {projectWorkspace,fileAccess,type AccessSession} from '../lib/access.ts';
import {markSent,recordSignature,markCompleted,declineResolution,signingTurn,currentSigners,unsupportedPdfCharacters,visibleResolutions,assertSendable,resendSigningRequest,prepareReplacement,applyReplacement} from '../lib/resolutions.ts';
import {parseSigningToken,signingLinkValid} from '../server/signing-links.ts';
import {renderResolution,completeResolution} from '../lib/resolution-pdf.ts';
import {emailJobAllowed,emailPayload} from '../server/mail-worker.mjs';

const directory=[
 {email:'owner@example.test',name:'Administrator',role:'System owner'},
 ...[0,1,2,3,4,5].map(i=>({email:'person'+i+'@example.test',name:'Person '+i,role:i===5?'General member':'ExCo member'})),
 {email:'gone@example.test',name:'Former',role:'Disabled'},
];
const owner:Actor={name:'Administrator',email:'owner@example.test',role:'System owner',governance:false,projects:[],mailConfigured:true,signerDirectory:directory};
const person=(i:number,role='ExCo member'):Actor=>({...owner,name:'Person '+i,email:'person'+i+'@example.test',role});
function fixture(){
 const d=seedData();d.mode='live';
 d.members=Array.from({length:6},(_,i)=>({id:'member'+i,title:'Person '+i,status:'Active',email:'person'+i+'@example.test'}));
 d.committee=d.members.slice(0,4).map((m,i)=>({id:'seat'+i,title:['President','Vice President','Treasurer','Secretary'][i],person:m.title,memberId:m.id,status:'Active',date:'2026-01-01',end:'2099-12-31'}));
 d.accessLinks=d.committee.map((s,i)=>({id:'link'+i,title:s.person,status:'Active',role:'ExCo member',committeeId:s.id,memberId:s.memberId,email:'person'+i+'@example.test'}));
 d.meetings.push({id:'exco1',title:'December ExCo meeting',type:'Executive committee',status:'Finalized',date:'2026-12-01',quorum:3,present:4,minutes:'Recorded',resolution:'Open a bank account.'});
 return d;
}
function session(d:ReturnType<typeof fixture>,a:Actor):AccessSession{return {data:d,revision:1,access:{name:a.name,email:a.email,role:a.role,governance:0,projects:'[]'},user:{email:a.email,displayName:a.name},members:directory};}
const draftCommand={type:'resolution_save',title:'Opening of an operating bank account',body:'Executive Committee',kind:'Meeting',meetingId:'exco1',date:'2026-12-02',recitals:'the Association requires a bank account;',clauses:'The Association shall open a current account.\nThe President and Treasurer shall sign jointly.',signers:[{email:'person0@example.test',office:'President'},{email:'person2@example.test',office:'Treasurer'},{email:'person5@example.test',office:'Member witness'}]};
function draft(d:ReturnType<typeof fixture>,extra:Record<string,unknown>={}){const {id}=applyCommand(d,{...draftCommand,...extra},owner);return d.resolutions.find(r=>r.id===id)!;}
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');

test('only governance or compliance managers can draft; outside signatories need a name and valid email',()=>{
 const d=fixture();
 assert.throws(()=>applyCommand(d,draftCommand,{...person(9,'Treasurer'),email:'treasurer@example.test'}),/Governance or compliance/);
 assert.throws(()=>applyCommand(d,draftCommand,{...person(1,'Project lead'),email:'lead@example.test'}),/Governance or compliance/);
 assert.throws(()=>applyCommand(d,{...draftCommand,signers:[{email:'stranger@example.test',office:'President'}]},owner),/full name/);
 assert.throws(()=>applyCommand(d,{...draftCommand,signers:[{email:'not-an-email',name:'Someone',office:'President'}]},owner),/valid email/);
 assert.throws(()=>applyCommand(d,{...draftCommand,signers:[{email:'gone@example.test',name:'Former',office:'President'}]},owner),/disabled workspace access/);
 const outside=draft(d,{signers:[{email:'person0@example.test',office:'President'},{email:'Stranger@Example.test',name:'Ahmed Shareef',office:'Witness'}]});
 assert.deepEqual(outside.signers.map((s:any)=>[s.email,s.kind,s.name]),[['person0@example.test','internal','Person 0'],['stranger@example.test','external','Ahmed Shareef']]);
 d.resolutions=[];
 assert.throws(()=>applyCommand(d,{...draftCommand,signers:[{email:'person0@example.test',office:'P'},{email:'PERSON0@example.test',office:'P'}]},owner),/only once/);
 assert.throws(()=>applyCommand(d,{...draftCommand,kind:'Meeting',meetingId:''},owner),/Choose the meeting/);
 // A current ExCo seat holder may draft even without a legacy governance flag.
 const r=draft(d);assert.equal(r.number,'BR/2026/001');assert.equal(r.status,'Draft');
 assert.deepEqual(r.clauses.length,2);
 assert.equal(draft(d).number,'BR/2026/002');
 assert.throws(()=>applyCommand(d,{...draftCommand,number:'BR/2026/001'},owner),/already in use/);
 const {id}=applyCommand(d,{...draftCommand,signers:[{email:'person1@example.test',office:'Vice President'}]},person(3));assert.ok(id);
});

test('text the PDF fonts cannot render is rejected at drafting, not when signing',()=>{
 assert.deepEqual(unsupportedPdfCharacters('Résumé “quoted” – €5 · ok'),[]);
 assert.equal(unsupportedPdfCharacters('އެޓޯލް').length>0,true);
 const d=fixture();
 assert.throws(()=>applyCommand(d,{...draftCommand,clauses:'ބޭންކް އެކައުންޓެއް ހުޅުވުން'},owner),/characters the signed PDF cannot display/);
});

test('signers see only sent resolutions addressed to them; drafts, letterheads and other signers’ devices stay private',()=>{
 const d=fixture();const r=draft(d);d.letterheads.push({id:'lh',title:'Letterhead',status:'Active',fileId:'x'});
 const member=person(5,'General member'),outsider={...person(9,'Project participant'),email:'outsider@example.test'};
 assert.equal(projectWorkspace(session(d,member)).data.resolutions.length,0,'drafts are not shown to signers');
 markSent(d,r,owner,{fileId:'sent-file',sha256:'a'.repeat(64),boxes:[],mail:false});
 d.files.push({id:'sent-file',title:'BR.pdf',status:'Retained',scope:'resolution:'+r.id,key:'w/sent-file'},{id:'sig',title:'sig.png',status:'Retained',scope:'signature',key:'w/sig'});
 recordSignature(d,r,person(0),{method:'typed',typedName:'Person 0',sha256:'b'.repeat(64),ip:'203.0.113.9',userAgent:'Secret device',mail:false});
 const memberView=projectWorkspace(session(d,member));
 assert.equal(memberView.data.resolutions.length,1);assert.equal(memberView.permissions.memberOnly,true);
 assert.doesNotMatch(JSON.stringify(memberView),/203\.0\.113\.9|Secret device|"boxes"|Letterhead"/);
 assert.deepEqual(memberView.data.letterheads,[]);assert.deepEqual(memberView.signerDirectory,[]);
 assert.deepEqual(memberView.data.files.map(f=>f.id),['sent-file']);
 assert.equal(fileAccess(session(d,member),d.files.find(f=>f.id==='sent-file')),true);
 const outsiderView=projectWorkspace(session(d,outsider));
 assert.equal(outsiderView.data.resolutions.length,0);assert.equal(fileAccess(session(d,outsider),d.files.find(f=>f.id==='sent-file')),false);
 for(const a of [owner,person(0),member,outsider])assert.equal(fileAccess(session(d,a),d.files.find(f=>f.id==='sig')),false,'signature images are never downloadable');
 assert.equal(fileAccess(session(d,owner),d.files.find(f=>f.id==='sent-file'),true),false,'resolution files cannot be overwritten by upload scope');
 const managerView=projectWorkspace(session(d,owner));
 assert.equal(managerView.permissions.resolutions,true);assert.equal(managerView.data.letterheads.length,1);assert.ok(managerView.signerDirectory.every(p=>p.role!=='Disabled'));
 assert.equal(visibleResolutions(d,{...member,role:'Disabled'}).length,0);
});

test('sequential signing, decline and void control whose turn it is and which emails may send',()=>{
 const d=fixture();const r=draft(d,{sequential:true});
 markSent(d,r,owner,{fileId:'f',sha256:'a'.repeat(64),boxes:[],mail:true});
 assert.deepEqual(currentSigners(r).map((s:any)=>s.email),['person0@example.test']);
 assert.equal(d.mailOutbox.length,1);const job=d.mailOutbox[0];
 assert.equal(emailJobAllowed(d,job),true);
 const payload=emailPayload(d,job,{origin:'https://ops.example.test',from:'a@example.test',replyTo:'b@example.test'});
 assert.match(payload.text,/open\?kind=resolutions&id=/);assert.doesNotMatch(payload.text,/current account/,'resolution text is not emailed');
 assert.equal(signingTurn(r,'person2@example.test'),undefined,'second signer waits in sequential mode');
 assert.throws(()=>recordSignature(d,r,person(2),{method:'typed',typedName:'x',sha256:'',ip:'',userAgent:'',mail:true}),/not awaiting your signature/);
 recordSignature(d,r,person(0),{method:'typed',typedName:'Person 0',sha256:'',ip:'',userAgent:'',mail:true});
 assert.equal(emailJobAllowed(d,job),false,'a stale request for a signer who already signed is not sent');
 assert.deepEqual(d.mailOutbox.filter(j=>j.status==='Queued').map(j=>j.to),['person0@example.test','person2@example.test']);
 declineResolution(d,r,person(2),'Clause 2 names the wrong bank');
 assert.equal(r.status,'Declined');assert.equal(d.mailOutbox.filter(j=>j.status==='Queued').length,0,'all pending signature emails are cancelled');
 assert.equal(emailJobAllowed(d,d.mailOutbox.find(j=>j.to==='person2@example.test')),false);
 assert.throws(()=>applyCommand(d,{type:'resolution_void',id:r.id,reason:'x'},owner),/retained unchanged/);
 const second=draft(d);markSent(d,second,owner,{fileId:'g',sha256:'a'.repeat(64),boxes:[],mail:true});
 applyCommand(d,{type:'resolution_void',id:second.id,reason:'Superseded by a corrected resolution'},owner);
 assert.equal(second.status,'Voided');assert.ok(d.mailOutbox.filter(j=>j.recordId===second.id).every(j=>j.status==='Cancelled'));
 assert.throws(()=>applyCommand(d,{...draftCommand,id:second.id},owner),/Only a draft/);
});

test('the sent PDF is signed as-is and a certificate is appended',async()=>{
 const d=fixture();const r=draft(d);
 const {bytes,boxes}=await renderResolution({organization:d.organization,resolution:r,meetingTitle:'December ExCo meeting',meetingDate:'2026-12-01',draft:false});
 assert.equal(boxes.length,3);assert.ok(boxes.every(b=>b.page===0&&b.width>0));
 markSent(d,r,owner,{fileId:'f',sha256:sha(bytes),boxes,mail:false});
 for(const i of [0,2,5])recordSignature(d,r,person(i,i===5?'General member':'ExCo member'),{method:'typed',typedName:'Person '+i,sha256:'c'.repeat(64),ip:'198.51.100.1',userAgent:'Test agent',mail:false});
 assert.equal(r.signers.every((s:any)=>s.status==='Signed'),true);
 const final=await completeResolution({sent:bytes,resolution:r,stamps:r.signers.map((s:any)=>({signerId:s.id,typedName:s.typedName,signedAt:s.signedAt})),events:r.history,organization:d.organization});
 const sent=await PDFDocument.load(bytes),signed=await PDFDocument.load(final);
 assert.ok(signed.getPageCount()>sent.getPageCount(),'certificate page appended');
 markCompleted(d,r,{fileId:'final',sha256:sha(final)});
 assert.equal(r.status,'Completed');assert.equal(r.history.at(-1).action,'All signatures complete');
});

test('a draft preview renders a long resolution across pages without splitting signature blocks',async()=>{
 const d=fixture();const r=draft(d,{clauses:Array.from({length:30},(_,i)=>'Clause '+(i+1)+' '+'with enough words to wrap across the full width of the page several times. '.repeat(2)).join('\n')});
 const {bytes,boxes}=await renderResolution({organization:d.organization,resolution:r as Entry,draft:true});
 const doc=await PDFDocument.load(bytes);
 assert.ok(doc.getPageCount()>=3);
 assert.ok(boxes.every(b=>b.page<doc.getPageCount()&&b.y>60),'signature boxes stay inside the page body');
});

test('committees group internal and outside people; only resolution managers manage or see them',()=>{
 const d=fixture();
 const command={type:'committee_group_save',title:'Executive Committee',description:'Elected officers',members:[{email:'person0@example.test',name:'Person 0',office:'President'},{email:'ahmed@example.org',name:'Ahmed Shareef',office:'President (outgoing)'}]};
 assert.throws(()=>applyCommand(d,command,{...person(9,'Treasurer'),email:'treasurer@example.test'}),/Governance or compliance/);
 assert.throws(()=>applyCommand(d,{...command,members:[command.members[0],{...command.members[0],email:'PERSON0@example.test'}]},owner),/listed twice/);
 const {id}=applyCommand(d,command,owner);
 const group=d.committees.find(c=>c.id===id)!;
 assert.deepEqual(group.members.map((m:any)=>m.kind),['internal','external']);
 assert.throws(()=>applyCommand(d,{...command},owner),/already exists/);
 const r=draft(d,{committeeId:id,body:'Board of Directors'});assert.equal(r.body,'Executive Committee');assert.equal(r.committeeId,id);
 assert.equal(projectWorkspace(session(d,owner)).data.committees.length,1);
 assert.equal(projectWorkspace(session(d,person(5,'General member'))).data.committees.length,0);
 applyCommand(d,{type:'committee_group_archive',id},owner);
 assert.throws(()=>draft(d,{committeeId:id}),/active committee/);
});

test('outside signatories get a personal email link that can be replaced and never leaks to the browser',()=>{
 const d=fixture();
 const r=draft(d,{signers:[{email:'person0@example.test',office:'President'},{email:'ahmed@example.org',name:'Ahmed Shareef',office:'Secretary'}]});
 assert.throws(()=>assertSendable(d,r,owner,directory),/email delivery is not turned on/);
 assertSendable(d,r,owner,directory,{emailLinks:true});
 markSent(d,r,owner,{fileId:'f',sha256:'a'.repeat(64),boxes:[],mail:true});
 const outside=r.signers[1];assert.equal(outside.kind,'external');assert.ok(outside.linkNonce);
 const job=d.mailOutbox.find(j=>j.to==='ahmed@example.org')!;assert.equal(emailJobAllowed(d,job),true);
 const payload=emailPayload(d,job,{origin:'https://ops.example.test',from:'a@example.test',replyTo:'b@example.test'});
 const link=/https:\/\/ops\.example\.test\/sign\/(\S+)/.exec(payload.text)?.[1];assert.ok(link,'the email carries a personal signing link');
 assert.doesNotMatch(payload.text,/current account/,'resolution text is not emailed');
 const parsed=parseSigningToken(link)!;assert.equal(parsed.signerId,outside.id);
 assert.equal(signingLinkValid(r.id,outside,parsed.code),true);
 assert.equal(signingLinkValid(r.id,r.signers[0],parsed.code),false,'a link belongs to one signer');
 assert.equal(signingLinkValid(r.id,outside,parsed.code.slice(0,-1)+(parsed.code.endsWith('A')?'B':'A')),false);
 assert.equal(signingLinkValid(r.id,outside,parsed.code,Date.now()+31*86400000),false,'links expire');
 // Nothing that could rebuild the link reaches any browser, managers included.
 job.payload=payload;
 assert.doesNotMatch(JSON.stringify(projectWorkspace(session(d,owner))),new RegExp(outside.linkNonce+'|/sign/'));
 resendSigningRequest(d,r,owner,outside.id,true);
 assert.equal(signingLinkValid(r.id,outside,parsed.code),false,'resending replaces the old link');
 assert.equal(emailJobAllowed(d,job),false);assert.equal(job.status,'Cancelled');
 const fresh=d.mailOutbox.filter(j=>j.to==='ahmed@example.org'&&j.status==='Queued');assert.equal(fresh.length,1);assert.equal(emailJobAllowed(d,fresh[0]),true);
 assert.throws(()=>resendSigningRequest(d,r,person(5,'General member'),outside.id,true),/Governance or compliance/);
 // The outside signer signs through their link as an "External signatory".
 recordSignature(d,r,{email:'ahmed@example.org',name:'Ahmed Shareef',role:'External signatory'},{method:'typed',typedName:'Ahmed Shareef',sha256:'',ip:'',userAgent:'',mail:false,channel:'email link'});
 assert.equal(outside.status,'Signed');assert.equal(outside.channel,'email link');
});

test('the PDF follows the committee template: details table, closing, approval heading, three signatures per row and a stamp space',async()=>{
 const d=fixture();
 const r=draft(d,{particulars:'Full name: Azzam Rafeeq\nDesignation: Vice President',closing:'This authority remains in force until withdrawn.',stampBox:true,
  signers:[0,1,2,3].map(i=>({email:'person'+i+'@example.test',office:['President','Vice President','Treasurer','Secretary'][i]}))});
 assert.deepEqual(r.particulars,[{label:'Full name',value:'Azzam Rafeeq'},{label:'Designation',value:'Vice President'}]);
 assert.throws(()=>draft(d,{particulars:'no colon here'}),/Label: value/);
 const {bytes,boxes}=await renderResolution({organization:d.organization,resolution:r,draft:false});
 assert.equal(boxes.length,4);
 assert.equal(new Set(boxes.slice(0,3).map(b=>b.y)).size,1,'three signatures share the first row');
 assert.ok(boxes[3].y<boxes[0].y||boxes[3].page>boxes[0].page,'the fourth starts a new row');
 assert.ok(boxes.every(b=>b.width>100&&b.width<170));
 assert.ok((await PDFDocument.load(bytes)).getPageCount()>=1);
});

test('a saved signature is visible only to its owner',()=>{
 const d=fixture();
 d.savedSignatures=[{id:'s1',title:'Saved signature',status:'Active',email:'person0@example.test',method:'typed',typedName:'Person 0'},{id:'s2',title:'Saved signature',status:'Active',email:'person1@example.test',method:'drawn',fileId:'img'}];
 assert.deepEqual(projectWorkspace(session(d,person(0))).data.savedSignatures.map(x=>x.id),['s1']);
 assert.deepEqual(projectWorkspace(session(d,owner)).data.savedSignatures,[]);
 assert.deepEqual(projectWorkspace(session(d,person(1,'Disabled'))).data.savedSignatures,[]);
});

test('a signatory who has not signed can be replaced; signatures already given are kept and the PDF is reissued',async()=>{
 const d=fixture();const r=draft(d);
 const first=await renderResolution({organization:d.organization,resolution:r,draft:false});
 markSent(d,r,owner,{fileId:'f1',sha256:sha(first.bytes),boxes:first.boxes,mail:true});
 recordSignature(d,r,person(0),{method:'typed',typedName:'Person 0',sha256:'c'.repeat(64),ip:'198.51.100.1',userAgent:'Test agent',mail:true});
 const [signed,pending]=[r.signers[0],r.signers[1]];
 const input={signerId:pending.id,email:'person1@example.test',office:'Treasurer',reason:'Person 2 is travelling'};
 assert.throws(()=>prepareReplacement(d,r,person(5,'General member'),directory,input),/Governance or compliance/);
 assert.throws(()=>prepareReplacement(d,r,owner,directory,{...input,signerId:signed.id}),/not signed yet/);
 assert.throws(()=>prepareReplacement(d,r,owner,directory,{...input,email:'person5@example.test'}),/already a signatory/);
 assert.throws(()=>prepareReplacement(d,r,owner,directory,{...input,reason:''}),/Reason for the change/);
 assert.throws(()=>prepareReplacement(d,r,owner,directory,{...input,email:'outside@example.test',name:'Outside Person'}),/email delivery is not turned on/);
 const change=prepareReplacement(d,r,owner,directory,input);
 assert.equal(r.signers[1],pending,'nothing changes before the new PDF exists');
 const second=await renderResolution({organization:d.organization,resolution:{...r,signers:r.signers.map((x:any)=>x===pending?change.signer:x)},draft:false});
 applyReplacement(d,r,owner,change,{fileId:'f2',sha256:sha(second.bytes),boxes:second.boxes},true);
 assert.deepEqual(r.signers.map((x:any)=>[x.email,x.order,x.status]),[['person0@example.test',1,'Signed'],['person1@example.test',2,'Pending'],['person5@example.test',3,'Pending']]);
 assert.equal(signingTurn(r,'person2@example.test'),undefined,'the replaced person can no longer sign');
 assert.ok(signingTurn(r,'person1@example.test'));
 assert.equal(r.documentFileId,'f2');assert.equal(r.previousDocuments[0].sha256,sha(first.bytes));assert.equal(signed.documentSha256,sha(first.bytes));
 assert.equal(r.replacedSigners[0].email,'person2@example.test');assert.equal(r.history.at(-1).action,'Signatory replaced');assert.match(r.history.at(-1).detail,/Person 2 is travelling/);
 const jobs=d.mailOutbox.filter(j=>j.recordId===r.id);
 assert.equal(jobs.find(j=>j.to==='person2@example.test')?.status,'Cancelled');assert.equal(jobs.filter(j=>j.to==='person1@example.test'&&j.status==='Queued').length,1);
 assert.throws(()=>applyReplacement(d,r,owner,change,{fileId:'f3',sha256:'b'.repeat(64),boxes:second.boxes},false),/can no longer be replaced/);
 for(const i of [1,5])recordSignature(d,r,person(i,i===5?'General member':'ExCo member'),{method:'typed',typedName:'Person '+i,sha256:'c'.repeat(64),ip:'198.51.100.1',userAgent:'Test agent',mail:false});
 const final=await completeResolution({sent:second.bytes,resolution:r,stamps:r.signers.map((x:any)=>({signerId:x.id,typedName:x.typedName,signedAt:x.signedAt})),events:r.history,organization:d.organization});
 assert.ok((await PDFDocument.load(final)).getPageCount()>(await PDFDocument.load(second.bytes)).getPageCount());
});

test('a fully signed resolution is superseded, never voided, and its signed copy is kept',()=>{
 const d=fixture();const old=draft(d);
 Object.assign(old,{status:'Completed',completedAt:'2026-12-03T05:00:00.000Z',finalFileId:'final1',finalSha256:'b'.repeat(64)});
 const next=draft(d,{title:'Opening of an operating bank account (corrected)'});
 assert.throws(()=>applyCommand(d,{type:'resolution_void',id:old.id,reason:'x'},owner),/Mark it as superseded/);
 assert.throws(()=>applyCommand(d,{type:'resolution_supersede',id:next.id,reason:'x'},owner),/Only a fully signed/);
 assert.throws(()=>applyCommand(d,{type:'resolution_supersede',id:old.id,reason:'x',replacementId:old.id},owner),/replacement must be/);
 assert.throws(()=>applyCommand(d,{type:'resolution_supersede',id:old.id,reason:'Corrected wording'},person(5,'General member')));
 const {message}=applyCommand(d,{type:'resolution_supersede',id:old.id,reason:'Corrected wording',replacementId:next.id},owner);
 assert.match(message,/superseded by/);
 assert.equal(old.status,'Superseded');assert.equal(old.replacementId,next.id);assert.equal(next.supersedes,old.id);
 assert.equal(old.finalFileId,'final1');assert.equal(old.finalSha256,'b'.repeat(64),'the signed copy and fingerprint are untouched');
 assert.equal(old.history.at(-1).action,'Resolution superseded');
 assert.throws(()=>applyCommand(d,{type:'resolution_supersede',id:old.id,reason:'again'},owner),/Only a fully signed/);
});
