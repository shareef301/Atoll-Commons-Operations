import {database,files} from '@/server/storage.mjs';
import {runtimeConfig} from '@/server/config.mjs';
import {sameOrigin} from '@/server/sessions.mjs';
import {getUser} from '@/app/auth';
import {membership,workspace,members,bootstrap,saveWorkspace,recordRevision} from '@/server/records.mjs';
import {seedData,normalizeWorkspace,type WorkspaceData} from '@/lib/model';
import {mailConfigured,updatesConfigured,testRecipient} from '@/server/mail-config.mjs';
import {queueUpdates} from '@/server/notifications';
export type Access={id:string;workspace_id:string;email:string;name:string;role:string;projects:string;governance:number;authority_ref:string};
export type Session={workspaceId:string;revision:number;data:WorkspaceData;access:Access;user:{userId:string;displayName:string;email:string};members:Access[];auditHead?:string};
export class AppError extends Error{constructor(message:string,public status=400){super(message);this.name='AppError'}}
export function db(){return database()}
export function bucket(){return files()}
export type SessionUser={userId:string;displayName:string;email:string};
export async function session():Promise<Session>{
 const user=await getUser();if(!user)throw new AppError('Sign in to open your workspace.',401);
 return sessionForUser(user);
}
/** Builds the same access-checked session for a browser cookie or a verified OAuth token. */
export async function sessionForUser(user:SessionUser,{bootstrapOwner=true}={}):Promise<Session>{
 const email=user.email.toLowerCase();let access=await membership(email) as Access|null;
 if(!access){if(!bootstrapOwner||email!==runtimeConfig().ownerEmail)throw new AppError('Your account has no workspace access.',403);await bootstrap(user,seedData());access=await membership(email) as Access|null;}
 if(!access)throw new AppError('Your workspace could not be opened.',503);
 if(access.role==='Disabled')throw new AppError('Your workspace access has been disabled.',403);
 // The record and the login list are independent: fetch them together.
 const [row,accessMembers]=await Promise.all([workspace(access.workspace_id),members(access.workspace_id) as Promise<Access[]>]);if(!row)throw new AppError('Workspace not found.',404);
 const data=normalizeWorkspace(JSON.parse(row.data));
 return {workspaceId:access.workspace_id,revision:row.revision,data,access,user,members:accessMembers,auditHead:data.audit[0]?.id};
}
export {fullAccess,projectAccess,canCollection,fileAccess,governanceAccess} from '@/lib/access';
import {projectWorkspace} from '@/lib/access';
export function checkRevision(s:Session,revision:unknown){
 if(revision!==recordRevision(s.data,s.revision))throw new AppError('Your records have changed in another session. Refresh and try again.',409);
}
export function visible(s:Session){
 const result=projectWorkspace(s);
 result.revision=recordRevision(s.data,s.revision);
 result.permissions.mailConfigured=mailConfigured();
 if(result.permissions.admin){
  const jobs=s.data.mailOutbox.filter(j=>j.kind==='update');
  Object.assign(result.permissions,{updateMail:{
   enabled:updatesConfigured()&&s.data.mode==='live',
   testTo:testRecipient(s),
   pendingRequests:s.data.mailOutbox.filter(j=>j.kind!=='update'&&['Queued','Sending'].includes(j.status)).length,
   queued:jobs.filter(j=>j.status==='Queued'||j.status==='Sending').length,
   accepted:jobs.filter(j=>j.status==='Sent').length,
   attention:jobs.filter(j=>j.status==='Needs attention').length
  }});
 }
 return result;
}
export async function save(s:Session,operationId:string){
 const stored=s.data as WorkspaceData & {operations?:string[]};
 const seen=stored.operations||[];
 const event=s.data.audit[0];
 // Shared by browser, MCP, evidence, exports and resolution mutations.
 // A saved signature has no new shared event. Never replay the previous event.
 if(event&&event.id!==s.auditHead&&!seen.includes(operationId)&&updatesConfigured()&&s.data.mode==='live'){
  const directory=s.access.role==='External signatory'?await members(s.workspaceId):s.members;
  queueUpdates(s.data,directory,s.user.email,event);
 }
 stored.operations=[...seen.slice(-199),operationId];
 const saved=await saveWorkspace(s.workspaceId,s.revision,s.data);
 if(!saved)throw new AppError('Another change was saved first. Your view has been refreshed; please try the action again.',409);
 s.revision++;
 s.auditHead=event?.id;
}
export function checkOrigin(request:Request){if(!sameOrigin(request))throw new AppError('This request must come from your workspace.',403)}
export function responseError(e:unknown){if(e instanceof AppError)return Response.json({error:e.message},{status:e.status});console.error('Workspace request failed',e);return Response.json({error:'The change could not be saved. Please try again.'},{status:500})}
