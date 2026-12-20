import {uid,now,normalizeWorkspace,type WorkspaceData,type Entry} from './model.ts';
import {governancePermissions,emailAddress,todayMaldives} from './governance.ts';

// Board resolutions are drafted on a letterhead, locked into a hashed PDF when
// sent, and signed either in-app by workspace accounts or, for people without
// a login, through a personal link emailed to them. Signatures are stamped
// onto the exact sent PDF; a completion certificate is appended.
// This module holds validation, transitions and visibility only (no I/O).

export type ResolutionActor={email:string;name:string;role:string};
export type SignerDirectoryEntry={email:string;name:string;role:string};
export type SignatureBox={signerId:string;page:number;x:number;y:number;width:number;height:number;dateX:number;dateY:number};
export type LetterheadSnapshot={id:string;title:string;fileId:string;layout:'Full page'|'Header image';margins:{top:number;bottom:number;left:number;right:number}};

export const governingBodies=['Executive Committee','Board of Directors','General Meeting'];
export const passageKinds=['Meeting','Written resolution'];
export const letterheadLayouts=['Full page','Header image'] as const;
export const defaultMargins={top:45,bottom:28,left:22,right:22};
export const MAX_SIGNERS=12;
export const MAX_COMMITTEE_MEMBERS=30;
export const SIGNING_LINK_DAYS=30;
export type SignerKind='internal'|'external';
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function check(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message)}
const required=(value:unknown,label:string,max=12000)=>{check(typeof value==='string'&&!!value.trim()&&value.length<=max,label+' is required and must be within '+max+' characters.');return value.trim()};
const optional=(value:unknown,label:string,max=12000)=>{if(value===undefined||value===null||value==='')return '';check(typeof value==='string'&&value.length<=max,label+' must be within '+max+' characters.');return value.trim()};
const validDate=(v:unknown,label:string)=>{const s=required(v,label,10);check(/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'Enter a valid '+label+'.');return s};
const find=(rows:Entry[],id:unknown,label='Record')=>{const row=rows.find(x=>x.id===id);check(row,label+' not found.');return row!};

// The PDF uses the standard Helvetica/Times fonts, which encode WinAnsi only.
const winAnsiExtra='€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function unsupportedPdfCharacters(text:string){
 const bad=new Set<string>();
 for(const ch of text){
  const c=ch.codePointAt(0)!;
  if(ch==='\n'||ch==='\r'||ch==='\t'||(c>=0x20&&c<=0x7e)||(c>=0xa0&&c<=0xff)||winAnsiExtra.includes(ch))continue;
  bad.add(ch);
 }
 return [...bad];
}
export function pdfSafe(text:string,label:string){
 const bad=unsupportedPdfCharacters(text);
 check(!bad.length,label+' contains characters the signed PDF cannot display yet ('+bad.slice(0,5).join(' ')+'). Use English/Latin text; put Dhivehi wording on the letterhead or an attachment.');
 return text.replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
}
const lines=(value:unknown,label:string,min:number)=>{
 const list=(Array.isArray(value)?value:typeof value==='string'?value.split('\n'):[]).map(x=>typeof x==='string'?x.trim():'').filter(Boolean);
 check(list.length>=min,min?label+': add at least '+min+' item.':'');
 check(list.length<=40&&list.every(x=>x.length<=4000),label+': use at most 40 items of up to 4000 characters each.');
 return list.map(x=>pdfSafe(x,label));
};

export function isResolutionManager(d:WorkspaceData,a:ResolutionActor){
 if(['General member','Disabled','Authorized staff','External signatory'].includes(a.role))return false;
 return a.role==='System owner'||a.role==='Compliance secretary'||governancePermissions(d,a).governance;
}
export function resolutionSigner(r:Entry,email:string){return (r.signers||[]).find((s:any)=>s.email===emailAddress(email));}

