import {OAuthError,mcpEnabled} from './oauth';
import {boundedRequest} from './http';

const headers={'Cache-Control':'no-store','Pragma':'no-cache'};
export const oauthJson=(body:unknown,status=200,extra:Record<string,string>={})=>Response.json(body,{status,headers:{...headers,...extra}});
export const notFound=()=>new Response('Not found',{status:404,headers});
/** Public discovery documents may be read by browser-based MCP clients. */
export const discovery=(body:unknown)=>mcpEnabled()?Response.json(body,{headers:{'Cache-Control':'public, max-age=300','Access-Control-Allow-Origin':'*'}}):notFound();
export function oauthFailure(error:unknown){
 if(error instanceof OAuthError)return oauthJson({error:error.code,error_description:error.message},error.status,error.status===401?{'WWW-Authenticate':'Basic realm="oauth"'}:{});
 if(error instanceof Error&&error.name==='AppError'&&(error as any).status===413)return oauthJson({error:'invalid_request',error_description:'Request too large.'},413);
 console.error('OAuth request failed',error);
 return oauthJson({error:'server_error',error_description:'The request could not be completed.'},500);
}
/** Token and revocation requests are form-encoded (RFC 6749); JSON is accepted for lenient clients. */
export async function oauthForm(request:Request){
 const bounded=await boundedRequest(request,20000);
 if((request.headers.get('content-type')||'').includes('application/json')){
  const body=await bounded.json().catch(()=>({}));
  return new URLSearchParams(Object.entries(body??{}).filter(([,v])=>typeof v==='string') as [string,string][]);
 }
 return new URLSearchParams(await bounded.text());
}
export const clientIp=(request:Request)=>(request.headers.get('x-forwarded-for')||'').split(',')[0].trim().slice(0,64)||'unknown';
