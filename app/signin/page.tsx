import { LockKeyhole } from 'lucide-react';
import { redirect } from 'next/navigation';
import { getUser } from '../auth';
import { runtimeConfig } from '@/server/config.mjs';
import { microsoftEnabled } from '@/server/microsoft';
import { SignInForm } from './email-form';

export const dynamic = 'force-dynamic';

function signInError(error: string) {
  switch (error) {
    case 'access': return 'This account does not have workspace access. Ask your administrator for access.';
    case 'microsoft': return 'Microsoft sign-in didn’t finish. Try again with your Atoll Commons work account, or choose another sign-in method.';
    case 'credentials': return 'We couldn’t sign you in. Check your email and password or use an email link.';
    case 'wait': return 'Too many attempts. Wait a minute or use an email link.';
    default: return 'Sign-in could not be completed. Please try again.';
  }
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{error?: string}> }) {
  if (await getUser()) redirect('/');
  const { error } = await searchParams;
  const local = !runtimeConfig().production && process.env.AUTH_MODE === 'development';
  const supabase = process.env.AUTH_MODE === 'supabase';
  return <main className="signin-page"><section className="signin-card">
    <img className="organization-logo" src="/atoll-commons-logo.svg" alt="Atoll Commons" width="312" height="72" />
    <h1>Operations</h1>
    <p className="subtitle">Sign in to your organization’s workspace.</p>
    {error && <p className="form-error" role="alert">{signInError(error)}</p>}
    {local ? <form action="/auth/development" method="post">
      <button className="button primary" type="submit">Open local preview</button>
      <p className="metadata">Local development only · sample workspace</p>
    </form> : supabase ? <>
      <SignInForm microsoft={await microsoftEnabled()} />
      {process.env.SUPABASE_GOOGLE_ENABLED === 'true' &&
        <form action="/auth/google"><button className="button secondary" type="submit">Continue with Google</button></form>}
    </> : <form action="/auth/google"><button className="button primary" type="submit">Continue with Google</button></form>}
    <p className="signin-note"><LockKeyhole size={16} /> Access is limited to authorized people.</p>
  </section></main>;
}