/** The signer may act now: the request is out, they are pending, and (sequential) everyone before them signed. */
export function signingTurn(r:Entry,email:string){
 const signer=resolutionSigner(r,email);
 if(!signer||r.status!=='Out for signature'||signer.status!=='Pending')return undefined;
 if(r.sequential&&r.signers.some((s:any)=>s.order<signer.order&&s.status!=='Signed'))return undefined;
 return signer;
}
// ---------- signing on someone's behalf ----------
const DAY=/^\d{4}-\d{2}-\d{2}$/;
/** Delegations, active today, under which this person may sign for someone else. */
export function delegationsFor(d:WorkspaceData,email:string,day=todayMaldives()){
 const me=emailAddress(email);
 return (d.signingDelegations||[]).filter(x=>x.status==='Active'&&x.delegateEmail===me&&x.from<=day&&(!x.until||x.until>=day));
}
export function delegationState(x:Entry,day=todayMaldives()){
 if(x.status!=='Active')return x.status;
 if(x.until&&x.until<day)return 'Expired';
 return x.from>day?'Scheduled':'Active';
}
/** Every signature this person may give now: their own turn, and each turn of someone who delegated to them. */
export function signableTurns(d:WorkspaceData,r:Entry,email:string,day=todayMaldives()):{signer:any;delegation?:Entry}[]{
 const out:{signer:any;delegation?:Entry}[]=[];const own=signingTurn(r,email);if(own)out.push({signer:own});
 for(const x of delegationsFor(d,email,day)){const s=signingTurn(r,x.principalEmail);if(s&&!out.some(o=>o.signer.id===s.id))out.push({signer:s,delegation:x});}
 return out;
}
/** People whose resolutions this person may see because they sign for them. */
const principalsOf=(d:WorkspaceData,email:string)=>delegationsFor(d,email).map(x=>x.principalEmail);

/**
 * A person names someone to sign resolutions for them, from a date and until a
 * date or with no end. Only the person themselves sets it up; they, the
 * delegate or the system owner can end it. The delegate signs with their own
 * signature, and the signed record names both people.
 */
export function applyDelegationCommand(d:WorkspaceData,c:any,a:ResolutionActor,directory:SignerDirectoryEntry[]):{message:string;id?:string}|null{
 if(!['signing_delegation_create','signing_delegation_end'].includes(c?.type))return null;
 check(!['Disabled','External signatory'].includes(a.role),'This account cannot delegate signing.');
 d.signingDelegations??=[];const me=emailAddress(a.email),today=todayMaldives();
 const log=(x:Entry,action:string,detail:string)=>{const e={id:uid(),at:now(),actor:actorLabel(a),action,detail,recordId:x.id};d.audit.unshift(e);(x.history??=[]).push(e);};
 if(c.type==='signing_delegation_create'){
  const delegateEmail=emailAddress(c.delegateEmail);check(delegateEmail,'Choose who will sign for you.');check(delegateEmail!==me,'Choose someone other than yourself.');
  const delegate=directory.find(p=>emailAddress(p.email)===delegateEmail&&p.role!=='Disabled');check(delegate,'They must be a workspace user who can sign in.');
  const from=String(c.from||today);check(DAY.test(from)&&from>=today,'The start date must be today or later.');
  const until=String(c.until||'');check(!until||(DAY.test(until)&&until>=from),'The end date must be on or after the start date.');
  check(!d.signingDelegations.some(x=>x.principalEmail===me&&x.delegateEmail===delegateEmail&&x.status==='Active'&&(!x.until||x.until>=from)&&(!until||x.from<=until)),'You already have a delegation to them for these dates.');
  const x:Entry={id:uid(),title:'Signing delegation',status:'Active',principalEmail:me,principalName:a.name.replace(/ \(via [^)]*\)$/,''),delegateEmail,delegateName:delegate!.name||delegateEmail,from,until,reason:String(c.reason||'').trim().slice(0,1000),createdAt:now()};
  d.signingDelegations.push(x);log(x,'Signing delegated',x.delegateName+' may sign for '+x.principalName+' from '+from+(until?' to '+until:' with no end date'));
  return {message:x.delegateName+' can sign for you from '+from+(until?' until '+until:', with no end date')+'.',id:x.id};
 }
 const x=(d.signingDelegations||[]).find(y=>y.id===c.id);check(x,'Delegation not found.');
 check(x!.principalEmail===me||x!.delegateEmail===me||a.role==='System owner','Only the person who delegated, their delegate or the system owner can end this.');
 check(x!.status==='Active','This delegation has already ended.');
 Object.assign(x!,{status:'Ended',endedAt:now(),endedBy:me,endReason:String(c.reason||'').trim().slice(0,1000)});
 log(x!,'Signing delegation ended',x!.delegateName+' no longer signs for '+x!.principalName);
 return {message:'Delegation ended. '+x!.delegateName+' can no longer sign for '+x!.principalName+'.'};
}

