import type {WorkspaceData,Entry} from './model.ts';
import {emailAddress,todayMaldives,eligibleReviewers} from './governance.ts';
import {signingTurn,delegationsFor} from './resolutions.ts';

// Personal alerts for people who turned on a messaging channel (Telegram).
// Alerts are derived from the records themselves, so they follow the same
// rules as the in-app inbox and stop as soon as the person has acted.
// An alert carries only a title and a link: the details stay in the app.

export const ALERT_CATEGORIES=[
 {id:'signatures',label:'Signature requests',help:'A resolution is waiting for your signature.'},
 {id:'decisions',label:'ExCo responses',help:'An ExCo request needs your response.'},
 {id:'reviews',label:'Draft reviews',help:'A member update is waiting for your review.'},
 {id:'outcomes',label:'Resolution outcomes',help:'A resolution you sent is fully signed or was declined.'},
 {id:'requests',label:'Requests to take a look',help:'Someone asked you directly to look at a record.'},
 {id:'claims',label:'Expense claims',help:'A claim needs your review, or one of yours was decided or paid.'},
] as const;
export type AlertCategory=typeof ALERT_CATEGORIES[number]['id'];
export type Alert={key:string;category:AlertCategory;heading:string;title:string;detail:string;kind:string;id?:string};

const OUTCOME_DAYS=14;
const recent=(iso:unknown,at:Date)=>typeof iso==='string'&&at.getTime()-Date.parse(iso)<=OUTCOME_DAYS*86400000;

/** Everything currently waiting on this person, newest records first. */
const CLAIM_REVIEWERS=['System owner','Compliance secretary','Treasurer'];
export function pendingAlerts(d:WorkspaceData,email:string,at=new Date(),role=''):Alert[]{
 const me=emailAddress(email);const today=todayMaldives(at);const out:Alert[]=[];
 if(d.mode!=='live'||!me)return out;
 for(const r of d.resolutions||[]){
  const signer=signingTurn(r,me);
  if(signer)out.push({key:'sig:'+r.id+':'+r.version+':'+signer.id,category:'signatures',heading:'Signature requested',title:r.title,detail:r.number+' · sign as '+signer.office,kind:'resolutions',id:r.id});
  // Turns of people who delegated signing to this person.
  for(const x of delegationsFor(d,me,today)){const s=signingTurn(r,x.principalEmail);if(s&&s.email!==me)out.push({key:'sig:'+r.id+':'+r.version+':'+s.id+':for',category:'signatures',heading:'Signature requested for '+x.principalName,title:r.title,detail:r.number+' · you may sign as '+s.office+' on their behalf',kind:'resolutions',id:r.id});}
  if(emailAddress(r.sentBy)===me){
   if(r.status==='Completed'&&recent(r.completedAt,at))out.push({key:'done:'+r.id,category:'outcomes',heading:'Resolution fully signed',title:r.title,detail:r.number+' · the signed PDF is ready',kind:'resolutions',id:r.id});
   const declined=(r.signers||[]).find((s:any)=>s.status==='Declined');
   if(r.status==='Declined'&&declined&&recent(declined.declinedAt,at))out.push({key:'declined:'+r.id,category:'outcomes',heading:'Resolution declined',title:r.title,detail:r.number+' · declined by '+declined.name,kind:'resolutions',id:r.id});
  }
 }
 for(const r of d.decisions||[]){
  if(r.status!=='Open'||!(r.due>=today))continue;
  if(!(r.eligible||[]).some((e:any)=>e.email===me))continue;
  if((r.responses||[]).some((x:any)=>x.email===me))continue;
  out.push({key:'dec:'+r.id+':'+r.version,category:'decisions',heading:'ExCo response requested',title:r.title,detail:'Respond by '+r.due,kind:'decisions',id:r.id});
 }
 const reviewer=eligibleReviewers(d).some(e=>e.email===me);
 for(const r of d.communications||[]){
  if(!reviewer||r.status!=='Awaiting review'||r.author===me)continue;
  if((r.approvals||[]).some((x:any)=>x.email===me&&x.version===r.version))continue;
  out.push({key:'rev:'+r.id+':'+r.version,category:'reviews',heading:'Draft review requested',title:r.title,detail:'Member update · version '+r.version,kind:'communications',id:r.id});
 }
 // Direct requests from a colleague. The alert names only the type of record.
 for(const e of d.audit||[]){
  if(e.action!=='Attention requested'||!e.link||!recent(e.at,at))continue;
  if(!(e.recipients||[]).includes(me))continue;
  out.push({key:'ask:'+e.id,category:'requests',heading:'Please take a look',title:e.link.label,detail:'Asked by '+e.actor,kind:e.link.kind,id:e.link.id});
 }
 // Expense claims: reviewers see claims waiting on them; claimants hear the outcome of theirs.
 for(const r of d.claims||[]){
  const mine=emailAddress(r.claimantEmail)===me;
  if(r.status==='Submitted'&&!mine&&CLAIM_REVIEWERS.includes(role))out.push({key:'claim:'+r.id,category:'claims',heading:'Expense claim to review',title:r.title,detail:'From '+r.claimant,kind:'claims'});
  if(!mine)continue;
  if(['Approved','Rejected'].includes(r.status)&&recent(r.decidedAt,at))out.push({key:'claimed:'+r.id+':'+r.status,category:'claims',heading:r.status==='Approved'?'Your expense claim was approved':'Your expense claim was not approved',title:r.title,detail:r.status==='Approved'?'Reimbursement follows':'Open the claim to see why',kind:'claims'});
  const t=r.transactionId&&d.transactions.find(x=>x.id===r.transactionId);
  if(t&&t.reimbursement==='Reimbursed'&&recent(t.reimbursedAt+'T12:00:00Z',at))out.push({key:'claimpaid:'+r.id+':'+t.reimbursedAt,category:'claims',heading:'Your expense claim was reimbursed',title:r.title,detail:'Paid '+t.reimbursedAt,kind:'claims'});
 }
 return out;
}

/** The alerts this link should receive, honouring the person's chosen categories. */
export function alertsFor(d:WorkspaceData,link:Entry,at=new Date(),role=''){
 const off=new Set<string>(Array.isArray(link.mutedCategories)?link.mutedCategories:[]);
 return pendingAlerts(d,link.email,at,role).filter(a=>!off.has(a.category));
}
