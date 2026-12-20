import {validateAccessLink} from '@/lib/governance';
import {ACCESS_ROLES} from '@/lib/access';
import {membership,workspace,switchWorkspace,assignAccess} from '@/server/records.mjs';
import {AppError,type Session} from '@/db/store';
import {queueUpdates} from '@/server/notifications';
import {uid,now,seedData,addDays,type WorkspaceData} from '@/lib/model';

// Owner-only administration, shared by the web app and the MCP connector.
// These commit through their own store calls, not the ordinary save path.
const by=(s:Session,via?:string)=>s.user.email+(via?' (via '+via+')':'');

/** Switches between the sample workspace and the organization records. */
export async function switchWorkspaceMode(s:Session,mode:string,via?:string):Promise<string>{
 if(s.access.role!=='System owner')throw new AppError('Only the system owner can switch workspaces.',403);
 if(!['sample','live'].includes(mode)||mode===s.data.mode)throw new AppError('Choose the other workspace.');
 const prior=await workspace(s.workspaceId+'::'+mode);
 let next:WorkspaceData;
 if(prior)next=JSON.parse(prior.data);else{next=seedData();next.mode='live';for(const k of Object.keys(next)){if(Array.isArray((next as any)[k])&&!['rules','obligations'].includes(k))(next as any)[k]=[]}next.obligations=next.obligations.filter(o=>o.id==='o1');next.obligations[0].checklist.forEach((x:any)=>x.done=false);next.obligations[0].due=addDays(next.organization.registeredAt,90)}
 next.audit.unshift({id:uid(),at:now(),actor:by(s,via),action:'Workspace opened',detail:mode==='sample'?'Sample workspace opened':'Organization records opened'});
 const saved=await switchWorkspace(s.workspaceId,s.revision,next);
 if(!saved)throw new AppError('Another change was saved first. Refresh and try again.',409);
 return mode==='sample'?'Sample workspace opened. Organization records are preserved.':'Organization records opened. Your sample workspace is preserved.';
}

/** Adds a login or changes a person's role and scope (System owner only). */
export async function assignMemberAccess(s:Session,values:unknown,operationId:string,via?:string):Promise<string>{
 if(s.access.role!=='System owner')throw new AppError('Only the system owner can manage access.',403);
  const p=(values||{}) as Record<string,any>;const email=String(p.email||'').trim().toLowerCase();const roles:readonly string[]=ACCESS_ROLES;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!roles.includes(p.role))throw new AppError('Enter a valid email and role.');
  if(email===s.access.email&&p.role!=='System owner')throw new AppError('You cannot remove your own system owner access.');
  const existing=await membership(email);if(existing&&existing.workspace_id!==s.workspaceId)throw new AppError('This account already belongs to another workspace.');
  const link=validateAccessLink(s.data,p,email);
  const governance=!['General member','Authorized staff','Disabled'].includes(p.role)&&p.governance===true?1:0;const ref=String(p.authorityRef||'').trim();if(governance&&ref.length<10)throw new AppError('Record the formal governance appointment or delegation reference.');
  const projects=!['General member','Authorized staff','Disabled','ExCo member'].includes(p.role)&&Array.isArray(p.projects)?p.projects.filter((id:string)=>[...s.data.projects,...s.data.reports].some(x=>x.id===id)):[];
  s.data.accessLinks=s.data.accessLinks.filter(l=>l.email!==email);s.data.accessLinks.push(link);
  const audit={id:uid(),at:now(),actor:by(s,via),action:'Access assignment recorded',recordId:link.id,detail:email+' · '+p.role+(governance?' · governance authority: '+ref:'')};s.data.audit.unshift(audit);
  // Existing accounts only. Creating a login is never an automatic invitation.
  if(existing&&existing.role!=='Disabled'&&p.role!=='Disabled'){
   queueUpdates(s.data,[{...existing,email,role:p.role,projects:JSON.stringify(projects),governance}],s.user.email,audit);
  }
  // Access changes commit through assignAccess rather than the ordinary save path.
  const stored=s.data as WorkspaceData & {operations?:string[]};
  stored.operations=[...(stored.operations||[]).slice(-199),operationId];
  const saved=await assignAccess(s.workspaceId,s.revision,s.data,{email,name:String(p.name||email),role:p.role,projects,governance,authority_ref:ref});
  if(!saved)throw new AppError('Another change was saved first. Refresh and try again.',409);
  return 'Access assigned. This person can now sign in with the assigned email; no invitation was sent.';
}
