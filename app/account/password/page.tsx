import { CircleCheck, KeyRound } from 'lucide-react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { authClient, verifiedAccount } from '@/server/supabase-auth';
import { PasswordField, SignInForm } from '@/app/signin/email-form';

export const dynamic = 'force-dynamic';

function passwordError(error: string) {
  switch (error) {
    case 'verify': return 'Please verify your email again before setting a password.';
    case 'short': return 'Use at least 15 characters.';
    case 'long': return 'Choose a shorter password. The limit is 72 bytes.';
    case 'mismatch': return 'The passwords didn’t match. Enter them again.';
    case 'same': return 'That’s already your password. Choose a different one.';
    case 'weak': return 'Choose a stronger password. Try the one suggested by your password manager.';
    default: return 'Couldn’t save your password. Try a new verification link.';
  }
}

export default async function AccountPassword({ searchParams }: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  if (process.env.AUTH_MODE !== 'supabase') notFound();
  const account = await verifiedAccount(await authClient());
  const { error, saved } = await searchParams;
  const complete = account && saved === '1';
  const verified = account?.emailVerifiedRecently && error !== 'verify';
  return <main className="signin-page"><section className="signin-card">
    <span className="brand-symbol">{complete ? <CircleCheck size={26} /> : <KeyRound size={26} />}</span>
    <p className="eyebrow">ATOLL COMMONS · OPERATIONS</p>
    <h1>{complete ? 'Password saved' : verified ? 'Choose a password' : 'Set or reset password'}</h1>
    {error && <p role="alert" className="form-error">{passwordError(error)}</p>}
    {complete ? <>
      <p className="subtitle">Save your login in Apple Passwords when Safari asks. Next time you can use AutoFill with Touch ID on a supported device.</p>
      <Link prefetch={false} className="button primary" href="/">Open workspace</Link>
    </> : <>
      {verified ? <>
        <p className="subtitle">Use at least 15 characters. You can let Apple Passwords suggest and save a strong password.</p>
        <form className="signin-email" method="post" action="/auth/set-password">
          <label htmlFor="account-email">Email address</label>
          <input id="account-email" name="email" type="email" autoComplete="username" value={account.user.email} readOnly />
          <label htmlFor="password">New password</label>
          <PasswordField create />
          <label htmlFor="confirm">Confirm new password</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={15} required />
          <button className="button primary" type="submit">Save password</button>
        </form>
      </> : <>
        <p className="subtitle">Open the link in this browser to verify your email. Then choose a password for your existing account.</p>
        <SignInForm setup email={account?.user.email} />
      </>}
      <Link prefetch={false} className="signin-action" href={account ? '/' : '/signin'}>{account ? 'Back to workspace' : 'Back to sign in'}</Link>
    </>}
  </section></main>;
}
