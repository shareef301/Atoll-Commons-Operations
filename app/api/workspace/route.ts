import {validateAccessLink} from '@/lib/governance';
import {membership,workspace,switchWorkspace,assignAccess} from '@/server/records.mjs';
import {readCommand} from '@/server/http';
import {session,visible,checkOrigin,checkRevision,responseError,AppError} from '@/db/store';
import {runWorkspaceCommand} from '@/server/commands';
import {queueUpdates} from '@/server/notifications';
import {testRecipient} from '@/server/mail-config.mjs';
import {sendOwnerTest} from '@/server/mail-worker.mjs';
import {uid,now,seedData,addDays,type WorkspaceData} from '@/lib/model';
export const dynamic='force-dynamic';
export async function GET(){try{const s=await session();return Response.json(visible(s),{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}
export async function POST(request:Request){try{checkOrigin(request);const s=await session();const c=await readCommand(request) as any;
 if(JSON.stringify(c).length>100000)throw new AppError('This record is too large. Upload long documents as files.');
 if(typeof c.operationId!=='string'||c.operationId.length>100)throw new AppError('Missing operation reference.');
 if((s.data as any).operations?.includes(c.operationId))return Response.json({...visible(s),message:'This change is already saved.'});
 checkRevision(s,c.revision);
 if(c.type==='owner_mail_test'){
  if(!testRecipient(s))throw new AppError('The owner email test is unavailable.',403);
  if(Object.keys(c).some(k=>!['type','operationId','revision'].includes(k)))throw new AppError('The test uses only the configured owner address.');
  try{await sendOwnerTest(s)}catch{throw new AppError('Acceptance is unconfirmed. Check Resend before trying again.',502)}
  return Response.json({...visible(s),message:'Resend accepted the owner test. Check the mailbox for delivery.'});
 }
 if(c.type==='mode_switch'){
  if(s.access.role!=='System owner')throw new AppError('Only the system owner can switch workspaces.',403);
  if(!['sample','live'].includes(c.mode)||c.mode===s.data.mode)throw new AppError('Choose the other workspace.');
  const prior=await workspace(s.workspaceId+'::'+c.mode);
  let next:WorkspaceData;
  if(prior)next=JSON.parse(prior.data);else{next=seedData();next.mode='live';for(const k of Object.keys(next)){if(Array.isArray((next as any)[k])&&!['rules','obligations'].includes(k))(next as any)[k]=[]}next.obligations=next.obligations.filter(o=>o.id==='o1');next.obligations[0].checklist.forEach((x:any)=>x.done=false);next.obligations[0].due=addDays(next.organization.registeredAt,90)}
  next.audit.unshift({id:uid(),at:now(),actor:s.user.email,action:'Workspace opened',detail:c.mode==='sample'?'Sample workspace opened':'Organization records opened'});
  const saved=await switchWorkspace(s.workspaceId,s.revision,next);
  if(!saved)throw new AppError('Another change was saved first. Refresh and try again.',409);
  return Response.json({...visible(await session()),message:c.mode==='sample'?'Sample workspace opened. Organization records are preserved.':'Organization records opened. Your sample workspace is preserved.'});
 }
 if(c.type==='member_access'){
  if(s.access.role!=='System owner')throw new AppError('Only the system owner can manage access.',403);
  const p=c.values||{};const email=String(p.email||'').trim().toLowerCase();const roles=['System owner','Compliance secretary','Treasurer','Project lead','Project participant','Project sponsor','Continuity deputy','Approver','Auditor','Observer','ExCo member','General member','Authorized staff','Disabled'];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!roles.includes(p.role))throw new AppError('Enter a valid email and role.');
  if(email===s.access.email&&p.role!=='System owner')throw new AppError('You cannot remove your own system owner access.');
  const existing=await membership(email);if(existing&&existing.workspace_id!==s.workspaceId)throw new AppError('This account already belongs to another workspace.');
  const link=validateAccessLink(s.data,p,email);
  const governance=!['General member','Authorized staff','Disabled'].includes(p.role)&&p.governance===true?1:0;const ref=String(p.authorityRef||'').trim();if(governance&&ref.length<10)throw new AppError('Record the formal governance appointment or delegation reference.');
  const projects=!['General member','Authorized staff','Disabled','ExCo member'].includes(p.role)&&Array.isArray(p.projects)?p.projects.filter((id:string)=>[...s.data.projects,...s.data.reports].some(x=>x.id===id)):[];
  s.data.accessLinks=s.data.accessLinks.filter(l=>l.email!==email);s.data.accessLinks.push(link);
  const audit={id:uid(),at:now(),actor:s.user.email,action:'Access assignment recorded',recordId:link.id,detail:email+' · '+p.role+(governance?' · governance authority: '+ref:'')};s.data.audit.unshift(audit);
  // Existing accounts only. Creating a login is never an automatic invitation.
  if(existing&&existing.role!=='Disabled'&&p.role!=='Disabled'){
   queueUpdates(s.data,[{...existing,email,role:p.role,projects:JSON.stringify(projects),governance}],s.user.email,audit);
  }
  // Access changes commit through assignAccess rather than the ordinary save path.
  const stored=s.data as WorkspaceData & {operations?:string[]};
  stored.operations=[...(stored.operations||[]).slice(-199),c.operationId];
  const saved=await assignAccess(s.workspaceId,s.revision,s.data,{email,name:String(p.name||email),role:p.role,projects,governance,authority_ref:ref});
  if(!saved)throw new AppError('Another change was saved first. Refresh and try again.',409);
  return Response.json({...visible(await session()),message:'Access assigned. This person can now sign in with the assigned email; no invitation was sent.'});
 }
 const result=await runWorkspaceCommand(s,c,c.operationId);return Response.json({...visible(s),...result});
 }catch(e){return responseError(e)}}
