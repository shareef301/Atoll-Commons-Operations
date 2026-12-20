import {membership,workspace,saveMailProgress,members} from './records.mjs';
import {mailConfigured,testRecipient} from './mail-config.mjs';
import {updateAllowed,updateMessage} from './notifications.ts';
import {normalizeWorkspace} from '../lib/model.ts';
import {communicationReady,communicationPolicy,recipientsUnchanged,eligibleReviewers,todayMaldives,emailAddress,excoSeat} from '../lib/governance.ts';
import {signingTurn} from '../lib/resolutions.ts';
import {signingUrl} from './signing-links.ts';

export function emailJobAllowed(data,job,accounts=[]){
 if(data.mode!=='live')return false;
 if(job.kind==='update')return updateAllowed(data,job,accounts);
 if(job.kind==='signature'){
  // Only the signatory whose turn it is, for the exact version that was sent.
  const resolution=data.resolutions.find(r=>r.id===job.recordId&&r.version===job.version);
  const signer=resolution&&signingTurn(resolution,job.to);
  // An emailed link is only sent while it is the signer's current link.
  return !!signer&&signer.id===job.signerId&&(signer.kind!=='external'||!!signer.linkNonce&&signer.linkNonce===job.linkNonce);
 }
 if(!['decision','review','communication'].includes(job.kind))return false;
 const record=(job.kind==='decision'?data.decisions:data.communications).find(r=>r.id===job.recordId&&r.version===job.version);
 if(!record)return false;
 if(job.kind==='decision')return record.status==='Open'&&record.due>=todayMaldives()&&eligibleReviewers(data).some(e=>e.seatId===job.seatId&&e.email===job.to);
 if(job.kind==='review')return ['Draft','Awaiting review'].includes(record.status)&&record.policyVersion===communicationPolicy(data)?.version&&recipientsUnchanged(data,record)&&eligibleReviewers(data).some(e=>e.seatId===job.seatId&&e.email===job.to);
 return record.status==='Published'&&communicationReady(data,record)&&record.recipients.some(r=>r.memberId===job.memberId&&r.email===job.to)&&data.members.some(m=>m.id===job.memberId&&m.status==='Active'&&emailAddress(m.email)===job.to);
}
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function signaturePayload(data,job,config){
 // The email carries no resolution text: the signer reads it on the secure page.
 const r=data.resolutions.find(x=>x.id===job.recordId);const signer=r.signers.find(s=>s.id===job.signerId);
 const external=signer.kind==='external';
 const link=external?signingUrl(config.origin,r.id,signer):config.origin+'/open?kind=resolutions&id='+encodeURIComponent(r.id);
 const detail=external
  ?'You are asked to sign resolution '+r.number+' as '+signer.office+'. Open your personal link to read the full resolution and sign it, or decline with a reason. No account is needed.'
  :'You are asked to sign resolution '+r.number+' as '+signer.office+'. Sign in with this email address to read the full resolution and sign it, or decline with a reason.';
 const note=external?'This link is personal to '+signer.email+' and works for 30 days. Do not forward this email: anyone with the link can sign as you.':'Use your assigned email to sign in. Reply to this email if you need help.';
 const text=['Signature requested',r.title,detail,'Open securely: '+link,note,'Atoll Commons Operations'].join('\n\n');
 return {from:'Atoll Commons <'+config.from+'>',to:[job.to],reply_to:config.replyTo,subject:'Signature requested: '+r.number+' · '+r.title,text,html:'<!doctype html><html><body style="margin:0;background:#f3f6f5;font-family:Arial,sans-serif;color:#15332f"><main style="max-width:600px;margin:24px auto;padding:32px;background:#fff;border-radius:12px"><p style="color:#53736e">Atoll Commons · Signature requested</p><h1 style="font-size:24px">'+escape(r.title)+'</h1><p style="line-height:1.6">'+escape(detail)+'</p><p style="margin:30px 0"><a href="'+escape(link)+'" style="display:inline-block;padding:15px 23px;border-radius:8px;background:#14685d;color:#fff;text-decoration:none">Review and sign</a></p><p style="font-size:13px;color:#53736e">'+escape(note)+'</p></main></body></html>'};
}
export function emailPayload(data,job,config){
 if(job.kind==='update'){
  const {subject,text,action,link}=updateMessage(data,job,config.origin);
  const html='<!doctype html><html><body style="background:#f3f6f5;color:#15332f;font:16px/1.5 Arial,sans-serif;padding:20px"><main style="max-width:560px;margin:auto;background:white;padding:28px;border-radius:10px">'+
   '<p style="font-weight:bold;color:#14685d">Atoll Commons Operations</p><h1 style="font-size:22px">'+escape(action)+'</h1>'+
   '<p>Sign in to review this update in your workspace.</p><p><a style="display:inline-block;background:#14685d;color:white;padding:12px 18px;border-radius:6px" href="'+escape(link)+'">Open Operations</a></p>'+
   '<p style="font-size:14px;color:#53736e">You received this notice because of your role in Atoll Commons. Reply to this email if you need help.</p></main></body></html>';
  return {from:'Atoll Commons <'+config.from+'>',to:[job.to],reply_to:config.replyTo,subject,text,html};
 }
 if(job.kind==='signature')return signaturePayload(data,job,config);
 const record=(job.kind==='decision'?data.decisions:data.communications).find(r=>r.id===job.recordId);
 const decision=job.kind==='decision',review=job.kind==='review';
 const link=config.origin+'/open?kind='+(decision?'decisions':'communications')+'&id='+encodeURIComponent(record.id);
 const heading=decision?'ExCo response requested':review?'Private ExCo review · draft only':'Member update';
 const detail=decision?'Respond by '+record.due+' (Maldives).\nChoose Agree, Disagree, Abstain, or Conflict of interest.\nYour response supports the discussion; any required formal resolution is recorded separately.':review?'Review the complete draft above and the recipient list in the app. Check the facts, wording and intended audience, then approve or request a correction. Nothing has been released to general members.':'';
 const text=[heading,record.title,record.body,detail,'Open securely: '+link,'Atoll Commons Operations'].filter(Boolean).join('\n\n');
 return {from:'Atoll Commons <'+config.from+'>',to:[job.to],reply_to:config.replyTo,subject:(decision?'Action requested: ':review?'Private review requested: ':'')+record.title,text,html:'<!doctype html><html><body style="margin:0;background:#f3f6f5;font-family:Arial,sans-serif;color:#15332f"><main style="max-width:600px;margin:24px auto;padding:32px;background:#fff;border-radius:12px"><p style="color:#53736e">Atoll Commons · '+heading+'</p><h1 style="font-size:24px">'+escape(record.title)+'</h1><div dir="auto" style="white-space:pre-wrap;font-size:17px;line-height:1.65">'+escape(record.body)+'</div><p style="white-space:pre-wrap;line-height:1.5">'+escape(detail)+'</p><p style="margin:30px 0"><a href="'+escape(link)+'" style="display:inline-block;padding:15px 23px;border-radius:8px;background:#14685d;color:#fff;text-decoration:none">'+(decision?'Read and respond':review?'Review draft in the app':'Open member update')+'</a></p><p style="font-size:13px;color:#53736e">Use your assigned email to sign in. Reply to this email if you need help.</p></main></body></html>'};
}
// A workspace login is also required for private requests. Published messages
// are addressed to active members, and external signers use a separate link.
async function authorizedRecipient(data,job,directory,workspaceId){
 if(job.kind==='communication')return emailJobAllowed(data,job);
 const accounts=await directory(workspaceId);
 if(!emailJobAllowed(data,job,accounts))return false;
 if(job.kind==='update')return true;
 const account=accounts.find(a=>a.role!=='Disabled'&&emailAddress(a.email)===job.to);
 if(job.kind==='signature'){
  const r=data.resolutions.find(x=>x.id===job.recordId);
  return signingTurn(r,job.to)?.kind==='external'||!!account;
 }
 return !!account&&excoSeat(data,account)?.id===job.seatId;
}

