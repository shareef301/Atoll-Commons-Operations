import {getUser} from '@/app/auth';
import {sameOrigin} from '@/server/sessions.mjs';
import {runtimeConfig} from '@/server/config.mjs';
import {mcpEnabled,disconnect} from '@/server/oauth';
export const dynamic='force-dynamic';
// A person can disconnect only their own grants.
export async function POST(request:Request){
 if(!mcpEnabled())return new Response('Not found',{status:404});
 if(!sameOrigin(request))return new Response('Forbidden',{status:403});
 const user=await getUser();if(!user)return new Response('Sign in first',{status:401});
 const value=(await request.formData()).get('clientId');const clientId=typeof value==='string'?value:'';
 if(/^aco_client_[0-9a-f-]{36}$/.test(clientId))await disconnect(user.email,clientId);
 return new Response(null,{status:303,headers:{Location:runtimeConfig().origin+'/account/connections?removed=1','Cache-Control':'no-store'}});
}
