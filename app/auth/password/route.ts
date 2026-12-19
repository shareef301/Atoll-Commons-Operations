import { boundedRequest } from '@/server/http';
import { beginPasswordAttempt } from '@/server/password-attempts';
import { sameOrigin } from '@/server/sessions.mjs';
import { emailFormValue, emailLoginCode } from '@/server/sign-in';
import {
  allowedEmail, authClient, authRedirect, finishSignIn, verifiedAccount,
} from '@/server/supabase-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (process.env.AUTH_MODE !== 'supabase') return new Response('Not found', { status: 404 });
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });
  const rejected = () => authRedirect('/signin?error=credentials');
  try {
    const form = await (await boundedRequest(request, 4096)).formData();
    const email = emailFormValue(form);
    const password = form.get('password');
    if (!email || typeof password !== 'string' || !password) return rejected();
    const clearAttempts = beginPasswordAttempt(email);
    if (!clearAttempts) return authRedirect('/signin?error=wait');
    if (!await allowedEmail(email)) return rejected();
    const remember = form.get('remember') === 'yes';
    const client = await authClient(remember);
    const token = emailLoginCode(password);
    const { data, error } = token
      ? await client.auth.verifyOtp({ email, token, type: 'email' })
      : await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) return rejected();
    const account = await verifiedAccount(client);
    if (account?.user.email !== email) {
      await client.auth.signOut({ scope: 'local' });
      return rejected();
    }
    clearAttempts();
    return await finishSignIn(remember);
  } catch {
    return authRedirect('/signin?error=signin');
  }
}
