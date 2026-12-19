import {revokeToken,mcpEnabled} from '@/server/oauth';
import {oauthFailure,oauthForm,notFound} from '@/server/oauth-http';
export const dynamic='force-dynamic';
// RFC 7009: unknown tokens are not an error.
export async function POST(request:Request){
 if(!mcpEnabled())return notFound();
 try{await revokeToken(await oauthForm(request),request.headers.get('authorization'));return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}})}
 catch(e){return oauthFailure(e)}
}
