import {boundedRequest} from '@/server/http';
import {session,visible,checkOrigin,checkRevision,responseError,AppError} from '@/db/store';
import {sendResolution,signResolution,declineSigning,resendRequest,replaceSigner} from '@/server/resolutions';
export const dynamic='force-dynamic';

// Sending and signing need storage and PDF work, so they have their own route.
// Drafting, voiding and letterheads use the ordinary /api/workspace commands.
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
 try{
  checkOrigin(request);const s=await session();const {id}=await params;
  let c:any;try{c=await (await boundedRequest(request,600000)).json()}catch(e){if(e instanceof AppError)throw e;throw new AppError('Enter a valid request.')}
  if(typeof c?.operationId!=='string'||c.operationId.length>100)throw new AppError('Missing operation reference.');
  if((s.data as any).operations?.includes(c.operationId))return Response.json({...visible(s),message:'This change is already saved.'});
  checkRevision(s,c.revision);
  let result;
  if(c.action==='send')result=await sendResolution(s,id,c.operationId);
  else if(c.action==='sign'){
   // Behind Railway's proxy the first forwarded address is the client as reported by the proxy.
   const ip=(request.headers.get('x-forwarded-for')||'').split(',')[0].trim().slice(0,64)||'not reported';
   result=await signResolution(s,id,c,{ip,userAgent:request.headers.get('user-agent')||'',channel:'workspace login'},c.operationId);
  }
  else if(c.action==='decline')result=await declineSigning(s,id,c.reason,c.operationId);
  else if(c.action==='resend')result=await resendRequest(s,id,c.signerId,c.operationId);
  else if(c.action==='replace')result=await replaceSigner(s,id,c,c.operationId);
  else throw new AppError('Choose an action.');
  return Response.json({...visible(s),...result});
 }catch(e){return responseError(e)}
}
