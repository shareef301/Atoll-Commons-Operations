import {save,AppError,fileAccess,type Session} from '@/db/store';
import {applyCommand,type Actor} from '@/lib/domain';
import {mailConfigured} from '@/server/mail-config.mjs';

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
