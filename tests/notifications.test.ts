import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeWorkspace,
  seedData,
  uid,
  now,
  type WorkspaceData,
} from '../lib/model.ts';
import { applyCommand } from '../lib/domain.ts';
import { projectWorkspace } from '../lib/access.ts';
import {
  notificationDestination,
  workspaceDestination,
} from '../server/sign-in.ts';
import {
  mailConfigured,
  updatesConfigured,
  testRecipient,
} from '../server/mail-config.mjs';
import {
  deliverOne,
  emailJobAllowed,
  emailPayload,
  startMailWorker,
} from '../server/mail-worker.mjs';
import {
  queueUpdates,
  updateAllowed,
  updateMessage,
  prepareAttention,
  type Recipient,
} from '../server/notifications.ts';
import { pendingAlerts } from '../lib/notifications.ts';

// No live provider, secrets, workspace or personal addresses in this suite.
const config = {
  from: 'no-reply@example.test',
  replyTo: 'help@example.test',
  key: 'fixture',
  origin: 'https://ops.example.test',
};
const enabled = {
  NODE_ENV: 'test' as const,
  MAIL_ENABLED: 'true',
  MAIL_UPDATES_ENABLED: 'true',
  MAIL_FROM: config.from,
  MAIL_REPLY_TO: config.replyTo,
  RESEND_API_KEY: config.key,
};
const prevEnv = process.env;
test.beforeEach(() => {
  process.env = { ...prevEnv, ...enabled };
});
test.afterEach(() => {
  process.env = prevEnv;
});
const member = (name: string, role: string, ids: string[] = []): Recipient => ({
  id: name,
  email: name + '@example.test',
  name,
  role,
  projects: JSON.stringify(ids),
  governance: 0,
});
const admin = member('owner', 'System owner'),
  vp = member('vp', 'ExCo member'),
  secretary = member('secretary', 'ExCo member');
const finance = member('fin', 'Treasurer'),
  general = member('general', 'General member'),
  staff = member('staff', 'Authorized staff');
const lead = member('lead', 'Project lead', ['ac-01']),
  reviewer = member('reviewer', 'Project participant', ['ac-01']);
const other = member('other', 'Project lead', ['ac-02']),
  approver = member('approver', 'Approver', ['report1']);
const disabled = member('disabled', 'Disabled');
const all = [
  admin,
  vp,
  secretary,
  finance,
  general,
  staff,
  lead,
  reviewer,
  other,
  approver,
  disabled,
];
const owner = {
  ...admin,
  governance: false,
  projects: [],
  mailConfigured: true,
};
function live() {
  const d = normalizeWorkspace(seedData());
  d.mode = 'live';
  d.members = [vp, secretary, general].map((x) => ({
    id: x.id,
    title: x.name,
    email: x.email,
    status: 'Active',
  }));
  d.committee = [vp, secretary].map((x, i) => ({
    id: 'seat-' + x.id,
    memberId: x.id,
    title: i ? 'Secretary' : 'Vice President',
    person: x.name,
    status: 'Active',
    date: '2025-01-01',
    end: '2099-12-31',
  }));
  d.accessLinks = [vp, secretary].map((x) => ({
    id: 'assignment-' + x.id,
    title: x.name,
    role: x.role,
    email: x.email,
    committeeId: 'seat-' + x.id,
    status: 'Active',
  }));
  d.projects[0].owner = lead.email;
  return d;
}
function change(d: WorkspaceData, id: string, action = 'Record created') {
  const e = {
    id: uid(),
    recordId: id,
    at: now(),
    actor: 'untrusted@example.test',
    action,
    detail: 'Sensitive decision content',
  };
  d.audit.unshift(e);
  return e;
}
function recipients(d: WorkspaceData, accounts = all, actor = admin.email) {
  queueUpdates(d, accounts, actor, d.audit[0]);
  return d.mailOutbox
    .filter((j) => j.eventId === d.audit[0].id)
    .map((j) => String(j.to))
    .sort();
}
const emails = (...rows: Recipient[]) => rows.map((x) => x.email).sort();
function meeting() {
  const d = live();
  applyCommand(
    d,
    {
      type: 'create',
      collection: 'meetings',
      values: {
        title: 'Private board meeting',
        type: 'Executive committee',
        date: '2027-05-20',
        location: 'Male',
        quorum: 2,
        agenda: 'Sensitive agenda',
        attendees: 'unknown@example.test',
      },
    },
    owner,
  );
  return d;
}

