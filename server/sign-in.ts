import type { CookieOptions } from '@supabase/ssr';

export const browserSession = 'ops_browser_session';
export const signInIntent = 'ops_signin_intent';
export const emailRetryCookie = 'ops_email_retry';
export const emailWaitSeconds = 60;

export function emailWaitRemaining(deadline?: string, now = Date.now()) {
  const until = Number(deadline);
  if (!Number.isSafeInteger(until) || until <= now) return 0;
  return Math.min(emailWaitSeconds, Math.ceil((until - now) / 1000));
}

export function emailSendLimited(error: { status?: number; code?: string }) {
  return error.status === 429 || error.code === 'over_email_send_rate_limit' ||
    error.code === 'over_request_rate_limit';
}

// The SSR library supplies a persistent Max-Age on every token refresh.
// Keep deletions intact even for people who chose a browser session.
export function cookieLifetime(options: CookieOptions, remember: boolean): CookieOptions {
  if (remember || options.maxAge === 0) return options;
  const session = { ...options };
  delete session.maxAge;
  delete session.expires;
  return session;
}

export function emailFormValue(form: FormData) {
  const raw = form.get('email');
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

// The prefixed code is shorter than the 15-character minimum for saved
// passwords. Only Supabase can validate it and consume it for this email.
export function emailLoginCode(value: string) {
  return /^OTP-([0-9]{6,10})$/i.exec(value)?.[1] ?? null;
}

const areas=['dashboard','governance','dues','finance','compliance','resolutions','claims','calendar'];
export function notificationDestination(kind:string,id:string){
  if(!id&&areas.includes(kind))return '/#'+kind;
  if(!/^[a-zA-Z0-9-]{1,80}$/.test(id))return null;
  if(kind==='project'||kind==='report')return '/#'+kind+'/'+id;
  if(['decisions','communications','resolutions','calendar'].includes(kind))return '/#'+kind+'?id='+id;
  return null;
}

export function workspaceDestination(value?: string) {
  try {
    const path = decodeURIComponent(value || '');
    const match=/^\/#([a-z]+)(?:(?:\/|\?id=)([a-zA-Z0-9-]{1,80}))?$/.exec(path);
    if(match&&path===notificationDestination(match[1],match[2]||''))return path;
    // Return to an OAuth consent screen (an MCP client such as ChatGPT connecting).
    if (/^\/oauth\/authorize\?[A-Za-z0-9._~%&=+:/-]{1,1800}$/.test(path) && !path.includes('//', 1)) return path;
  } catch { /* Ignore malformed or expired links. */ }
  return '/';
}

// A refreshed token has a new issue time. Only the verified authentication
// method and its original timestamp prove recent access to the mailbox.
export function recentEmailProof(
  methods: ReadonlyArray<string | { method: string; timestamp: number }> | undefined,
  now = Math.floor(Date.now() / 1000),
) {
  return methods?.some(entry =>
    typeof entry === 'object' && entry !== null &&
    (entry.method === 'otp' || entry.method === 'magiclink') &&
    Number.isInteger(entry.timestamp) && entry.timestamp <= now + 30 && entry.timestamp >= now - 600
  ) ?? false;
}

export function passwordIssue(password: FormDataEntryValue | null, confirmation: FormDataEntryValue | null) {
  if (typeof password !== 'string' || Array.from(password).length < 15) return 'short';
  if (new TextEncoder().encode(password).length > 72) return 'long';
  if (password !== confirmation) return 'mismatch';
  return null;
}