async function postEmail(send,key,idempotencyKey,payload){
 const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
 const result=await response.json();
 if(!response.ok||!result.id)throw new Error('Provider did not confirm acceptance.');
 return result.id;
}

// A fixed payload and key prevent a double click or network retry from sending
// another copy during Resend's deduplication window. Never drain the outbox here.
export async function sendOwnerTest(session,send=fetch){
 const to=testRecipient(session);
 if(!to)throw new Error('Owner test unavailable.');
 const link=new URL('/open?kind=dashboard',process.env.APP_URL).href;
 const subject='Atoll Commons Operations · Email notification test';
 const detail='This is a test of email notifications for Atoll Commons Operations. It was sent only to the general correspondence mailbox. No action is needed.';
 const payload={from:'Atoll Commons <'+process.env.MAIL_FROM+'>',to:[to],reply_to:process.env.MAIL_REPLY_TO,subject,
  text:detail+'\n\nOpen Operations: '+link,
  html:'<!doctype html><html><body style="background:#f3f6f5;color:#15332f;font:16px/1.5 Arial,sans-serif;padding:20px"><main style="max-width:560px;margin:auto;background:white;padding:28px;border-radius:10px"><p style="font-weight:bold;color:#14685d">Atoll Commons Operations</p><h1 style="font-size:22px">Email notification test</h1><p>'+escape(detail)+'</p><p><a href="'+escape(link)+'" style="display:inline-block;background:#14685d;color:white;padding:12px 18px;border-radius:6px">Open Operations</a></p></main></body></html>'};
 await postEmail(send,process.env.RESEND_API_KEY,'atoll-owner-test-'+session.workspaceId,payload);
}

