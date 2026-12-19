import {boundedRequest} from '@/server/http';
import {checkOrigin,responseError,AppError} from '@/db/store';
import {externalSigning,signResolution,declineSigning} from '@/server/resolutions';
export const dynamic='force-dynamic';

const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};

// Signing by personal email link, for signatories without a workspace login.
// The link itself is the credential; every rule is the same as in-app signing.
export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 try{
  checkOrigin(request);
  const {s,r}=await externalSigning((await params).token);
  let c:any;try{c=await (await boundedRequest(request,600000)).json()}catch(e){if(e instanceof AppError)throw e;throw new AppError('Enter a valid request.')}
  if(typeof c?.operationId!=='string'||c.operationId.length>100)throw new AppError('Missing operation reference.');
  if((s.data as any).operations?.includes(c.operationId))return Response.json({message:'This is already saved.'},{headers});
  let result;
  if(c.action==='sign'){
   const ip=(request.headers.get('x-forwarded-for')||'').split(',')[0].trim().slice(0,64)||'not reported';
   result=await signResolution(s,r.id,c,{ip,userAgent:request.headers.get('user-agent')||'',channel:'email link'},c.operationId);
  }
  else if(c.action==='decline')result=await declineSigning(s,r.id,c.reason,c.operationId);
  else throw new AppError('Choose an action.');
  return Response.json(result,{headers});
 }catch(e){const response=responseError(e);for(const [k,v] of Object.entries(headers))response.headers.set(k,v);return response;}
}
