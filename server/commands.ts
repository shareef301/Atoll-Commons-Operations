import {save,AppError,fileAccess,type Session} from '@/db/store';
import {applyCommand,type Actor} from '@/lib/domain';
import {mailConfigured,updatesConfigured} from '@/server/mail-config.mjs';
import {prepareAttention} from '@/server/notifications';
import {telegramEnabled,linkFor} from '@/server/telegram';

export const signerDirectory=(s:Session)=>s.members.map(m=>({email:m.email,name:m.name,role:m.role}));

export function actorFor(s:Session,via?:string):Actor{
 return {
  name:s.user.displayName+(via?' (via '+via+')':''),
  email:s.user.email,role:s.access.role,governance:!!s.access.governance,
  projects:JSON.parse(s.access.projects),mailConfigured:mailConfigured(),signerDirectory:signerDirectory(s),
 };
}

/**
 * The single path for ordinary record commands, shared by the web app and the
 * MCP server. Every rule lives in applyCommand; owner-only administration
 * (workspace switching, access assignment) is handled separately by its route.
 */
export async function runWorkspaceCommand(s:Session,c:any,operationId:string,via?:string){
 if(['mode_switch','member_access'].includes(c?.type))throw new AppError('This administrative action is only available in the workspace settings.',403);
 const evidenceId=c?.fileId||c?.values?.fileId;
 if(evidenceId){const evidence=s.data.files.find(f=>f.id===evidenceId);if(!evidence||!fileAccess(s,evidence))throw new AppError('Evidence is outside your authorized scope.',403);}
 let result;
 try{result=applyCommand(s.data,c,actorFor(s,via))}
 catch(e){throw new AppError(e instanceof Error?e.message:'This action is invalid.')}
 await save(s,operationId);
 return result;
}

/** Asks named workspace users to look at one record, by email and (if they turned it on) Telegram. */
export async function requestAttention(s:Session,recordId:string,people:string[],operationId:string,via?:string){
 let prepared;
 try{prepared=prepareAttention(s,String(recordId||''),people,via)}
 catch(e){throw new AppError(e instanceof Error?e.message:'This request is invalid.',(e as {status?:number}).status||400)}
 s.data.audit.unshift(prepared.event);
 await save(s,operationId);
 const live=s.data.mode==='live',email=live&&updatesConfigured(),telegram=live&&telegramEnabled();
 const notified=prepared.notified.map(n=>({...n,channels:[...(email?['email']:[]),...(telegram&&linkFor(s.data,n.email)?.status==='Active'?['telegram']:[])]}));
 const message=!live?'Recorded. This is the sample workspace, so no messages were sent.':notified.some(n=>n.channels.length)?'Notified '+notified.map(n=>n.name+(n.channels.length?' ('+n.channels.join(' and ')+')':' (no channel set up)')).join(', ')+'.':'Recorded, but email updates and Telegram are not set up, so nothing was sent.';
 return {message,notified,skipped:prepared.skipped};
}
