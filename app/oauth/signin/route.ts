import {runtimeConfig} from '@/server/config.mjs';
import {canonicalAuthorizeQuery,mcpEnabled} from '@/server/oauth';
export const dynamic='force-dynamic';
// Remember the consent request, then use the normal sign-in (password, email link, Microsoft…).
export function GET(request:Request){
 if(!mcpEnabled())return new Response('Not found',{status:404});
 const query=canonicalAuthorizeQuery(Object.fromEntries(new URL(request.url).searchParams));
 const config=runtimeConfig(),path='/oauth/authorize?'+query;
 const headers=new Headers({'Cache-Control':'no-store',Location:config.origin+'/signin'});
 headers.append('Set-Cookie','ops_return_to='+encodeURIComponent(path)+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800'+(config.secure?'; Secure':''));
 return new Response(null,{status:303,headers});
}
