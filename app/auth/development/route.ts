import { runtimeConfig } from '@/server/config.mjs';
import { sameOrigin, registerIdentity, createSession, authCookie } from '@/server/sessions.mjs';
import { workspaceDestination } from '@/server/sign-in';
export async function POST(request:Request) {
  if (process.env.NODE_ENV === 'production' || process.env.AUTH_MODE !== 'development') return new Response('Not found',{status:404});
  if (!sameOrigin(request)) return new Response('Forbidden',{status:403});
  const email = runtimeConfig().ownerEmail;
  const id = registerIdentity({issuer:'local-development',subject:email,email,name:'Local owner',verified:true});
  const returnTo=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('ops_return_to='))?.slice(14);
  const headers=new Headers({Location:runtimeConfig().origin+workspaceDestination(returnTo),'Cache-Control':'no-store'});
  headers.append('Set-Cookie',authCookie(createSession(id)));headers.append('Set-Cookie','ops_return_to=; Path=/; Max-Age=0');
  return new Response(null,{status:303,headers});
}
