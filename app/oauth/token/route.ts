import {exchangeToken,mcpEnabled} from '@/server/oauth';
import {oauthJson,oauthFailure,oauthForm,notFound} from '@/server/oauth-http';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 if(!mcpEnabled())return notFound();
 try{return oauthJson(await exchangeToken(await oauthForm(request),request.headers.get('authorization')))}
 catch(e){return oauthFailure(e)}
}