/** Signers who should currently be notified (all pending in parallel mode, the next one in sequence). */
export function currentSigners(r:Entry){
 if(r.status!=='Out for signature')return [];
 const pending=r.signers.filter((s:any)=>s.status==='Pending');
 return r.sequential?pending.slice(0,1):pending;
}

// Keeps "(via ChatGPT)" from connector actions in the record's own history and certificate.
const actorLabel=(a:ResolutionActor)=>emailAddress(a.email)+(/ \(via [^)]+\)$/.exec(a.name||'')?.[0]||'');
function record(d:WorkspaceData,a:ResolutionActor,r:Entry,action:string,detail=r.title){
 const entry={id:uid(),at:now(),actor:actorLabel(a),action,detail,recordId:r.id};
 d.audit.unshift({...entry,actor:a.name||entry.actor});
 r.history=[...(r.history||[]),entry];
}
function nextNumber(d:WorkspaceData,date:string){
 const year=date.slice(0,4);
 const used=new Set(d.resolutions.map(r=>r.number));
 for(let n=d.resolutions.filter(r=>String(r.date).startsWith(year)).length+1;;n++){
  const candidate='BR/'+year+'/'+String(n).padStart(3,'0');
  if(!used.has(candidate))return candidate;
 }
}
function letterheadFile(d:WorkspaceData,fileId:unknown){
 const file=find(d.files,required(fileId,'Letterhead file'),'Letterhead file');
 check(['governance','exco','organization'].includes(file.scope)&&!file.projectId,'Upload the letterhead as an organization document.');
 check(/\.(pdf|png|jpe?g)$/i.test(file.title)||/^(application\/pdf|image\/(png|jpeg))$/.test(file.mime||''),'Use a PDF, PNG or JPEG letterhead.');
 return file;
}
const margin=(v:unknown,fallback:number,label:string)=>{
 if(v===undefined||v===null||v==='')return fallback;
 const n=Number(v);check(Number.isFinite(n)&&n>=5&&n<=120,label+' margin must be between 5 and 120 mm.');return Math.round(n*10)/10;
};

/**
 * A person addressed by email. Someone with an active workspace login signs in
 * the app ("internal"); anyone else signs through an emailed link ("external").
 * A login that has been disabled cannot be re-added as an outsider.
 */
function addressee(input:any,directory:SignerDirectoryEntry[],label:string){
 const email=emailAddress(input?.email);
 check(email.length<=250&&EMAIL.test(email),label+': enter a valid email address'+(input?.name?' for '+String(input.name).slice(0,80):'')+'.');
 const login=directory.find(p=>p.email===email);
 check(!login||login.role!=='Disabled',email+' has disabled workspace access. Re-enable the account or choose someone else.');
 const typed=typeof input?.name==='string'?input.name.trim():'';
 const name=pdfSafe(typed||(login&&login.name!==email?login.name:''),label+' name');
 check(name.length>=2&&name.length<=200&&!/\n/.test(name),label+': enter the full name of '+email+'.');
 return {email,name,kind:(login?'internal':'external') as SignerKind};
}
const particularRows=(value:unknown)=>lines(value,'Details table',0).map(line=>{
 const at=line.indexOf(':');
 check(at>0&&at<=60&&line.slice(at+1).trim(),'Details table: write each line as "Label: value", for example "Full name: Azzam Rafeeq".');
 return {label:line.slice(0,at).trim(),value:line.slice(at+1).trim()};
});

