import { boundedRequest } from '@/server/http';
import { sameOrigin } from '@/server/sessions.mjs';
import { emailFormValue, passwordIssue } from '@/server/sign-in';
import { authClient, authRedirect, verifiedAccount } from '@/server/supabase-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (process.env.AUTH_MODE !== 'supabase') return new Response('Not found', { status: 404 });
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });
  const failure = (code: string) => authRedirect('/account/password?error=' + code);
  try {
    const form = await (await boundedRequest(request, 4096)).formData();
    const client = await authClient();
    const account = await verifiedAccount(client);
    if (!account?.emailVerifiedRecently || emailFormValue(form) !== account.user.email) {
      return failure('verify');
    }
    const password = form.get('password');
    const issue = passwordIssue(password, form.get('confirm'));
    if (issue || typeof password !== 'string') return failure(issue ?? 'invalid');
    // Update only the account behind this verified session, never an admin-selected user.
    const { error } = await client.auth.updateUser({ password });
    if (error) {
      if (error.code === 'weak_password') return failure('weak');
      if (error.code === 'same_password') return failure('same');
      return failure('failed');
    }
    return authRedirect('/account/password?saved=1');
  } catch {
    return failure('failed');
  }
}
