'use client';

import { useState, type SubmitEvent } from 'react';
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

export function SignInForm({ setup = false, email }: { setup?: boolean; email?: string }) {
  const [link, setLink] = useState(setup);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function chooseMode(useLink: boolean) {
    setLink(useLink);
    setMessage('');
    setError('');
  }

  async function sendLink(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/auth/email', { method: 'POST', body: new FormData(event.currentTarget) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Please try again.');
    } finally {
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
        <input name="remember" type="checkbox" value="yes" disabled={busy} />
        Keep me signed in on this device
      </label>
      <button className="button primary" type="submit" disabled={busy}>
        {busy ? 'Sending…' : setup ? 'Email me a verification link' : link ? 'Email me a sign-in link' : 'Sign in'}
      </button>
      {message && <output className="signin-success">{message}</output>}
      {error && <p role="alert" className="form-error">{error}</p>}
    </form>
    {!setup && <Link prefetch={false} className="signin-action" href="/account/password">Set or reset password</Link>}
  </>;
}