export function applyResolutionCommand(d:WorkspaceData,c:any,a:ResolutionActor,directory:SignerDirectoryEntry[]=[]):{message:string;id?:string}|null{
 normalizeWorkspace(d);const type=c?.type;
 if(!['letterhead_save','letterhead_archive','resolution_save','resolution_void','resolution_supersede','committee_group_save','committee_group_archive'].includes(type))return null;
 check(isResolutionManager(d,a),'Governance or compliance secretary access is required for board resolutions.');

 if(type==='letterhead_save'){
  const old=c.id?find(d.letterheads,c.id,'Letterhead'):undefined;
  const file=letterheadFile(d,c.fileId);
  const layout=letterheadLayouts.includes(c.layout)?c.layout:'Full page';
  check(!/\.pdf$/i.test(file.title)&&file.mime!=='application/pdf'||layout==='Full page','A PDF letterhead is used as a full-page background.');
  const r:Entry={id:old?.id||uid(),title:required(c.title,'Letterhead name',120),status:'Active',fileId:file.id,layout,
   margins:{top:margin(c.top,defaultMargins.top,'Top'),bottom:margin(c.bottom,defaultMargins.bottom,'Bottom'),left:margin(c.left,defaultMargins.left,'Left'),right:margin(c.right,defaultMargins.right,'Right')},
   createdAt:old?.createdAt||now(),createdBy:old?.createdBy||emailAddress(a.email),history:old?.history||[]};
  if(old)d.letterheads[d.letterheads.indexOf(old)]=r;else d.letterheads.push(r);
  record(d,a,r,old?'Letterhead updated':'Letterhead added');
  return {message:'Letterhead saved. Resolutions already sent keep the letterhead they were sent with.',id:r.id};
 }
 if(type==='letterhead_archive'){
  const r=find(d.letterheads,c.id,'Letterhead');check(r.status==='Active','This letterhead is already archived.');
  r.status='Archived';record(d,a,r,'Letterhead archived');return {message:'Letterhead archived.'};
 }
 if(type==='committee_group_save'){
  const old=c.id?find(d.committees,c.id,'Committee'):undefined;
  check(!old||old.status==='Active','Archived committees cannot be edited.');
  const title=pdfSafe(required(c.title,'Committee name',120),'Committee name');check(!/\n/.test(title),'Use a one-line committee name.');
  check(!d.committees.some(x=>x.id!==old?.id&&x.status==='Active'&&x.title.toLowerCase()===title.toLowerCase()),'A committee called '+title+' already exists.');
  const description=optional(c.description,'Description',1000);
  check(Array.isArray(c.members)&&c.members.length>=1&&c.members.length<=MAX_COMMITTEE_MEMBERS,'Add between 1 and '+MAX_COMMITTEE_MEMBERS+' members.');
  const seen=new Set<string>();
  const members=c.members.map((m:any)=>{
   const who=addressee(m,directory,'Member');check(!seen.has(who.email),who.email+' is listed twice.');seen.add(who.email);
   const prior=old?.members?.find((x:any)=>x.email===who.email);
   return {id:prior?.id||uid(),...who,office:pdfSafe(optional(m.office,'Office',120),'Office')};
  });
  const r:Entry={id:old?.id||uid(),title,description,members,status:'Active',createdAt:old?.createdAt||now(),createdBy:old?.createdBy||emailAddress(a.email),updatedAt:now(),history:old?.history||[]};
  if(old)d.committees[d.committees.indexOf(old)]=r;else d.committees.push(r);
  record(d,a,r,old?'Committee updated':'Committee created',title+' · '+members.length+' members');
  return {message:'Committee saved. Add it to a resolution to list its members as signatories.',id:r.id};
 }
 if(type==='committee_group_archive'){
  const r=find(d.committees,c.id,'Committee');check(r.status==='Active','This committee is already archived.');
  r.status='Archived';record(d,a,r,'Committee archived');return {message:'Committee archived. Resolutions that name it are unchanged.'};
 }
 if(type==='resolution_save'){
  const old=c.id?find(d.resolutions,c.id,'Resolution'):undefined;
  check(!old||old.status==='Draft','Only a draft can be edited. Void it and create a new resolution to change sent wording.');
  const title=pdfSafe(required(c.title,'Resolution title',250),'Title');check(!/\n/.test(title),'Use a one-line title.');
  const date=validDate(c.date,'resolution date');
  let committeeId='',body=governingBodies.includes(c.body)?c.body:'Executive Committee';
  if(c.committeeId){const group=find(d.committees,c.committeeId,'Committee');check(group.status==='Active','Choose an active committee.');committeeId=group.id;body=group.title;}
  const kind=passageKinds.includes(c.kind)?c.kind:'Meeting';
  let meetingId='';
  if(c.meetingId){const meeting=find(d.meetings,c.meetingId,'Meeting');meetingId=meeting.id;check(meeting.date<=date,'The resolution date cannot be before its meeting.');}
  check(kind!=='Meeting'||meetingId,'Choose the meeting at which the resolution was passed, or record a written resolution.');
  let decisionId='';if(c.decisionId)decisionId=find(d.decisions,c.decisionId,'Decision').id;
  const number=optional(c.number,'Resolution number',60)||old?.number||nextNumber(d,date);
  pdfSafe(number,'Resolution number');
  check(!d.resolutions.some(r=>r.id!==old?.id&&r.number===number&&r.status!=='Voided'),'Resolution number '+number+' is already in use.');
  let letterheadId='';
  if(c.letterheadId){const lh=find(d.letterheads,c.letterheadId,'Letterhead');check(lh.status==='Active','Choose an active letterhead.');letterheadId=lh.id;}
  const preamble=pdfSafe(optional(c.preamble,'Preamble',8000),'Preamble');
  const recitals=lines(c.recitals,'Recitals (WHEREAS)',0),clauses=lines(c.clauses,'Resolved clauses',1);
  const particulars=particularRows(c.particulars),closing=pdfSafe(optional(c.closing,'Closing paragraphs',8000),'Closing paragraphs');
  check(Array.isArray(c.signers)&&c.signers.length>0&&c.signers.length<=MAX_SIGNERS,'Add between 1 and '+MAX_SIGNERS+' signatories.');
  const seen=new Set<string>();
  const signers=c.signers.map((s:any,i:number)=>{
   check(s?.email,'Choose or enter each signatory.');
   const who=addressee(s,directory,'Signatory');check(!seen.has(who.email),'Each signatory can appear only once ('+who.email+').');seen.add(who.email);
   const office=pdfSafe(required(s.office,'Office or capacity of '+who.name,120),'Signatory office');
   const prior=old?.signers?.find((x:any)=>x.email===who.email);
   return {id:prior?.id||uid(),...who,office,order:i+1,status:'Pending'};
  });
  const r:Entry={id:old?.id||uid(),title,number,date,body,committeeId,kind,meetingId,decisionId,letterheadId,preamble,recitals,clauses,particulars,closing,signers,
   sequential:c.sequential===true,stampBox:c.stampBox===true,status:'Draft',author:old?.author||emailAddress(a.email),createdAt:old?.createdAt||now(),
   version:(old?.version||0)+1,history:old?.history||[]};
  if(old)d.resolutions[d.resolutions.indexOf(old)]=r;else d.resolutions.unshift(r);
  record(d,a,r,old?'Resolution draft revised':'Resolution drafted',number+' · '+title);
  return {message:'Draft saved. Preview the PDF, then send it for signature.',id:r.id};
 }
 if(type==='resolution_supersede'){
  // A signed resolution is never altered or deleted: it is marked as no longer in force.
  const r=find(d.resolutions,c.id,'Resolution');
  check(r.status==='Completed','Only a fully signed resolution can be superseded. Void a draft or one still out for signature instead.');
  const by=c.replacementId?find(d.resolutions,c.replacementId,'Replacement resolution'):undefined;
  check(!by||by.id!==r.id&&!['Voided','Declined','Superseded'].includes(by.status),'The replacement must be a draft, out for signature or completed.');
  r.supersedeReason=required(c.reason,'Reason it is superseded',2000);r.status='Superseded';r.supersededAt=now();r.supersededBy=emailAddress(a.email);r.replacementId=by?.id||null;
  if(by)by.supersedes=r.id;
  record(d,a,r,'Resolution superseded',r.supersedeReason+(by?' · replaced by '+by.number:''));
  return {message:'Marked as superseded'+(by?' by '+by.number:'')+'. The signed PDF and certificate are kept unchanged.'};
 }
 // resolution_void
 const r=find(d.resolutions,c.id,'Resolution');
 check(['Draft','Out for signature'].includes(r.status),r.status==='Completed'?'A fully signed resolution cannot be voided. Mark it as superseded instead.':'Declined or voided resolutions are retained unchanged.');
 r.voidReason=required(c.reason,'Reason for voiding',2000);r.status='Voided';r.voidedAt=now();r.voidedBy=emailAddress(a.email);
 d.mailOutbox.filter(j=>j.kind==='signature'&&j.recordId===r.id&&j.status==='Queued').forEach(j=>{j.status='Cancelled';j.note='Resolution voided.';});
 record(d,a,r,'Resolution voided',r.voidReason);
 return {message:'Resolution voided. Signatures already given are retained in its history.'};
}

