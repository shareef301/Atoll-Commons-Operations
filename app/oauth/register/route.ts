import {registerClient,mcpEnabled,OAuthError} from '@/server/oauth';
import {boundedRequest} from '@/server/http';
import {oauthJson,oauthFailure,notFound,clientIp} from '@/server/oauth-http';
export const dynamic='force-dynamic';
// RFC 7591 dynamic client registration, used by ChatGPT when a connector is added.
export async function POST(request:Request){
 if(!mcpEnabled())return notFound();
 try{
  const body=await (await boundedRequest(request,20000)).json().catch(()=>{throw new OAuthError('invalid_client_metadata','Send the registration as JSON.')});
  return oauthJson(await registerClient(body,clientIp(request)),201);
 }catch(e){return oauthFailure(e)}
}
