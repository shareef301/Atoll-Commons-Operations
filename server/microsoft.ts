// Read the same public Auth settings that Supabase uses to list sign-in providers.
// Keep this check independent of password and email sign-in.
let cached: { url: string; until: number; enabled: boolean } | undefined;

export async function microsoftEnabled() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (process.env.AUTH_MODE !== 'supabase' || !url || !key) return false;
  if (cached && cached.url === url && cached.until > Date.now()) return cached.enabled;

  try {
    const response = await fetch(new URL('/auth/v1/settings', url), {
      headers: { apikey: key },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return false;
    const settings: unknown = await response.json();
    const enabled = (settings as {external?: {azure?: unknown}} | null)?.external?.azure === true;
    cached = { url, enabled, until: Date.now() + 30_000 };
    return enabled;
  } catch {
    return false;
  }
}

export function microsoftOAuth(origin: string) {
  return {
    provider: 'azure' as const,
    options: {
      redirectTo: origin + '/auth/callback',
      scopes: 'email',
      queryParams: { prompt: 'select_account' },
      skipBrowserRedirect: true,
    },
  };
}