/** Validates a draft for sending; the caller renders the PDF and then calls markSent. */
export function assertSendable(d:WorkspaceData,r:Entry,a:ResolutionActor,directory:SignerDirectoryEntry[],{emailLinks=false}:{emailLinks?:boolean}={}){
 check(isResolutionManager(d,a),'Governance or compliance secretary access is required to send resolutions.');
 check(r.status==='Draft','Only a draft can be sent for signature.');
 for(const s of r.signers){
  const login=directory.find(p=>p.email===s.email);
  check(!login||login.role!=='Disabled',s.email+' has disabled workspace access. Edit the draft before sending.');
  if(s.kind==='external'||!s.kind&&!login){
   check(emailLinks,s.name+' ('+s.email+') signs by email link, but email delivery is not turned on for this workspace. Turn on email delivery, or choose signatories with a workspace login.');
  } else check(login,s.email+' no longer has an active workspace login. Edit the draft before sending.');
 }
 if(r.letterheadId){const lh=find(d.letterheads,r.letterheadId,'Letterhead');check(lh.status==='Active','The chosen letterhead is archived. Choose another before sending.');}
 return r.letterheadId?d.letterheads.find(x=>x.id===r.letterheadId):undefined;
}
export function markSent(d:WorkspaceData,r:Entry,a:ResolutionActor,sent:{fileId:string;sha256:string;boxes:SignatureBox[];letterhead?:LetterheadSnapshot;mail:boolean}){
 r.status='Out for signature';r.sentAt=now();r.sentBy=emailAddress(a.email);
 r.documentFileId=sent.fileId;r.documentSha256=sent.sha256;r.boxes=sent.boxes;r.letterhead=sent.letterhead||null;
 // Older drafts have no kind: they were validated as workspace logins.
 for(const s of r.signers){s.kind||='internal';if(s.kind==='external'){s.linkNonce=uid();s.linkIssuedAt=now();}}
 record(d,a,r,'Sent for signature',r.number+' · SHA-256 '+sent.sha256.slice(0,16)+'…');
 if(sent.mail)queueSignatureMail(d,r);
}
const signatureJob=(r:Entry,s:any)=>({id:uid(),title:r.title,status:'Queued',kind:'signature',recordId:r.id,version:r.version,signerId:s.id,to:s.email,linkNonce:s.linkNonce||null,createdAt:now(),attempts:0});
export function queueSignatureMail(d:WorkspaceData,r:Entry){
 if(d.mode!=='live')return;
 for(const s of currentSigners(r)){
  if(d.mailOutbox.some(j=>j.kind==='signature'&&j.recordId===r.id&&j.signerId===s.id&&['Queued','Sending','Sent'].includes(j.status)))continue;
  if(s.kind==='external')s.linkIssuedAt=now(); // the 30 days start when it is their turn
  d.mailOutbox.push(signatureJob(r,s));
 }
}
/** Sends a fresh request to a signatory whose turn it is. An emailed link is replaced, so older links stop working. */
export function resendSigningRequest(d:WorkspaceData,r:Entry,a:ResolutionActor,signerId:unknown,mail:boolean){
 check(isResolutionManager(d,a),'Governance or compliance secretary access is required.');
 check(r.status==='Out for signature','Only a resolution out for signature can be resent.');
 const signer=r.signers.find((s:any)=>s.id===signerId);check(signer,'Signatory not found.');
 check(currentSigners(r).includes(signer),'It is not yet this signatory’s turn to sign.');
 if(signer.kind==='external'){signer.linkNonce=uid();signer.linkIssuedAt=now();}
 d.mailOutbox.filter(j=>j.kind==='signature'&&j.recordId===r.id&&j.signerId===signer.id&&j.status==='Queued').forEach(j=>{j.status='Cancelled';j.note='Replaced by a newer request.';});
 const queued=mail&&d.mode==='live';
 if(queued)d.mailOutbox.push(signatureJob(r,signer));
 record(d,a,r,signer.kind==='external'?'Signing link reissued':'Signing reminder sent',signer.name+' · '+signer.email);
 return {signer,queued};
}
/**
 * Replacing a signatory who has not signed yet, while the resolution is out.
 * The wording does not change, so signatures already given are kept; the PDF
 * is reissued with the new name and office, and both fingerprints, the reason
 * and the replaced person stay in the history and on the certificate.
 * prepareReplacement only validates; the caller renders the new PDF and then
 * calls applyReplacement.
 */