void test('only the named owner can test the configured general mailbox while both switches are off', () => {
  const state = { user: { email: admin.email }, access: admin, data: live() };
  process.env.OWNER_EMAIL = admin.email;
  process.env.MAIL_ENABLED = 'false';
  process.env.MAIL_UPDATES_ENABLED = 'false';
  process.env.MAIL_TEST_TO = '';
  assert.equal(testRecipient(state), undefined);
  process.env.MAIL_TEST_TO = admin.email;
  assert.equal(testRecipient(state), undefined);
  process.env.MAIL_TEST_TO = config.replyTo;
  assert.equal(testRecipient(state), config.replyTo);
  assert.notEqual(testRecipient(state), admin.email);
  assert.equal(
    testRecipient({ ...state, user: { email: vp.email } }),
    undefined,
  );
  assert.equal(
    testRecipient({ ...state, access: { ...admin, role: 'Disabled' } }),
    undefined,
  );
  process.env.MAIL_UPDATES_ENABLED = 'true';
  assert.equal(testRecipient(state), undefined);
});

void test('automatic email requires both switches, credentials, and live mode', () => {
  const d = meeting();
  for (const key of [
    'MAIL_ENABLED',
    'MAIL_UPDATES_ENABLED',
    'RESEND_API_KEY',
    'MAIL_FROM',
    'MAIL_REPLY_TO',
  ]) {
    process.env = { ...enabled };
    delete process.env[key];
    assert.equal(updatesConfigured(), false);
    assert.deepEqual(recipients(d), []);
  }
  process.env = { ...enabled, MAIL_ENABLED: 'false' };
  assert.equal(mailConfigured(), false);
  startMailWorker();
  process.env = { ...enabled };
  d.mode = 'sample';
  assert.deepEqual(recipients(d), []);
  d.mode = 'live';
  assert.equal(updatesConfigured(), true);
  assert.deepEqual(recipients(d), emails(vp, secretary));
});
void test('meetings only reach current authorized seats, once, without exposing the queue or email details', () => {
  const d = meeting();
  assert.deepEqual(recipients(d, [...all, vp]), emails(vp, secretary));
  assert.equal(queueUpdates(d, all, admin.email, d.audit[0]), 0);
  assert.equal(d.mailOutbox.length, 2);
  for (const access of [admin, vp, general]) {
    const view = projectWorkspace({
      access,
      data: d,
      members: all,
      user: { displayName: access.name, email: access.email },
      revision: 0,
    });
    assert.deepEqual(view.data.mailOutbox, []);
  }
  const job = d.mailOutbox[0],
    message = emailPayload(d, job, config);
  assert.deepEqual(message.to, [vp.email]);
  assert.match(message.text, /open\?kind=governance/);
  assert.doesNotMatch(
    JSON.stringify(message),
    /Private board|Sensitive|unknown@|secretary@|fixture/,
  );
  d.committee[0].end = '2025-01-01';
  assert.equal(updateAllowed(d, job, all), false);
});
void test('project membership and assignment are both required, including after a permission change', () => {
  const d = live();
  const m = d.milestones.find((x) => x.id === 'm3')!;
  m.owner = lead.email;
  m.reviewer = reviewer.email;
  applyCommand(
    d,
    {
      type: 'milestone',
      action: 'return',
      id: m.id,
      reason: 'Private corrections',
    },
    { ...owner, email: reviewer.email },
  );
  assert.deepEqual(recipients(d, all, reviewer.email), emails(lead));
  const job = d.mailOutbox[0];
  assert.equal(updateAllowed(d, job, [lead]), true);
  for (const lost of [
    { projects: '[]' },
    { role: 'Disabled' },
    { id: 'replacement' },
    { email: other.email },
    { projects: 'unexpected' },
  ]) {
    assert.equal(updateAllowed(d, job, [{ ...lead, ...lost }]), false);
  }
  const p = emailPayload(d, job, config);
  assert.match(p.text, /kind=project&id=ac-01/);
  assert.match(p.html, /kind=project&amp;id=ac-01/);
  assert.doesNotMatch(p.text, /Private corrections/);
  m.reviewer = other.email;
  change(d, m.id, 'Evidence submitted');
  assert.deepEqual(recipients(d, all, lead.email), []);
});
void test('finance, dues and delegated follow-ups use independent grants', () => {
  const d = live();
  change(d, d.transactions[0].id);
  assert.deepEqual(recipients(d), emails(finance));
  applyCommand(
    d,
    {
      type: 'dues_account',
      memberId: 'general',
      startMonth: '2026-09',
      opening: 0,
      confirm: true,
      reason: 'Verified prior balance',
    },
    owner,
  );
  d.accessLinks.push({
    id: 'staff',
    role: staff.role,
    title: staff.name,
    email: staff.email,
    status: 'Active',
    dues: true,
    duesWrite: true,
    expires: '2099-01-01',
  });
  assert.deepEqual(recipients(d), emails(secretary, staff));
  d.accessLinks.at(-1)!.expires = '2025-01-01';
  assert.equal(
    updateAllowed(
      d,
      d.mailOutbox.find((j) => j.to === staff.email)!,
      all,
    ),
    false,
  );
});
void test('assigned report approvers cannot receive other reports, unscoped evidence or private signatures', () => {
  const d = live();
  change(d, 'report1', 'Report locked');
  assert.deepEqual(recipients(d), emails(approver, finance));
  change(d, 'report2', 'Report locked');
  assert.deepEqual(recipients(d), emails(finance));
  d.files.push({
    id: 'f',
    title: 'private.pdf',
    scope: 'report:report1',
    status: 'Retained',
  });
  change(d, 'f', 'Evidence retained');
  assert.deepEqual(recipients(d), emails(approver));
  d.files[0].scope = 'signature';
  change(d, 'f', 'Evidence retained');
  assert.deepEqual(recipients(d), []);
});
void test('private drafts, explicit sends and in-app decisions are never duplicated or silently converted to a mailing', () => {
  const d = live();
  d.decisions.push({
    id: 'choice',
    title: 'Sensitive',
    status: 'Open',
    author: admin.email,
  });
  for (const action of [
    'ExCo responses requested',
    'Decision draft saved',
    'Member communication drafted',
    'ExCo editorial review requested',
    'Member communication released',
    'Resolution drafted',
    'Resolution draft revised',
    'Signing link reissued',
    'Sent for signature',
  ]) {
    change(d, 'choice', action);
    assert.deepEqual(recipients(d), []);
  }
  change(d, 'choice', 'ExCo response recorded');
  assert.deepEqual(recipients(d, all, vp.email), emails(admin, secretary));
  change(d, 'choice', 'Formal decision recorded');
  assert.deepEqual(recipients(d), emails(vp, secretary));
});
void test('only the organizer and internal parties receive resolution progress and final status', () => {
  const d = live();
  d.resolutions.push({
    id: 'board',
    status: 'Out for signature',
    sentAt: now(),
    title: 'Private',
    author: admin.email,
    sentBy: admin.email,
    signers: [
      { kind: 'internal', email: lead.email },
      { kind: 'external', email: reviewer.email },
    ],
  });
  change(d, 'board', 'Signed');
  assert.deepEqual(
    recipients(d, all, 'outside@example.test'),
    emails(admin, secretary),
  );
  d.resolutions[0].status = 'Completed';
  change(d, 'board', 'All signatures complete');
  assert.deepEqual(
    recipients(d, all, 'outside@example.test'),
    emails(admin, secretary, lead),
  );
  assert.doesNotMatch(
    JSON.stringify(emailPayload(d, d.mailOutbox.at(-1)!, config)),
    /Private|sign\/|reviewer@/,
  );
});
void test('discarded unsent resolutions and private report edits stay silent', () => {
  const d = live();
  d.resolutions.push({
    id: 'unissued',
    status: 'Draft',
    title: 'Private',
    author: admin.email,
    signers: [{ kind: 'internal', email: lead.email }],
  });
  applyCommand(
    d,
    {
      type: 'resolution_void',
      id: 'unissued',
      reason: 'Superseded before release',
    },
    owner,
  );
  assert.equal(d.audit[0].action, 'Resolution voided');
  assert.deepEqual(recipients(d), []);
  change(d, 'report1', 'Draft updated');
  assert.deepEqual(recipients(d), []);
});
void test('email navigation only permits known local paths and validated IDs', () => {
  for (const [kind, id, path] of [
    ['project', 'ac-01', '/#project/ac-01'],
    ['report', 'report1', '/#report/report1'],
    ['finance', '', '/#finance'],
    ['resolutions', 'board', '/#resolutions?id=board'],
  ]) {
    assert.equal(notificationDestination(kind, id), path);
    assert.equal(workspaceDestination(encodeURIComponent(path)), path);
  }
  for (const bad of [
    'https://outside.example',
    '//outside',
    '..',
    'id?next=x',
    'a/b',
    'bad%0A',
  ]) {
    assert.equal(notificationDestination('project', bad), null);
    assert.equal(workspaceDestination('/#project/' + bad), '/');
  }
  assert.equal(notificationDestination('oauth', ''), null);
});

