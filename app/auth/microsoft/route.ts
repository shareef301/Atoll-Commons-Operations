import { cookies } from 'next/headers';
import { runtimeConfig } from '@/server/config.mjs';
import { boundedRequest } from '@/server/http';
import { microsoftEnabled, microsoftOAuth } from '@/server/microsoft';
import { sameOrigin } from '@/server/sessions.mjs';
import { signInIntent } from '@/server/sign-in';
import { authClient, authRedirect, privateCookie } from '@/server/supabase-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (process.env.AUTH_MODE !== 'supabase') return new Response('Not found', { status: 404 });
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });
  const unavailable = () => authRedirect('/signin?error=microsoft');
  if (!await microsoftEnabled()) return unavailable();

  try {
    const form = await (await boundedRequest(request, 1024)).formData();
    const remember = form.get('remember') === 'yes';
    const client = await authClient(remember);
    const { data, error } = await client.auth.signInWithOAuth(microsoftOAuth(runtimeConfig().origin));
    if (error || !data.url) return unavailable();

    // The shared callback must honor this choice even after a previous email setup attempt.
    const jar = await cookies();
    jar.set(signInIntent, remember ? 'microsoft-remember' : 'microsoft-session',
      { ...privateCookie(), maxAge: 3600 });
    return new Response(null, {
      status: 303,
      headers: { Location: data.url, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
    });
  } catch {
    return unavailable();
  }
}
