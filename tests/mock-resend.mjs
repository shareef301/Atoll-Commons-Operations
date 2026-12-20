// Loaded only by the disposable Railway harness. No request leaves this process.
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
assert.equal(process.env.RESEND_API_KEY, 'test-placeholder');
assert.equal(process.env.STORAGE_BACKEND, 'sqlite');
globalThis.fetch = async (input, init) => {
  assert.equal(input, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('authorization'), 'Bearer test-placeholder');
  const key = headers.get('idempotency-key');
  assert.match(key, /^atoll-/);
  const body = JSON.parse(init.body);
  const ownerTest = key.startsWith('atoll-owner-test-');
  assert.deepEqual(body.to, [
    ownerTest ? 'integration-owner@example.test' : 'scoped-lead@example.test',
  ]);
  assert.equal(body.cc, undefined);
  assert.equal(body.bcc, undefined);
  if (ownerTest) {
    assert.equal(process.env.MAIL_ENABLED, 'false');
    assert.equal(process.env.MAIL_UPDATES_ENABLED, 'false');
    assert.match(body.subject, /Email notification test/);
    assert.match(body.text, /kind=dashboard/);
  }
  assert.equal(body.reply_to, 'help@example.test');
  assert.equal(body.from, 'Atoll Commons <ops@example.test>');
  assert.doesNotMatch(
    JSON.stringify({ ...body, to: [] }),
    /Secret fixture|test-placeholder|integration-owner@|scoped-lead@/,
  );
  appendFileSync(
    process.env.TEST_OUTBOX,
    JSON.stringify({ key, subject: body.subject, text: body.text }) + '\n',
  );
  return Response.json({ id: 'test-' + key });
};