export type Replacement={old:any;signer:any;reason:string};
export function prepareReplacement(d:WorkspaceData,r:Entry,a:ResolutionActor,directory:SignerDirectoryEntry[],input:any,{emailLinks=false}:{emailLinks?:boolean}={}):Replacement{
 check(isResolutionManager(d,a),'Governance or compliance secretary access is required.');
 check(r.status==='Out for signature','Only a resolution out for signature can change signatories. Edit a draft directly.');
 const old=r.signers.find((s:any)=>s.id===input?.signerId);check(old,'Signatory not found.');
 check(old.status==='Pending','Only a signatory who has not signed yet can be replaced.');
 const who=addressee(input,directory,'New signatory');
 check(!r.signers.some((s:any)=>s!==old&&s.email===who.email),who.email+' is already a signatory on this resolution.');
 const office=pdfSafe(required(input?.office,'Office or capacity of '+who.name,120),'Signatory office');
 check(who.email!==old.email||who.name!==old.name||office!==old.office,'Change the person, name or office first.');
 if(who.kind==='external')check(emailLinks,who.name+' ('+who.email+') would sign by email link, but email delivery is not turned on. Choose someone with a workspace login.');
 const reason=required(input?.reason,'Reason for the change',1000);
 return {old,signer:{id:uid(),...who,office,order:old.order,status:'Pending'},reason};
}
export function applyReplacement(d:WorkspaceData,r:Entry,a:ResolutionActor,{old,signer,reason}:Replacement,doc:{fileId:string;sha256:string;boxes:SignatureBox[]},mail:boolean){
 const index=r.signers.indexOf(old);check(index>=0&&old.status==='Pending'&&r.status==='Out for signature','This signatory can no longer be replaced. Refresh and try again.');
 if(signer.kind==='external'){signer.linkNonce=uid();signer.linkIssuedAt=now();}
 const at=now(),previous=r.documentSha256;
 r.signers[index]=signer;
 r.replacedSigners=[...(r.replacedSigners||[]),{id:old.id,name:old.name,email:old.email,office:old.office,kind:old.kind,order:old.order,replacedAt:at,replacedBy:emailAddress(a.email),replacedById:signer.id,reason}];
 r.previousDocuments=[...(r.previousDocuments||[]),{fileId:r.documentFileId,sha256:previous,replacedAt:at}];
 r.documentFileId=doc.fileId;r.documentSha256=doc.sha256;r.boxes=doc.boxes;
 d.mailOutbox.filter(j=>j.kind==='signature'&&j.recordId===r.id&&j.signerId===old.id&&j.status==='Queued').forEach(j=>{j.status='Cancelled';j.note='Signatory replaced.';});
 record(d,a,r,'Signatory replaced',old.name+' ('+old.office+') replaced by '+signer.name+' ('+signer.office+', '+signer.email+') · '+reason+' · PDF reissued, SHA-256 '+String(previous).slice(0,16)+'… → '+doc.sha256.slice(0,16)+'…');
 if(mail)queueSignatureMail(d,r);
 return {message:signer.name+' replaces '+old.name+'. The PDF was reissued with the new name; signatures already given are kept.'};
}
export function recordSignature(d:WorkspaceData,r:Entry,a:ResolutionActor,proof:{signerId?:string;method:'drawn'|'typed';fileId?:string;typedName?:string;sha256:string;ip:string;userAgent:string;mail:boolean;channel?:'workspace login'|'email link'|'connected app'}){
 const turns=signableTurns(d,r,a.email);
 const turn=proof.signerId?turns.find(t=>t.signer.id===proof.signerId):turns.length===1?turns[0]:undefined;
 check(turns.length,'This resolution is not awaiting your signature.');check(turn,'Choose whose signature you are giving.');
 const signer=turn!.signer,x=turn!.delegation;
 if(x)Object.assign(signer,{signedBy:{name:a.name.replace(/ \(via [^)]*\)$/,''),email:emailAddress(a.email)},delegation:{id:x.id,from:x.from,until:x.until||''}});
 Object.assign(signer!,{status:'Signed',signedAt:now(),documentSha256:r.documentSha256,channel:proof.channel||'workspace login',method:proof.method,signatureFileId:proof.fileId||null,typedName:proof.typedName||null,signatureSha256:proof.sha256,ip:proof.ip,userAgent:proof.userAgent.slice(0,300)});
 record(d,a,r,'Signed',signer!.name+' · '+signer!.office+(x?' · signed on their behalf by '+signer.signedBy.name+' under a signing delegation':''));
 const complete=r.signers.every((s:any)=>s.status==='Signed');
 if(!complete&&proof.mail)queueSignatureMail(d,r);
 return {signer:signer!,complete};
}
export function markCompleted(d:WorkspaceData,r:Entry,final:{fileId:string;sha256:string}){
 r.status='Completed';r.completedAt=now();r.finalFileId=final.fileId;r.finalSha256=final.sha256;
 const entry={id:uid(),at:now(),actor:'system',action:'All signatures complete',detail:'Signed PDF retained · SHA-256 '+final.sha256.slice(0,16)+'…',recordId:r.id};
 d.audit.unshift(entry);r.history.push(entry);
}
export function declineResolution(d:WorkspaceData,r:Entry,a:ResolutionActor,reason:unknown){
 const signer=resolutionSigner(r,a.email);
 check(signer&&r.status==='Out for signature'&&signer.status==='Pending','This resolution is not awaiting your signature.');
 signer!.status='Declined';signer!.declinedAt=now();signer!.declineReason=required(reason,'Reason for declining',2000);
 r.status='Declined';
 d.mailOutbox.filter(j=>j.kind==='signature'&&j.recordId===r.id&&j.status==='Queued').forEach(j=>{j.status='Cancelled';j.note='A signatory declined.';});
 record(d,a,r,'Declined to sign',signer!.name+' · '+signer!.declineReason);
 return {message:'You declined to sign. The resolution is stopped and the organizer can see your reason.'};
}