function pending() {
  const d = meeting();
  recipients(d, [vp]);
  let revision = 0;
  return {
    state: d,
    load: async () => ({ revision, data: JSON.stringify(d) }),
    save: async (_id: string, version: number, data: WorkspaceData) => {
      if (revision !== version) return false;
      revision++;
      Object.assign(d, structuredClone(data));
      return true;
    },
  };
}
void test('one Resend request per claim, stable retry, no provider secret or payload retained', async () => {
  const store = pending();
  const calls: { key: string; body: string }[] = [];
  const send = async (url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer fixture');
    const body = init?.body;
    assert.ok(typeof body === 'string');
    assert.deepEqual(JSON.parse(body).to, [vp.email]);
    calls.push({ key: headers.get('idempotency-key')!, body });
    if (calls.length === 1)
      return Response.json(
        { error: 'synthetic transient failure' },
        { status: 503 },
      );
    return Response.json({ id: 'simulated-delivery-id' });
  };
  const options = { ...store, directory: async () => all, config, send };
  await Promise.all([deliverOne('test', options), deliverOne('test', options)]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].key, /^atoll-test-/);
  assert.equal(store.state.mailOutbox[0].status, 'Queued');
  store.state.mailOutbox[0].nextAttempt = null;
  await deliverOne('test', options);
  assert.deepEqual(calls[0], calls[1]);
  const job = store.state.mailOutbox[0];
  assert.equal(job.status, 'Sent');
  assert.equal(job.providerId, 'simulated-delivery-id');
  assert.equal(job.payload, undefined);
  assert.doesNotMatch(JSON.stringify(job), /fixture/);
  assert.equal(await deliverOne('test', options), false);
});
void test('revocation, expired seats, disabling updates and address changes cancel delivery before Resend', async () => {
  for (const reason of ['disabled', 'seat', 'email', 'setting', 'missing']) {
    process.env.MAIL_UPDATES_ENABLED = 'true';
    const store = pending();
    let sends = 0;
    const account = { ...vp };
    if (reason === 'disabled') account.role = 'Disabled';
    if (reason === 'seat') store.state.committee[0].status = 'Ended';
    if (reason === 'email') account.email = other.email;
    if (reason === 'setting') process.env.MAIL_UPDATES_ENABLED = 'false';
    await deliverOne('test', {
      ...store,
      directory: async () => (reason === 'missing' ? [] : [account]),
      config,
      send: async () => {
        sends++;
        return Response.json({ id: 'unexpected' });
      },
    });
    assert.equal(sends, 0);
    assert.equal(store.state.mailOutbox[0].status, 'Cancelled', reason);
  }
});
void test('permission is rechecked between attempts and no stale retry reaches the old address', async () => {
  const store = pending();
  let sends = 0;
  const options = {
    ...store,
    directory: async () => all,
    config,
    send: async () => {
      sends++;
      return Response.json({}, { status: 429 });
    },
  };
  await deliverOne('test', options);
  assert.equal(sends, 1);
  store.state.mailOutbox[0].nextAttempt = null;
  store.state.accessLinks = [];
  await deliverOne('test', options);
  assert.equal(sends, 1);
  assert.equal(store.state.mailOutbox[0].status, 'Cancelled');
  assert.equal(store.state.mailOutbox[0].payload, undefined);
});
void test('unknown mail kinds, deleted records and unverified arbitrary addresses are rejected', () => {
  const d = meeting();
  recipients(d, [vp]);
  const job = d.mailOutbox[0];
  assert.equal(emailJobAllowed(d, { ...job, kind: 'unknown' }), false);
  assert.equal(
    updateAllowed(d, { ...job, to: 'unknown@example.test' }, all),
    false,
  );
  assert.equal(updateAllowed(d, { ...job, eventId: 'unknown' }, all), false);
  d.meetings = d.meetings.filter((r) => r.id !== job.recordId);
  assert.equal(updateAllowed(d, job, all), false);
});

