import assert from 'node:assert/strict';
import test from 'node:test';
import { beginPasswordAttempt } from '../server/password-attempts.ts';
import {
  cookieLifetime, emailFormValue, passwordIssue, recentEmailProof, workspaceDestination,
} from '../server/sign-in.ts';

await test('remembered sessions survive browser restart, session-only cookies stay session-only on refresh', () => {
  const options = { httpOnly: true, secure: true, path: '/', sameSite: 'lax' as const };
  const persistent = { ...options, maxAge: 86400, expires: new Date(9999999999999) };
  assert.deepEqual(cookieLifetime(persistent, true), persistent);
  assert.deepEqual(cookieLifetime(persistent, false), options);
  const removal = { ...options, maxAge: 0 };
  assert.deepEqual(cookieLifetime(removal, false), removal);
  assert.deepEqual(cookieLifetime(removal, true), removal);
});

await test('password changes require recent verified email even if a session has just refreshed', () => {
  const now = 1_800_000_000;
  assert.ok(recentEmailProof([{ method: 'otp', timestamp: now - 600 }], now));
  assert.ok(recentEmailProof([{ method: 'magiclink', timestamp: now }], now));
  assert.equal(recentEmailProof([{ method: 'password', timestamp: now }], now), false);
  assert.equal(recentEmailProof([{ method: 'otp', timestamp: now - 601 }, { method: 'token_refresh', timestamp: now }], now), false);
  assert.equal(recentEmailProof([{ method: 'otp', timestamp: now + 3600 }], now), false);
  assert.equal(recentEmailProof(['otp'], now), false);
  assert.equal(recentEmailProof(undefined, now), false);
});

await test('password setup compares exact text and enforces character and byte limits', () => {
  const sample = 'example-password-2026 ';
  assert.equal(passwordIssue(sample, sample), null);
  assert.equal(passwordIssue(sample, sample.trim()), 'mismatch');
  assert.equal(passwordIssue('short', 'short'), 'short');
  assert.equal(passwordIssue(null, null), 'short');
  assert.equal(passwordIssue('é'.repeat(37), 'é'.repeat(37)), 'long');
  assert.equal(passwordIssue('a'.repeat(72), 'a'.repeat(72)), null);
});

await test('sign-in normalizes email and limits repeated attempts for the same address', () => {
  const form = new FormData();
  form.set('email', '  Test@EXAMPLE.test ');
  const email = emailFormValue(form);
  assert.equal(email, 'test@example.test');
  form.set('email', 'invalid email');
  assert.equal(emailFormValue(form), '');
  for (let i = 0; i < 6; i++) assert.ok(beginPasswordAttempt(email, 0));
  assert.equal(beginPasswordAttempt(email, 59999), null);
  assert.ok(beginPasswordAttempt('peer@example.test', 59999));
  const clear = beginPasswordAttempt(email, 60000);
  assert.ok(clear);
  clear();
  for (let i = 0; i < 6; i++) assert.ok(beginPasswordAttempt(email, 60001));
});

await test('only validated workspace links can be resumed after sign-in', () => {
  const link = '/#decisions?id=review-123';
  assert.equal(workspaceDestination(encodeURIComponent(link)), link);
  assert.equal(workspaceDestination('/#communications?id=123'), '/#communications?id=123');
  for (const unsafe of ['//other.example', 'https://other.example', '/#decisions?id=abc&next=/', '%xx', '/account/password']) {
    assert.equal(workspaceDestination(unsafe), '/');
  }
});
