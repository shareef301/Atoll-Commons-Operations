import {readCommand} from '@/server/http';
import {session,visible,checkOrigin,checkRevision,responseError,AppError} from '@/db/store';
import {runWorkspaceCommand} from '@/server/commands';
import {switchWorkspaceMode,assignMemberAccess} from '@/server/admin';
import {testRecipient} from '@/server/mail-config.mjs';
import {sendOwnerTest} from '@/server/mail-worker.mjs';
export const dynamic='force-dynamic';
export async function GET(){try{const s=await session();return Response.json(visible(s),{headers:{'Cache-Control':'no-store'}})}catch(e){return responseError(e)}}
export async function POST(request:Request){try{checkOrigin(request);const s=await session();const c=await readCommand(request) as any;
 if(JSON.stringify(c).length>100000)throw new AppError('This record is too large. Upload long documents as files.');
 if(typeof c.operationId!=='string'||c.operationId.length>100)throw new AppError('Missing operation reference.');
 if((s.data as any).operations?.includes(c.operationId))return Response.json({...visible(s),message:'This change is already saved.'});
 checkRevision(s,c.revision);
 if(c.type==='owner_mail_test'){
  if(!testRecipient(s))throw new AppError('The owner email test is unavailable.',403);
  if(Object.keys(c).some(k=>!['type','operationId','revision'].includes(k)))throw new AppError('The test uses only the configured reply mailbox.');
  try{await sendOwnerTest(s)}catch{throw new AppError('Acceptance is unconfirmed. Check Resend before trying again.',502)}
  return Response.json({...visible(s),message:'Resend accepted the owner test. Check the mailbox for delivery.'});
 }
 if(c.type==='mode_switch'){
  const message=await switchWorkspaceMode(s,c.mode);
  return Response.json({...visible(await session()),message});
 }
 if(c.type==='member_access'){
  const message=await assignMemberAccess(s,c.values,c.operationId);
  return Response.json({...visible(await session()),message});
 }
 const result=await runWorkspaceCommand(s,c,c.operationId);return Response.json({...visible(s),...result});
 }catch(e){return responseError(e)}}
