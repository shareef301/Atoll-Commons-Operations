// Separate from Supabase sign-in emails. No provider call is made unless enabled.
export function updatesConfigured() {
  return mailConfigured() && process.env.MAIL_UPDATES_ENABLED === 'true';
}
const validAddress = (value) =>
  /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value || '');
const transportReady = () =>
  !!process.env.RESEND_API_KEY &&
  validAddress(process.env.MAIL_FROM) &&
  validAddress(process.env.MAIL_REPLY_TO);
export function mailConfigured() {
  return process.env.MAIL_ENABLED === 'true' && transportReady();
}

// The workspace owner can test only the explicitly configured reply mailbox.
// A shared mailbox never needs workspace access to receive this message.
export function testRecipient(session) {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const mailbox = process.env.MAIL_TEST_TO?.trim().toLowerCase();
  if (
    process.env.MAIL_ENABLED !== 'false' ||
    process.env.MAIL_UPDATES_ENABLED !== 'false' ||
    !transportReady() ||
    !validAddress(mailbox) ||
    mailbox !== process.env.MAIL_REPLY_TO?.toLowerCase() ||
    !validAddress(owner)
  )
    return;
  if (
    session.data.mode === 'live' &&
    session.access.role === 'System owner' &&
    session.access.email === owner &&
    session.user.email.toLowerCase() === owner
  )
    return mailbox;
}
