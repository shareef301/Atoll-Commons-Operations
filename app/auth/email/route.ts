import { cookies } from 'next/headers';
import { allowedEmail, privateCookie, sendEmailLink } from '@/server/supabase-auth';
import {
  emailFormValue, emailRetryCookie, emailSendLimited, emailWaitRemaining, emailWaitSeconds, signInIntent,
} from '@/server/sign-in';
import { sameOrigin } from '@/server/sessions.mjs';
import { boundedRequest } from '@/server/http';

export const dynamic = 'force-dynamic';
const noStore = { 'Cache-Control': 'private, no-store' };

function waitResponse(seconds: number, message: string) {
  return Response.json({ error: message, retryAfter: seconds }, {
    status: 429, headers: { ...noStore, 'Retry-After': String(seconds) },
  });
}

export async function POST(request: Request) {
  if (process.env.AUTH_MODE !== 'supabase') return new Response('Not found', { status: 404 });
  if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });

  let form: FormData;
  try {
    form = await (await boundedRequest(request, 4096)).formData();
  } catch {
    return Response.json({ error: 'Check your email address and try again.' }, { status: 400, headers: noStore });
  }
  const email = emailFormValue(form);
  if (!email) return Response.json({ error: 'Enter a valid email address.' }, { status: 400, headers: noStore });

  const jar = await cookies();
  const remaining = emailWaitRemaining(jar.get(emailRetryCookie)?.value);
  if (remaining) return waitResponse(remaining,
    'A link was requested recently. Check your inbox and junk folder. Open the newest link on this device in this browser.');

  const pauseResends = () => jar.set(emailRetryCookie, String(Date.now() + emailWaitSeconds * 1000),
    { ...privateCookie(), maxAge: emailWaitSeconds });
  const remember = form.get('remember') === 'yes';
  const setup = form.get('purpose') === 'password';
  const unavailable = () => Response.json({
    error: 'We couldn’t request a new email. If you already received a link, open it in this browser. Otherwise try again later.',
  }, { status: 503, headers: noStore });

  try {
    if (await allowedEmail(email)) {
      const error = await sendEmailLink(email, remember);
      if (error) {
        // Record a diagnostic without logging the email, tokens or provider message.
        const code = error.code && /^[a-z_]{1,64}$/.test(error.code) ? error.code : 'unknown';
        console.warn('Sign-in email request failed', error.status, code);
        if (!emailSendLimited(error)) return unavailable();
        pauseResends();
        return waitResponse(emailWaitSeconds,
          'The email service is limiting requests. Check your inbox and junk folder for the latest link. If no email arrives, wait before trying again.');
      }
      const intent = (setup ? 'setup' : 'login') + (remember ? '-remember' : '-session');
      jar.set(signInIntent, intent, { ...privateCookie(), maxAge: 3600 });
    }
    // Keep the public response and resend delay the same for unlisted addresses.
    pauseResends();
    return Response.json({
      message: 'If this email has workspace access, check your inbox and junk folder. Open the newest link on this device in this browser.',
      retryAfter: emailWaitSeconds,
    }, { headers: noStore });
  } catch {
    return unavailable();
  }
}
