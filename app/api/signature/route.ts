import {boundedRequest} from '@/server/http';
import {session,visible,checkOrigin,responseError,AppError} from '@/db/store';
import {saveSignature,forgetSignature,savedSignatureImage} from '@/server/resolutions';
export const dynamic='force-dynamic';

// The signed-in user's own saved signature: preview, save/replace, remove.
export async function GET(){
 try{
  const s=await session();const bytes=await savedSignatureImage(s);
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){return responseError(e)}
}
export async function POST(request:Request){
 try{
  checkOrigin(request);const s=await session();
  let c:any;try{c=await (await boundedRequest(request,600000)).json()}catch(e){if(e instanceof AppError)throw e;throw new AppError('Enter a valid request.')}
  if(typeof c?.operationId!=='string'||c.operationId.length>100)throw new AppError('Missing operation reference.');
  if((s.data as any).operations?.includes(c.operationId))return Response.json({...visible(s),message:'This change is already saved.'});
  if(c.revision!==s.revision)throw new AppError('Your records have changed in another session. Refresh and try again.',409);
  const result=c.action==='forget'?await forgetSignature(s,c.operationId):c.action==='save'?await saveSignature(s,c,c.operationId):(()=>{throw new AppError('Choose an action.')})();
  return Response.json({...visible(s),...result});
 }catch(e){return responseError(e)}
}