// Each queued send follows a persisted CAS claim. Retries reuse both payload and key.
export async function deliverOne(workspaceId,{load=workspace,save=saveMailProgress,send=fetch,directory=members,config={origin:process.env.APP_URL,from:process.env.MAIL_FROM,replyTo:process.env.MAIL_REPLY_TO,key:process.env.RESEND_API_KEY}}={}){
 if(send===fetch&&!mailConfigured())return false;
 const row=await load(workspaceId);if(!row)return false;
 const data=normalizeWorkspace(JSON.parse(row.data));if(data.mode!=='live')return false;
 const job=data.mailOutbox.find(j=>(j.status==='Queued'||j.status==='Sending'&&Date.parse(j.leaseUntil||'')<Date.now())&&(!j.nextAttempt||Date.parse(j.nextAttempt)<=Date.now()));
 if(!job)return false;
 if(!await authorizedRecipient(data,job,directory,workspaceId)){
  job.status='Cancelled';job.note='Recipient access, approval or request changed.';
  delete job.payload;
  await save(workspaceId,row.revision,data);return true;
 }
 if(job.firstAttempt&&Date.now()-Date.parse(job.firstAttempt)>23*3600000||job.attempts>=3){job.status='Needs attention';job.note='Delivery could not be confirmed. Check the provider before sending a new notice.';await save(workspaceId,row.revision,data);return true;}
 const token=crypto.randomUUID();job.status='Sending';job.claim=token;job.leaseUntil=new Date(Date.now()+120000).toISOString();job.firstAttempt||=new Date().toISOString();job.attempts++;
 job.payload||=emailPayload(data,job,config);job.idempotencyKey||='atoll-'+workspaceId+'-'+job.id;
 if(!await save(workspaceId,row.revision,data))return true;
 // Another user may revoke a grant, void a resolution or edit a draft while
 // this worker waits for its claim. Recheck the saved state and login now.
 const latest=await load(workspaceId);
 if(!latest)return true;
 const current=normalizeWorkspace(JSON.parse(latest.data));
 const claimed=current.mailOutbox.find(j=>j.id===job.id&&j.claim===token&&j.status==='Sending');
 if(!claimed)return true;
 if(!await authorizedRecipient(current,claimed,directory,workspaceId)){
  claimed.status='Cancelled';claimed.note='Recipient access, approval or request changed.';
  delete claimed.payload;
  await save(workspaceId,latest.revision,current);
  return true;
 }
 let providerId,error;
 try{
  providerId=await postEmail(send,config.key,job.idempotencyKey,job.payload);
 }catch{error=true;}
 // Preserve edits made while the provider request was in flight.
 for(let attempt=0;attempt<8;attempt++){
  const fresh=await load(workspaceId);const next=normalizeWorkspace(JSON.parse(fresh.data));const target=next.mailOutbox.find(j=>j.id===job.id);
  if(!target||target.claim!==token)return true;
  target.status=error?'Queued':'Sent';target.providerId=providerId||null;target.sentAt=providerId?new Date().toISOString():null;target.nextAttempt=error?new Date(Date.now()+60000).toISOString():null;
  target.note=error?'Provider acceptance is unconfirmed; retry uses the same delivery key.':'Accepted by the email provider. Inbox delivery is not yet confirmed.';
  if(!error&&['signature','update'].includes(target.kind))delete target.payload;
  if(await save(workspaceId,fresh.revision,next))return true;
 }
 return true;
}
export function startMailWorker(){
 if(!mailConfigured())return;
 const config={origin:new URL(process.env.APP_URL).origin,from:process.env.MAIL_FROM,replyTo:process.env.MAIL_REPLY_TO,key:process.env.RESEND_API_KEY};
 let working=false;
 const tick=async()=>{if(working)return;working=true;try{const access=await membership(process.env.OWNER_EMAIL.toLowerCase());if(access)for(let i=0;i<20;i++){if(!await deliverOne(access.workspace_id,{config}))break;}}catch{console.error('Mail queue check failed; saved jobs remain available for retry.');}finally{working=false;}};
 const timer=setInterval(tick,15000);timer.unref();void tick();
}
