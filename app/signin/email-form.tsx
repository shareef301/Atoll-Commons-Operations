'use client';

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Eye, EyeOff, KeyRound, Mail } from 'lucide-react';
import Link from 'next/link';

export function PasswordField({ create = false }: { create?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <div className="password-input">
    <input id="password" name="password" type={visible ? 'text' : 'password'}
      autoComplete={create ? 'new-password' : 'current-password'}
      minLength={create ? 15 : undefined} required />
    <button className="icon-button" type="button" aria-label={visible ? 'Hide password' : 'Show password'}
      onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
    </button>
  </div>;
}

export function SignInForm({ setup = false, email, microsoft = false }: {
  setup?: boolean; email?: string; microsoft?: boolean;
}) {
  const [link, setLink] = useState(setup);
  const [remember, setRemember] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const sending = useRef(false);

  useEffect(() => {
    if (!waitSeconds) return;
    // Browsers can suspend timers when users switch to their email app.
    const end = Date.now() + waitSeconds * 1000;
    const timer = setTimeout(() => {
      const remaining = Math.ceil((end - Date.now()) / 1000);
      setWaitSeconds(Math.max(0, Math.min(remaining, waitSeconds - 1)));
    }, 1000);
    return () => clearTimeout(timer);
  }, [waitSeconds]);

  function chooseMode(useLink: boolean) {
    setLink(useLink);
    setError('');
  }

  async function sendLink(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || waitSeconds) return;
    sending.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/auth/email', { method: 'POST', body: new FormData(event.currentTarget) });
      const result = await response.json();
      if (!response.ok && response.status !== 429) {
        setError(result.error || 'Couldn’t request an email. Please try again later.');
        return;
      }
      if (Number.isInteger(result.retryAfter) && result.retryAfter > 0) setWaitSeconds(result.retryAfter);
      setMessage(result.message ?? result.error);
    } catch {
      setError('We couldn’t confirm the request. Check your inbox before trying again.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <>
    {!setup && <fieldset className="signin-method" aria-label="Sign-in method">
      <button type="button" disabled={busy} aria-pressed={!link} onClick={() => chooseMode(false)}>
        <KeyRound size={16} /> Password
      </button>
      <button type="button" disabled={busy} aria-pressed={link} onClick={() => chooseMode(true)}>
        <Mail size={16} /> Email link
      </button>
    </fieldset>}
    <form className="signin-email" method="post" action={link ? '/auth/email' : '/auth/password'}
      onSubmit={link ? sendLink : undefined}>
      <label htmlFor="signin-email">Email address</label>
      <input id="signin-email" name="email" type="email" autoComplete="username" autoCapitalize="none"
        required maxLength={254} placeholder="you@atollcommons.org" defaultValue={email}
        readOnly={!!email || busy} />
      {!link && <>
        <label htmlFor="password">Password</label>
        <PasswordField />
      </>}
      {setup && <input name="purpose" type="hidden" value="password" />}
      <label className="signin-remember">
        <input name="remember" type="checkbox" value="yes" disabled={busy}
          checked={remember} onChange={event => setRemember(event.currentTarget.checked)} />
        Keep me signed in on this device
      </label>
      <button className="button primary" type="submit" disabled={busy || (link && waitSeconds > 0)}>
        {busy ? 'Sending…' : link && waitSeconds ? `Request another link in ${waitSeconds}s`
          : setup ? 'Email me a verification link' : link ? 'Email me a sign-in link' : 'Sign in'}
      </button>
      {link && message && <output className="signin-success">{message}</output>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </form>
    {!setup && microsoft && <form className="signin-microsoft" action="/auth/microsoft" method="post">
      <input type="hidden" name="remember" value={remember ? 'yes' : 'no'} />
      <button className="button" type="submit" disabled={busy}>
        <svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true" focusable="false">
          <path fill="#f25022" d="M0 0h10v10H0z" />
          <path fill="#7fba00" d="M11 0h10v10H11z" />
          <path fill="#00a4ef" d="M0 11h10v10H0z" />
          <path fill="#ffb900" d="M11 11h10v10H11z" />
        </svg>
        Sign in with Microsoft
      </button>
    </form>}
    {!setup && <Link prefetch={false} className="signin-action" href="/account/password">Set or reset password</Link>}
  </>;
}