/** What one account may see: managers see everything; signers see only sent resolutions addressed to them. */
// Link secrets never leave the server, not even to managers.
const withoutLinkSecrets=(rows:Entry[]):Entry[]=>rows.map(r=>({...r,signers:(r.signers||[]).map((s:any)=>{const copy={...s};delete copy.linkNonce;return copy;})}));
export function visibleResolutions(d:WorkspaceData,a:ResolutionActor){
 if(a.role==='Disabled')return [];
 const all=withoutLinkSecrets(structuredClone(d.resolutions||[]));
 if(isResolutionManager(d,a))return all;
 const email=emailAddress(a.email),mine=[email,...principalsOf(d,email)];
 return all.filter(r=>r.status!=='Draft'&&r.signers.some((s:any)=>mine.includes(s.email))).map(r=>{
  r.signers=r.signers.map((s:any)=>mine.includes(s.email)?s:{...s,ip:undefined,userAgent:undefined,signatureFileId:undefined});
  delete r.boxes;delete r.voidedBy;
  return r;
 });
}
export function resolutionFileAccess(d:WorkspaceData,a:ResolutionActor,file:Entry){
 if(file.scope==='signature')return false;
 const r=(d.resolutions||[]).find(x=>x.id===String(file.scope).slice('resolution:'.length));
 if(!r)return false;
 if(isResolutionManager(d,a))return true;
 return r.status!=='Draft'&&[a.email,...principalsOf(d,a.email)].some(e=>!!resolutionSigner(r,e))&&(file.id===r.documentFileId||file.id===r.finalFileId);
}
export const awaitingSignature=(d:WorkspaceData,email:string)=>(d.resolutions||[]).filter(r=>signableTurns(d,r,email).length>0);
export const resolutionDateLabel=(date:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
export {todayMaldives};
