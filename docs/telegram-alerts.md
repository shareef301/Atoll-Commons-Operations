# Telegram alerts

People can choose to get a Telegram message when something needs them. Nobody gets messages unless they connect their own Telegram, and each person can pause, choose categories or disconnect at any time.

## What is sent

| Category | Who gets it | When it stops |
| --- | --- | --- |
| Signature requests | The signatory whose turn it is | They sign or decline, or the resolution is voided |
| ExCo responses | Each ExCo member on an open request | They respond, or the request closes or passes its due date |
| Draft reviews | Each ExCo reviewer of a member update awaiting review (not the author) | They approve or request changes |
| Resolution outcomes | The person who sent a resolution | Sent once when it is fully signed or declined (within 14 days) |
| Expense claims | Treasurer and full-access roles for claims waiting on them (never their own); the claimant (and whoever submitted it on their behalf) when their claim is approved, not approved or repaid | The claim is decided, or 14 days after the outcome |
| Meeting invitations and reminders | Attendees of meetings the organiser chose to send on Telegram (not the organiser). The invitation has Yes / Maybe / No buttons that save the reply; reminders go out at the times chosen (1 week, 1 day, 1 hour or 15 minutes before), only the latest one due, with a Join button for online meetings. Moving a meeting asks again; cancelling tells everyone who had not declined | They reply (invitation), decline, or the meeting starts |
| Requests to take a look | People a colleague named directly (in ChatGPT with `notify_people`) who can see the record | Sent once per request (within 14 days). Names only the type of record and who asked |

Alerts follow the same rules as the in-app inbox. Each alert is sent once; a new version of a request alerts again. A message holds only the item's title, a short detail line and an **Open in Atoll Commons** button. People sign in to read and act, so Telegram never holds resolution text, decision papers or member data. Alerts are sent only for organization records, never for the sample workspace.

## Turn it on (system owner)

1. In Telegram, message **@BotFather**, send `/newbot`, and choose a name (for example *Atoll Commons Alerts*) and a username ending in `bot`. Copy the token.
2. In Railway, add these variables to the service and redeploy:

   | Variable | Value |
   | --- | --- |
   | `TELEGRAM_ENABLED` | `true` |
   | `TELEGRAM_BOT_TOKEN` | The token from BotFather |

3. On start-up the app registers its webhook (`https://ops.atollcommons.org/api/telegram/webhook`) with a secret derived from the token, and checks for new alerts every 20 seconds.

There is no database migration. Links are stored with the organization records and are never sent to browsers, the ChatGPT connector or exports.

## Connect (each person)

1. In the app, click **Telegram alerts** under your name in the sidebar.
2. Click **Connect Telegram**. Telegram opens the bot.
3. Press **Start**. The bot confirms the account it is linked to.
4. Back in the app, refresh the page. Choose categories, send a test message, pause or disconnect there.

The connect link is personal, works once and expires after 15 minutes. Items already waiting when you connect are not pushed; only new ones are. In Telegram, `/stop` pauses alerts for that chat and `/status` shows what is connected.

## Safety notes

- Only private chats can connect. Group chats are ignored.
- A disabled account cannot connect, and its existing link stops receiving alerts.
- If someone blocks the bot, the link pauses itself and shows why on their page.
- Rotating the bot token in BotFather changes the webhook secret. Redeploy with the new token.

## Direct messages

Anyone except general members can write a message and send it to the Telegram of workspace users who connected Telegram: from the profile menu (**Message people on Telegram**), from **Users & access**, or from ChatGPT with `send_telegram_message`. Up to 20 people and 1500 characters at a time, and 60 recipients an hour per sender. People who paused alerts or never connected are skipped and listed. Replies are not relayed, so the message says who to answer. Each delivered message, with its text and recipients, is kept in the audit log.
