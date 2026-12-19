import {createServerClient, type SetAllCookies} from '@supabase/ssr';
import {cookies} from 'next/headers';
import {runtimeConfig} from './config.mjs';
import {membership} from './records.mjs';
import {rpc} from './supabase-admin.mjs';
import {browserSession, cookieLifetime, recentEmailProof, signInIntent, workspaceDestination} from './sign-in';

function clientWithCookies(jar: Awaited<ReturnType<typeof cookies>>, setAll: SetAllCookies) {
  return createServerClient(process.env.SUPABASE_URL!,process.env.SUPABASE_PUBLISHABLE_KEY!,{
    cookieOptions: privateCookie(),
    cookies: { getAll: () => jar.getAll(), setAll },
  });
}

export async function authClient(remember?: boolean) {
  const jar = await cookies();
  const persistent = remember ?? (jar.get(browserSession)?.value !== '1');
  return clientWithCookies(jar, values => {
    try {
      for (const {name, value, options} of values) jar.set(name, value, cookieLifetime(options, persistent));
    } catch { /* The proxy refreshes cookies before rendering Server Components. */ }
  });
}

export async function sendEmailLink(email: string, remember: boolean) {
  // Supabase writes a new PKCE verifier before it knows whether it can send.
  // Commit these cookies only on success so a failed resend leaves the first link usable.
  const jar = await cookies();
  const pending: Parameters<SetAllCookies>[0] = [];
  const client = clientWithCookies(jar, values => { pending.push(...values); });
  const {error} = await client.auth.signInWithOtp({
    email, options: {shouldCreateUser: true, emailRedirectTo: runtimeConfig().origin + '/auth/callback'},
  });
  if (!error) {
    for (const {name, value, options} of pending) jar.set(name, value, cookieLifetime(options, remember));
  }
  return error;
}

export async function allowedEmail(email:string) {
  const member = await membership(email);
  return member ? member.role !== 'Disabled' : email === runtimeConfig().ownerEmail;
}

export async function verifiedAccount(client: Awaited<ReturnType<typeof authClient>>) {
  // getUser verifies the token with Auth and catches deleted/banned users.
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user?.email||!user.email_confirmed_at||user.is_anonymous)return null;
  const email=user.email.trim().toLowerCase();
  if(!await allowedEmail(email))return null;
  const {data:claims,error:claimError}=await client.auth.getClaims();
  if(claimError||!claims?.claims.session_id||claims.claims.sub!==user.id)return null;
  if(!await rpc('ops_session_active',{p_session_id:claims.claims.session_id,p_user_id:user.id}))return null;
  if(!await rpc('ops_bind_identity',{p_email:email,p_user_id:user.id}))return null;
  // Display metadata is never used for authorization.
  const name=String(user.user_metadata?.full_name||email).slice(0,200);
  return {
    user: {userId:user.id,email,displayName:name,fullName:name},
    emailVerifiedRecently: recentEmailProof(claims.claims.amr),
  };
}

export async function supabaseUser() {
  return (await verifiedAccount(await authClient()))?.user ?? null;
}

export function authRedirect(path: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: runtimeConfig().origin + path, 'Cache-Control': 'private, no-store' },
  });
}

export function privateCookie() {
  return { path: '/', secure: runtimeConfig().secure, httpOnly: true, sameSite: 'lax' as const };
}

export async function finishSignIn(remember: boolean, setup = false) {
  const jar = await cookies();
  const options = privateCookie();
  const destination = workspaceDestination(jar.get('ops_return_to')?.value);
  jar.set(browserSession, remember ? '' : '1', remember ? { ...options, maxAge: 0 } : options);
  jar.set(signInIntent, '', { ...options, maxAge: 0 });
  jar.set('ops_return_to', '', { ...options, maxAge: 0 });
  return authRedirect(setup ? '/account/password' : destination);
}
