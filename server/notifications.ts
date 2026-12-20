import { projectWorkspace, type AccessSession } from '../lib/access.ts';
import {
  emailAddress,
  excoSeat,
  communicationReady,
} from '../lib/governance.ts';
import {
  uid,
  now,
  type WorkspaceData,
  type Entry,
  type History,
} from '../lib/model.ts';
import { updatesConfigured } from './mail-config.mjs';

// A subject and a destination are the only information sent outside the app.
// Titles, names, notes, votes, grant details, financial amounts and file names
// must never come from an audit entry or a caller-supplied command.
const sections = {
  projects: 'Project',
  milestones: 'Milestone',
  activities: 'Activity',
  cases: 'Recovery case',
  meetings: 'Meeting',
  members: 'Membership',
  committee: 'Committee appointment',
  transactions: 'Transaction',
  assets: 'Asset',
  donations: 'Donation',
  obligations: 'Compliance obligation',
  submissions: 'Filing',
  rules: 'Compliance rule',
  reports: 'Report',
  duesAccounts: 'Membership dues',
  duesPayments: 'Membership dues',
  decisions: 'Committee decision',
  communications: 'Communication review',
  governanceSettings: 'Review policy',
  files: 'Evidence',
  organization: 'Organization profile',
  resolutions: 'Resolution',
  committees: 'Signing committee',
  letterheads: 'Letterhead',
  accessLinks: 'Your Operations access',
  claims: 'Expense claim',
} as const;
type Topic = keyof typeof sections;
export type Recipient = AccessSession['access'] & { id: string };
type Target = { topic: Topic; row: Entry };
type Destination = { section: string; id?: string };
export const ATTENTION = 'Attention requested';
const mailbox = (s: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(s);
const topics = Object.keys(sections) as Topic[];
function summary(target: Target, event: History) {
  if (event.action === ATTENTION)
    return 'Please take a look: ' + sections[target.topic];
  return Object.hasOwn(actions, event.action)
    ? actions[event.action]
    : sections[target.topic] +
        (event.action === 'Record created' ? ' created' : ' updated');
}

const actions: Record<string, string> = {
  'Evidence submitted': 'A milestone needs review',
  'Changes requested': 'Milestone changes requested',
  'Result accepted': 'Milestone accepted',
  'Blocker reported': 'A milestone is blocked',
  'Blocker resolved': 'Milestone blocker resolved',
  'Correction cycle opened': 'Milestone reopened',
  'Commitment accepted': 'Milestone commitment accepted',
  'Project approved': 'Project approved',
  'Project started': 'Project started',
  'Time-limited pause': 'Project paused',
  'Minutes finalized': 'Meeting minutes finalized',
  'Deadline applicability recorded': 'Compliance deadline changed',
  'Internal obligation completed': 'Compliance obligation completed',
  'Manual filing recorded': 'Filing recorded',
  'Authority response recorded': 'A filing received a response',
  'Report locked': 'Report locked',
  'Approval recorded': 'Report approval recorded',
  'Locked package exported': 'Report package ready',
  'ExCo response recorded': 'A committee response was recorded',
  'Formal decision recorded': 'A formal decision was recorded',
  'Member wording approved': 'A communication review was recorded',
  'Member wording returned': 'A communication needs revision',
  'All signatures complete': 'All resolution signatures received',
  'Declined to sign': 'Resolution signing stopped',
  'Resolution voided': 'Resolution voided',
  'Resolution superseded': 'Resolution superseded',
  'Reimbursement recorded': 'An expense was reimbursed',
  'Marked not reimbursable': 'An expense was marked not reimbursable',
  'Reimbursement reopened': 'An expense is awaiting reimbursement again',
  'Expense claim submitted': 'An expense claim needs review',
  'Expense claim approved': 'An expense claim was approved',
  'Expense claim rejected': 'An expense claim was not approved',
  'Expense claim withdrawn': 'An expense claim was withdrawn',
  'Expense claim reimbursed': 'An expense claim was reimbursed',
  'Expense claim marked not reimbursable': 'An expense claim will not be reimbursed',
  'Expense claim awaiting reimbursement again': 'An expense claim is awaiting reimbursement again',
  Signed: 'Resolution signature recorded',
};

// These actions have explicit send controls or an existing, separate delivery
// workflow. A draft, in-app-only decision, or saved signature cannot trigger it.
const manual = new Set([
  'Draft updated',
  'ExCo responses requested',
  'Decision draft saved',
  'Member communication drafted',
  'ExCo editorial review requested',
  'Member communication released',
  'Resolution drafted',
  'Resolution draft revised',
  'Sent for signature',
  'Signing link reissued',
  'Signing reminder sent',
]);

function targetFor(data: WorkspaceData, event: History): Target | undefined {
  if (manual.has(event.action)) return;
  if (
    event.action === 'Organization profile updated' ||
    (!event.recordId && event.action === 'Supporting document attached')
  ) {
    return {
      topic: 'organization',
      row: { id: 'organization', title: '', status: '' },
    };
  }
  if (!event.recordId) return;
  for (const topic of topics) {
    if (topic === 'organization') continue;
    const row = data[topic].find((r) => r.id === event.recordId);
    if (row) return { topic, row };
  }
}

function destination({ topic, row }: Target): Destination {
  switch (topic) {
    case 'projects':
      return { section: 'project', id: row.id };
    case 'milestones':
    case 'activities':
    case 'cases':
      return { section: 'project', id: row.projectId };
    case 'reports':
      return { section: 'report', id: row.id };
    case 'decisions':
    case 'communications':
    case 'resolutions':
      return { section: topic, id: row.id };
    case 'letterheads':
    case 'committees':
      return { section: 'resolutions' };
    case 'meetings':
    case 'committee':
    case 'members':
      return { section: 'governance' };
    case 'duesPayments':
    case 'duesAccounts':
      return { section: 'dues' };
    case 'transactions':
    case 'donations':
    case 'assets':
      return { section: 'finance' };
    case 'claims':
      return { section: 'claims' };
    case 'obligations':
    case 'submissions':
    case 'rules':
      return { section: 'compliance' };
    case 'files':
      return row.projectId
        ? { section: 'project', id: row.projectId }
        : { section: 'dashboard' };
    default:
      return { section: 'dashboard' };
  }
}

function relevant(
  data: WorkspaceData,
  target: Target,
  event: History,
  access: Recipient,
): boolean {
  const { topic, row } = target;
  const email = emailAddress(access.email);
  if (
    !mailbox(email) ||
    ['Disabled', 'External signatory'].includes(access.role) ||
    // A general member hears only about their own expense claims.
    (access.role === 'General member' && topic !== 'claims')
  )
    return false;
  // A role change goes to the affected login only. New invitations remain manual.
  if (topic === 'accessLinks')
    return (
      row.status === 'Active' && row.email === email && row.role === access.role
    );
  const actor = { email, name: access.name, role: access.role };
  // Exclude unrelated delivery history and audit details from the projection.
  const view = projectWorkspace({
    data: { ...data, mailOutbox: [], audit: [] },
    access,
    user: { email, displayName: access.name },
    members: [],
    revision: 0,
  });
  const p = view.permissions;
  if (topic === 'organization') return p.full || p.exco;
  if (!view.data[topic].some((r) => r.id === row.id)) return false;
  const named = (...values: unknown[]) =>
    values.some((v) => emailAddress(v) === email);
  // A direct request reaches only the people named in it who can see the record.
  if (event.action === ATTENTION) return named(...(event.recipients || []));
  const seat = excoSeat(data, actor);
  switch (topic) {
    case 'projects':
    case 'milestones':
    case 'activities':
    case 'cases': {
      const project =
        topic === 'projects'
          ? row
          : data.projects.find((r) => r.id === row.projectId);
      if (!project) return false;
      const milestone =
        topic === 'cases'
          ? data.milestones.find((m) => m.id === row.milestoneId)
          : undefined;
      const assigned = named(
        row.owner,
        row.reviewer,
        row.unblockOwner,
        project.owner,
        project.sponsor,
        project.backup,
        milestone?.owner,
        milestone?.reviewer,
        milestone?.unblockOwner,
      );
      if (assigned) return true;
      if (p.full)
        return (
          topic === 'projects' ||
          topic === 'cases' ||
          !!row.blocked ||
          event.action === 'Blocker resolved'
        );
      return (
        ['Project lead', 'Project sponsor'].includes(access.role) ||
        (['projects', 'activities'].includes(topic) &&
          ['Project participant', 'Continuity deputy'].includes(access.role))
      );
    }
    case 'meetings':
    case 'committee':
    case 'members':
      return p.full || p.exco;
    case 'obligations':
    case 'rules':
    case 'submissions':
      return p.full || named(row.owner) || seat?.title === 'Secretary';
    case 'reports':
      return p.finance || ['Approver', 'Auditor'].includes(access.role);
    case 'transactions':
    case 'assets':
    case 'donations':
      return p.finance;
    case 'duesAccounts':
    case 'duesPayments':
      return p.duesWrite;
    case 'claims':
      // Finance hears about new and settled claims; the claimant about decisions on theirs.
      return (
        named(row.claimantEmail, row.submittedBy?.email) ||
        (p.finance && event.action !== 'Expense claim approved' && event.action !== 'Expense claim rejected')
      );
    case 'governanceSettings':
      return p.communications;
    case 'decisions':
      return (
        p.governance &&
        (event.action !== 'ExCo response recorded' ||
          p.admin ||
          named(row.author) ||
          seat?.title === 'Secretary')
      );
    case 'communications':
      return (
        p.communications &&
        (p.admin ||
          named(row.author) ||
          (p.exco && communicationReady(data, row)))
      );
    case 'resolutions': {
      // A draft may be voided before anyone is invited to sign.
      if (row.status === 'Draft' || !row.sentAt) return false;
      const internal = row.signers?.some(
        (s: Entry) => s.kind !== 'external' && named(s.email),
      );
      const terminal = ['Completed', 'Declined', 'Voided', 'Superseded'].includes(row.status);
      return (
        (p.resolutions &&
          (p.full ||
            named(row.author, row.sentBy) ||
            seat?.title === 'Secretary')) ||
        !!(terminal && internal)
      );
    }
    case 'letterheads':
    case 'committees':
      return p.resolutions;
    case 'files':
      if (
        row.scope === 'signature' ||
        String(row.scope).startsWith('resolution:')
      )
        return false;
      if (row.scope === 'claim') return false;
      if (row.scope === 'dues') return p.duesWrite;
      if (row.scope === 'finance') return p.finance;
      if (row.scope === 'exco') return p.governance;
      if (row.projectId)
        return (
          [
            'Project lead',
            'Project sponsor',
            'Project participant',
            'Continuity deputy',
          ].includes(access.role) ||
          data.projects.some(
            (r) =>
              r.id === row.projectId && named(r.owner, r.sponsor, r.backup),
          )
        );
      return (
        p.full ||
        access.role === 'Approver' ||
        (p.exco && row.scope === 'governance')
      );
  }
}

function allowed(
  data: WorkspaceData,
  target: Target,
  event: History,
  account: Recipient,
) {
  try {
    return relevant(data, target, event, account);
  } catch {
    // A malformed or obsolete assignment cannot block a legitimate record save.
    return false;
  }
}

// Run while saving the same revision as the update. No provider calls here.
// The actor comes from the authenticated session, never from a form field.
export function queueUpdates(
  data: WorkspaceData,
  accounts: Recipient[],
  actor: string,
  event: History | undefined,
) {
  if (!updatesConfigured() || data.mode !== 'live' || !event) return 0;
  const target = targetFor(data, event);
  if (!target) return 0;
  const title = summary(target, event);
  const seen = new Set([emailAddress(actor)]);
  for (const j of data.mailOutbox) {
    if (j.kind === 'update' && j.eventId === event.id)
      seen.add(emailAddress(j.to));
  }
  let count = 0;
  for (const account of accounts) {
    const to = emailAddress(account.email);
    if (seen.has(to) || !allowed(data, target, event, account)) continue;
    data.mailOutbox.push({
      id: uid(),
      kind: 'update',
      status: 'Queued',
      title,
      attempts: 0,
      createdAt: now(),
      eventId: event.id,
      recordId: target.row.id,
      topic: target.topic,
      accountId: account.id,
      to,
      dashboardOnly:
        ['rules', 'obligations', 'submissions'].includes(target.topic) &&
        !['System owner', 'Compliance secretary'].includes(account.role),
    });
    seen.add(to);
    count++;
  }
  return count;
}

export function updateAllowed(
  data: WorkspaceData,
  job: Entry,
  accounts: Recipient[],
) {
  if (!updatesConfigured() || data.mode !== 'live' || job.kind !== 'update')
    return false;
  const event = data.audit.find((e) => e.id === job.eventId);
  const account = accounts.find(
    (m) => m.id === job.accountId && emailAddress(m.email) === job.to,
  );
  if (!event || !account) return false;
  const target = targetFor(data, event);
  return (
    !!target &&
    target.topic === job.topic &&
    target.row.id === job.recordId &&
    allowed(data, target, event, account)
  );
}

export function updateMessage(data: WorkspaceData, job: Entry, origin: string) {
  const event = data.audit.find((e) => e.id === job.eventId);
  const target = event && targetFor(data, event);
  if (!target || target.topic !== job.topic || target.row.id !== job.recordId)
    throw new Error('Update unavailable');
  const { section, id } = job.dashboardOnly
    ? { section: 'dashboard', id: undefined }
    : destination(target);
  const url = new URL('/open', origin);
  url.searchParams.set('kind', section);
  if (id) url.searchParams.set('id', id);
  const action = summary(target, event);
  const text =
    action +
    '.\n\nSign in to Atoll Commons Operations to review the update.\n\n' +
    url.href;
  return { subject: 'Atoll Commons · ' + action, text, action, link: url.href };
}

const NOT_NOTIFIABLE = ['Disabled', 'General member', 'External signatory'];
const PRIVATE: Partial<Record<Topic, 'dues' | 'exco'>> = {
  duesAccounts: 'dues',
  duesPayments: 'dues',
  decisions: 'exco',
  communications: 'exco',
};
export type AttentionResult = {
  event: History;
  notified: { email: string; name: string }[];
  skipped: { person: string; reason: string }[];
};

/**
 * Prepares a direct request for named people to look at one record. Nothing
 * free-form is sent: email carries only the record type and a link, as for
 * every other update. Only workspace users who can already see the record are
 * asked, and the same person is not asked about the same record twice in six
 * hours. The caller appends the event and saves.
 */
export function prepareAttention(
  s: AccessSession & { members: Recipient[] },
  recordId: string,
  people: string[],
  via?: string,
  at = new Date(),
): AttentionResult {
  const fail = (message: string): never => {
    throw Object.assign(new Error(message), { status: 400 });
  };
  if (NOT_NOTIFIABLE.includes(s.access.role))
    fail('Your role cannot send requests to other people.');
  if (!Array.isArray(people) || !people.length || people.length > 10)
    fail('Name between one and ten people to notify.');
  const mine = projectWorkspace(s);
  let target: Target | undefined;
  for (const topic of topics) {
    if (topic === 'organization' || topic === 'accessLinks') continue;
    const row = mine.data[topic].find((r) => r.id === recordId);
    if (row) {
      target = { topic, row: s.data[topic].find((r) => r.id === recordId)! };
      break;
    }
  }
  if (!target) return fail('That record was not found in your view.');
  const label = sections[target.topic];
  const recent = s.data.audit.filter(
    (e) =>
      e.action === ATTENTION &&
      e.recordId === recordId &&
      at.getTime() - Date.parse(e.at) < 6 * 3600000,
  );
  const me = emailAddress(s.user.email);
  const notified: AttentionResult['notified'] = [];
  const skipped: AttentionResult['skipped'] = [];
  for (const raw of people) {
    const person = String(raw ?? '').trim().slice(0, 200);
    const key = person.toLowerCase();
    const matches = s.members.filter(
      (m) =>
        emailAddress(m.email) === key ||
        String(m.name || '').trim().toLowerCase() === key,
    );
    const skip = (reason: string) => skipped.push({ person, reason });
    if (matches.length > 1) {
      skip('More than one person has this name. Use their email.');
      continue;
    }
    const m = matches[0];
    if (!m) {
      skip('Not a workspace user.');
      continue;
    }
    const email = emailAddress(m.email);
    if (email === me) skip('That is you.');
    else if (notified.some((n) => n.email === email)) continue;
    else if (NOT_NOTIFIABLE.includes(m.role))
      skip(m.role === 'Disabled' ? 'Their access is disabled.' : 'Their role only receives approved member updates.');
    else if (
      !projectWorkspace({
        data: { ...s.data, mailOutbox: [], audit: [] },
        access: m,
        user: { email, displayName: m.name },
        members: [],
        revision: 0,
      }).data[target.topic as Exclude<Topic, 'organization'>].some((r: Entry) => r.id === recordId)
    )
      skip('They cannot see this record.');
    else if (recent.some((e) => e.recipients?.includes(email)))
      skip('Already asked about this record in the last six hours.');
    else notified.push({ email, name: m.name || email });
  }
  if (!notified.length)
    fail(
      'Nobody could be notified: ' +
        skipped.map((x) => x.person + ' (' + x.reason + ')').join('; '),
    );
  const where = destination(target);
  const event: History = {
    id: uid(),
    at: at.toISOString(),
    actor: s.user.displayName + (via ? ' (via ' + via + ')' : ''),
    action: ATTENTION,
    detail:
      'Asked ' + notified.map((n) => n.name).join(', ') + ' to look at this ' + label.toLowerCase(),
    recordId,
    recipients: notified.map((n) => n.email),
    requestedBy: me,
    link: { kind: where.section, id: where.id, label },
    ...(PRIVATE[target.topic] ? { privacy: PRIVATE[target.topic] } : {}),
  };
  return { event, notified, skipped };
}
