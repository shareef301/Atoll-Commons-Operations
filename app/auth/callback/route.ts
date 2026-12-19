import * as oidc from 'openid-client';
import { googleConfig } from '@/server/google.mjs';
import { database } from '@/server/storage.mjs';
import { runtimeConfig } from '@/server/config.mjs';
import { authCookie, cookieValue, tokenHash, registerIdentity, createSession, revokeSession } from '@/server/sessions.mjs';
import {cookies} from 'next/headers';
import {authClient,authRedirect,finishSignIn,verifiedAccount} from '@/server/supabase-auth';
import {signInIntent} from '@/server/sign-in';
export const dynamic = 'force-dynamic';
export async function GET(request:Request) {
  if(process.env.AUTH_MODE==='supabase'){
    const intent=(await cookies()).get(signInIntent)?.value;
    const microsoft=intent === 'microsoft-session' || intent === 'microsoft-remember';
    const remember=intent !== 'login-session' && intent !== 'setup-session' && intent !== 'microsoft-session';
    const client=await authClient(remember);
    const code=new URL(request.url).searchParams.get('code');
    if(!code || (await client.auth.exchangeCodeForSession(code)).error) {
      return authRedirect(microsoft ? '/signin?error=microsoft' : '/signin?error=signin');
    }
    if(!await verifiedAccount(client)){
      await client.auth.signOut({scope:'local'});
      return authRedirect('/signin?error=access');
    }
    return finishSignIn(remember, intent === 'setup-session' || intent === 'setup-remember');
  }
  const headers = new Headers({'Cache-Control':'no-store'});
  headers.append('Set-Cookie',authCookie('','flow',0));
  try {
    const token = cookieValue(request.headers,'flow');
    if (!token) throw new Error('Missing sign-in flow.');
    const flow = database().connection.prepare('DELETE FROM auth_flows WHERE token_hash = ? AND expires_at > ? RETURNING *').get(tokenHash(token),Date.now());
    if (!flow) throw new Error('Sign-in expired.');
    // Use the configured public origin, not forwarded host/protocol headers.
    const callback = new URL('/auth/callback',runtimeConfig().origin);
    callback.search = new URL(request.url).search;
    const tokens = await oidc.authorizationCodeGrant(await googleConfig(), callback, {pkceCodeVerifier:String(flow.verifier),expectedState:String(flow.state),expectedNonce:String(flow.nonce),idTokenExpected:true});
    const claims = tokens.claims();
    if (!claims) throw new Error('Missing verified identity.');
    let id;
    try { id = registerIdentity({issuer:'https://accounts.google.com',subject:claims.sub,email:claims.email,name:claims.name,verified:claims.email_verified}); }
    catch { headers.set('Location',runtimeConfig().origin+'/signin?error=access'); return new Response(null,{status:303,headers}); }
    revokeSession(request.headers);
    headers.append('Set-Cookie',authCookie(createSession(id)));
    headers.set('Location',runtimeConfig().origin+'/');
  } catch { headers.set('Location',runtimeConfig().origin+'/signin?error=signin'); }
  return new Response(null,{status:303,headers});
}
