import assert from 'node:assert/strict';
import test from 'node:test';
import { createServerClient } from '@supabase/ssr';
import { microsoftEnabled, microsoftOAuth } from '../server/microsoft.ts';

await test('Microsoft sign-in uses the configured callback, email scope and PKCE', async () => {
  const provider = 'https://local-provider.supabase.co';
  const origin = 'https://workspace.example.test';
  const cookies = new Map<string, string>();
  const client = createServerClient(provider, 'test-publishable', {
    cookies: {
      getAll: () => [],
      setAll: values => {
        for (const { name, value } of values) cookies.set(name, value);
      },
    },
  });
  const { data, error } = await client.auth.signInWithOAuth(microsoftOAuth(origin));
  assert.ifError(error);
  assert.ok(data.url);
  const url = new URL(data.url);
  assert.equal(url.origin, provider);
  assert.equal(url.pathname, '/auth/v1/authorize');
  assert.equal(url.searchParams.get('provider'), 'azure');
  assert.equal(url.searchParams.get('redirect_to'), origin + '/auth/callback');
  assert.equal(url.searchParams.get('scopes'), 'email');
  assert.equal(url.searchParams.get('prompt'), 'select_account');
  assert.equal(url.searchParams.get('code_challenge_method')?.toUpperCase(), 'S256');
  assert.ok(url.searchParams.get('code_challenge'));
  assert.ok([...cookies.keys()].some(name => name.endsWith('-code-verifier')));
});

await test('only an explicitly enabled Azure provider makes Microsoft sign-in available', async t => {
  const prior = process.env;
  process.env = {
    ...prior, AUTH_MODE: 'supabase', SUPABASE_PUBLISHABLE_KEY: 'test-publishable',
  };
  t.after(() => { process.env = prior; });
  const mock = t.mock.method(globalThis, 'fetch', async (input: URL, options: RequestInit) => {
    assert.equal(input.pathname, '/auth/v1/settings');
    assert.deepEqual(options.headers, { apikey: 'test-publishable' });
    if (input.hostname === 'timeout.example.test') throw new Error('offline');
    if (input.hostname === 'error.example.test') return new Response(null, { status: 503 });
    if (input.hostname === 'invalid.example.test') return Response.json({ external: { azure: 'false' } });
    return Response.json({ external: { azure: input.hostname === 'enabled.example.test' } });
  });
  for (const host of ['timeout', 'error', 'invalid', 'disabled', 'enabled']) {
    process.env.SUPABASE_URL = `https://${host}.example.test`;
    assert.equal(await microsoftEnabled(), host === 'enabled');
  }
  assert.equal(await microsoftEnabled(), true);
  process.env.AUTH_MODE = 'development';
  assert.equal(await microsoftEnabled(), false);
  assert.equal(mock.mock.callCount(), 5);
});
