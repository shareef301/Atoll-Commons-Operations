# Atoll Commons Operations email notifications

This change prepares Resend for updates to shared Operations records. It starts with delivery off. The workspace owner can check **Organization & settings → Users & roles → Automatic email notifications** after deployment. That panel shows queued notices, requests accepted by Resend and requests that need attention. Acceptance alone cannot establish that a message reached an inbox.

## Who receives a notice

For automatic notices the server checks the signed-in account, responsibility for the update and current permission to see the record. It skips the editor and sends a separate message to each eligible login. It checks access again before contacting Resend, including after a worker claims a queued message.

| Change | Eligible recipients |
| --- | --- |
| Project, activity, milestone or recovery | Assigned leads, sponsors and responsible people with access. Participants and deputies also receive scoped project and activity notices. Owners and compliance staff receive project, recovery and blocker updates. |
| Membership, committee appointment, meeting or organization profile | System owners, compliance secretaries and linked current ExCo members. |
| Deadline, rule, filing or authority response | Owners, compliance secretaries, the linked Secretary and any responsible person with access. |
| Transaction, donation or asset | Owners, compliance secretaries and treasurers with finance access. |
| Dues or private follow-up | People with current permission to record dues, including authorized staff within their delegation. |
| Report review, approval, locking or export | Finance users and assigned approvers and auditors with access to that report. |
| Decision response | The owner, proposal author and Secretary with governance access. Closed requests and formal outcomes go to the authorized governance group. |
| Editorial review or correction | The owner and eligible author. ExCo members also receive notice when the text is ready. Changes to review policy reach users with communications access. |
| Issued resolution | Responsible managers receive progress. Eligible internal signers also receive final outcomes. Signing committees and letterhead changes go to managers. |
| Supporting evidence | Users responsible for the relevant area with access to the record. Private signature images and resolution PDFs are excluded from general evidence alerts. |
| Changed access assignment | The affected existing, enabled internal login. Creating an account sends no invitation. |

An automatic notice might say **A milestone needs review** with an **Open Operations** link. The recipient signs in to see the relevant records. The message leaves out names, record titles, amounts, votes, documents, signature images and private notes. A link grants no additional access.

The existing [governance review and release controls](governance-rollout.md) remain in force. ExCo requests, publication to general members and signature invitations use their own controls and can include content approved for those recipients. Automatic notices do not replace these actions. Draft edits, unsent resolutions, saved signatures and sample records do not trigger routine messages. There are no automatic dues reminders or retroactive notices for edits made while delivery was off. Supabase sign-in emails are separate.

## Checks before activation

1. Use the normal GitHub branch based on the deployed release. Review and test the patch before deploying. The existing workspace JSON stores the queue. No database migration is required.
2. Confirm each current ExCo appointment is linked to the correct login under **Users & roles**. An administrator account alone does not confer a vote. Full committee requests require all current seats to have verified login assignments.
3. Confirm the verified Resend domain, the From address and the monitored reply mailbox. Use a sending-only key restricted to the sending domain. Store the key only in Railway's server environment. Never include it in source, logs, chat or browser-exposed configuration.
4. Leave both switches off during preparation. Check for previously queued manual emails before enabling the worker. The addresses below are examples for confirmation.

```dotenv
APP_URL=https://ops.atollcommons.org
MAIL_FROM=notifications@atollcommons.org
MAIL_REPLY_TO=hello@atollcommons.org
MAIL_TEST_TO=hello@atollcommons.org
MAIL_ENABLED=false
MAIL_UPDATES_ENABLED=false
```

Store the sending key in Railway as `RESEND_API_KEY` with both switches explicitly set to `false`. Sign in to the live workspace as the system owner and open **Users & roles**. Review the queued counts and the address on the test button. When authorized, choose **Send a test** once. The signed-in owner must match `OWNER_EMAIL`. The sole recipient is `MAIL_TEST_TO`, which must match `MAIL_REPLY_TO`. A general correspondence mailbox needs no login. The test never processes queued notices. Check Resend and the mailbox before extending use.

After approval for wider delivery, set `MAIL_ENABLED=true` to start delivery for existing explicitly requested emails. Setting `MAIL_UPDATES_ENABLED=true` as well enables automatic notices on new changes in the live workspace. The test button is unavailable while either switch is on.

To pause all outgoing Operations email, set `MAIL_ENABLED=false` and apply the Railway change. This pauses the queue. To stop automatic notices while retaining explicit workflows, set `MAIL_UPDATES_ENABLED=false`. Pending automatic notices are cancelled when the active worker checks them. Neither switch recalls mail already handed to Resend.

## Testing without email

Run these commands in an isolated checkout using the project's Node version and locked dependencies.

```sh
npm run check
npm test
npm run build
npm run test:railway
```

The standalone test uses local SQLite data, synthetic logins and an intercepted Resend request with a placeholder key. It checks permission boundaries, repeat saves, restart recovery, links and edits after the delivery worker runs. Unit tests cover disabled switches, changed authorizations, private drafts, safe message content and retries.

Delivery jobs are written alongside the edit. Retries reuse the same request and key. The worker stops after three attempts or a 23-hour retry window. Check the Resend log before replacing a notice marked **Needs attention**. A receipt from the worker updates delivery status without invalidating an otherwise current editing session. Concurrent changes to actual records still require a refresh.