void test('a revocation while claiming a job stops the request before the provider sees it', async () => {
  const store = pending();
  let reads = 0,
    sends = 0;
  await deliverOne('test', {
    ...store,
    config,
    directory: async () => (++reads === 1 ? [vp] : []),
    send: async () => {
      sends++;
      return Response.json({ id: 'unexpected' });
    },
  });
  assert.equal(reads, 2);
  assert.equal(sends, 0);
  assert.equal(store.state.mailOutbox[0].status, 'Cancelled');
  assert.equal(store.state.mailOutbox[0].payload, undefined);
});
void test('filings, rule reviews and deadline changes reach compliance and the linked secretary', () => {
  const d = live(),
    compliance = member('compliance', 'Compliance secretary');
  const directory = [...all, compliance];
  const result = applyCommand(
    d,
    {
      type: 'create',
      collection: 'obligations',
      values: {
        title: 'Annual filing',
        owner: compliance.email,
        description: 'Internal information',
        checklist: 'Check sources',
        due: '2027-04-01',
        authority: 'Registrar',
      },
    },
    owner,
  );
  assert.deepEqual(recipients(d, directory), emails(compliance, secretary));
  applyCommand(
    d,
    {
      type: 'deadline_decision',
      id: result.id,
      due: '2027-03-31',
      reason: 'Private reference',
    },
    owner,
  );
  assert.deepEqual(recipients(d, directory), emails(compliance, secretary));
  const jobs = d.mailOutbox.filter((x) => x.eventId === d.audit[0].id);
  assert.match(
    emailPayload(
      d,
      jobs.find((j) => j.to === compliance.email),
      config,
    ).text,
    /kind=compliance/,
  );
  assert.match(
    emailPayload(
      d,
      jobs.find((j) => j.to === secretary.email),
      config,
    ).text,
    /kind=dashboard/,
  );
  d.submissions.push({ id: 'filing', status: 'Filed', title: 'Filing' });
  for (const id of ['filing', d.rules[0].id]) {
    change(d, id);
    assert.deepEqual(recipients(d, directory), emails(compliance, secretary));
  }
});
void test('an editorial correction reaches its author and owner, never the general membership', () => {
  const d = live();
  applyCommand(
    d,
    {
      type: 'governance_policy',
      review: 'two',
      reason: 'Confirmed independent review requirement',
    },
    owner,
  );
  assert.deepEqual(recipients(d), emails(vp, secretary));
  const author = { ...owner, email: vp.email, role: vp.role };
  const editor = { ...owner, email: secretary.email, role: secretary.role };
  const draft = applyCommand(
    d,
    {
      type: 'communication_save',
      title: 'Not for release',
      body: 'Private draft with details',
      category: 'Notice',
    },
    author,
  );
  assert.deepEqual(recipients(d, all, author.email), []);
  applyCommand(
    d,
    {
      type: 'communication_review',
      id: draft.id,
      version: 1,
      approve: false,
      confirm: true,
      reason: 'Correct the date first.',
    },
    editor,
  );
  assert.deepEqual(recipients(d, all, editor.email), emails(admin, vp));
  const payload = emailPayload(d, d.mailOutbox.at(-1), config);
  assert.doesNotMatch(payload.text, /release|Private draft|Correct the date/);
  assert.match(payload.text, /kind=communications/);
});
void test('files and payments have different audiences, membership corrections respect the current seats', () => {
  const d = live();
  for (const id of [d.committee[1].id, d.members[0].id]) {
    change(d, id);
    assert.deepEqual(recipients(d), emails(vp, secretary));
  }
  d.files.push({
    id: 'file-dues',
    scope: 'dues',
    title: 'Private',
    status: 'Retained',
  });
  change(d, 'file-dues', 'Evidence retained');
  assert.deepEqual(recipients(d), emails(secretary));
  d.files.push({
    id: 'file-project',
    scope: 'organization',
    projectId: 'ac-01',
    title: 'Private',
    status: 'Retained',
  });
  change(d, 'file-project', 'Evidence retained');
  assert.deepEqual(recipients(d), emails(lead, reviewer));
  for (const id of [d.assets[0].id, d.donations[0].id]) {
    change(d, id);
    assert.deepEqual(recipients(d), emails(finance));
  }
});
void test('internal signature delivery requires an active workspace login at dispatch', async () => {
  const store = pending(),
    d = store.state;
  d.resolutions.push({
    id: 'sign',
    version: 1,
    title: 'Board',
    status: 'Out for signature',
    signers: [
      { id: 'signer', email: vp.email, status: 'Pending', kind: 'internal' },
    ],
  });
  d.mailOutbox = [
    {
      id: 'ask',
      title: 'Board',
      status: 'Queued',
      kind: 'signature',
      to: vp.email,
      recordId: 'sign',
      version: 1,
      signerId: 'signer',
      attempts: 0,
    },
  ];
  let sent = false;
  await deliverOne('test', {
    ...store,
    directory: async () => [{ ...vp, role: 'Disabled' }],
    config,
    send: async () => {
      sent = true;
      return Response.json({ id: 'unexpected' });
    },
  });
  assert.equal(sent, false);
  assert.equal(d.mailOutbox[0].status, 'Cancelled');
});

