import {getUser} from '@/app/auth';
import {sameOrigin} from '@/server/sessions.mjs';
import {membership} from '@/server/records.mjs';
import {boundedRequest} from '@/server/http';
import {mcpEnabled,validateAuthorizeRequest,issueCode,redirectWith} from '@/server/oauth';
export const dynamic='force-dynamic';
const go=(location:string)=>new Response(null,{status:303,headers:{Location:location,'Cache-Control':'no-store'}});
export async function POST(request:Request){
 if(!mcpEnabled())return new Response('Not found',{status:404});
 // Consent must be given on our own page (same-origin form; framing is denied site-wide).
 if(!sameOrigin(request))return new Response('Forbidden',{status:403});
 const user=await getUser();if(!user)return new Response('Sign in first',{status:401});
 const form=await (await boundedRequest(request,20000)).formData();
 const params=Object.fromEntries([...form.entries()].map(([k,v])=>[k,typeof v==='string'?v:'']));
 let req;
 try{req=await validateAuthorizeRequest(params)}
 catch(e){const back=(e as {redirect?:string}).redirect;return back?go(back):new Response('Invalid connection request',{status:400});}
 const access=await membership(user.email.toLowerCase());
 if(!access||access.role==='Disabled')return go(redirectWith(req.redirectUri,{error:'access_denied',error_description:'No workspace access.',state:req.state}));
 if(params.decision!=='allow')return go(redirectWith(req.redirectUri,{error:'access_denied',error_description:'The person declined.',state:req.state}));
 const scopes=req.scopes.filter(s=>s!=='ops.write'||params.write==='on');
 return go(await issueCode(req,user,scopes));
}