test('a direct request reaches only the named people who can see the record, with no free text', () => {
  const d = live();
  const project = d.projects[0];
  const session = (who: Recipient) => ({
    data: d,
    revision: 1,
    access: who,
    user: { email: who.email, displayName: who.name },
    members: all,
  });
  const { event, notified, skipped } = prepareAttention(
    session(admin),
    project.id,
    [lead.email, 'reviewer', 'other', general.email, disabled.email, admin.email, 'nobody@example.test'],
    'ChatGPT',
  );
  assert.deepEqual(notified.map((n) => n.email), [lead.email, reviewer.email]);
  assert.deepEqual(
    Object.fromEntries(skipped.map((x) => [x.person, x.reason])),
    {
      other: 'They cannot see this record.',
      [general.email]: 'Their role only receives approved member updates.',
      [disabled.email]: 'Their access is disabled.',
      [admin.email]: 'That is you.',
      'nobody@example.test': 'Not a workspace user.',
    },
  );
  assert.equal(event.actor, 'owner (via ChatGPT)');
  d.audit.unshift(event);
  assert.deepEqual(recipients(d), [lead.email, reviewer.email].sort(), 'nobody else is emailed');
  const job = d.mailOutbox.find((j) => j.to === lead.email)!;
  assert.ok(updateAllowed(d, job, all));
  const mail = updateMessage(d, job, config.origin);
  assert.equal(mail.subject, 'Atoll Commons · Please take a look: Project');
  assert.ok(!mail.text.includes(project.title), 'the record title stays in the app');
  // Telegram alert for the same request, for the named people only.
  const alert = pendingAlerts(d, lead.email).find((a) => a.key === 'ask:' + event.id);
  assert.deepEqual(
    alert && { category: alert.category, title: alert.title, kind: alert.kind, id: alert.id },
    { category: 'requests', title: 'Project', kind: 'project', id: project.id },
  );
  assert.ok(!pendingAlerts(d, vp.email).some((a) => a.category === 'requests'));
  // No repeat within six hours, and members without write roles cannot ask.
  assert.throws(() => prepareAttention(session(admin), project.id, [lead.email]), /Already asked/);
  assert.throws(() => prepareAttention(session(general), project.id, [lead.email]), /cannot send requests/);
  assert.throws(() => prepareAttention(session(other), project.id, [lead.email]), /not found in your view/);
});
