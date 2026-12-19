# Microsoft sign-in for Atoll Commons

Use two browser tabs. Keep the client secret in the administrator dashboards. Do not put it in chat, screenshots, GitHub, or Railway.

## 1. Register the website in Microsoft

In the [Microsoft Entra admin center](https://entra.microsoft.com/), select the **Atoll Commons** directory. Confirm the tenant ID on **Entra ID → Overview**.

```text
4f0bba96-7197-48db-a079-ed54c45571cd
```

Under **App registrations**, choose **New registration**. If you already registered this website, open that app and check its settings.

- Name the app **Atoll Commons Operations**.
- Choose **Accounts in this organizational directory only**.
- Set **Redirect URI** to **Web** and paste the following address. Then select **Register**.

```text
https://ptltikcttzlpcesczcve.supabase.co/auth/v1/callback
```

### Check email verification

Supabase uses the Microsoft email address when linking an existing user. Follow the [Supabase instructions for verified domains](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure#guarding-against-unverified-email-domains).

Open the registration's **Manifest** and download a backup. In a new registration with no optional claims, replace only the value of `optionalClaims` with the following object. If there are existing entries, preserve them and add only missing claims. Save the manifest.

```json
{
  "idToken": [
    { "name": "xms_edov", "source": null, "essential": false, "additionalProperties": [] },
    { "name": "email", "source": null, "essential": false, "additionalProperties": [] }
  ],
  "accessToken": [
    { "name": "xms_edov", "source": null, "essential": false, "additionalProperties": [] }
  ],
  "saml2Token": []
}
```

## 2. Connect Microsoft to Supabase

1. Open [Supabase sign-in providers](https://supabase.com/dashboard/project/ptltikcttzlpcesczcve/auth/providers) in the other tab. Choose **Azure (Microsoft)**.
2. Copy the **Application (client) ID** from the Entra app's **Overview** into **Client ID**.
3. In Entra, go to **Certificates & secrets → Client secrets → New client secret**. Choose an expiration date and set a reminder to rotate it before expiry. Copy the new **Value** directly into **Client Secret** in Supabase. The **Secret ID** is a different field.
4. For **Azure Tenant URL**, use the address below to restrict sign-in to the Atoll Commons directory.

```text
https://login.microsoftonline.com/4f0bba96-7197-48db-a079-ed54c45571cd
```

5. Enable Azure and select **Save**. Keep email sign-in enabled.
6. Under **Authentication → URL Configuration**, check that the website's return address is allowed.

```text
https://ops.atollcommons.org/auth/callback
```

## 3. Sign in

After 30 seconds, refresh [Atoll Commons Operations](https://ops.atollcommons.org/signin). On a trusted device, you can tick **Keep me signed in on this device**. Choose **Sign in with Microsoft** and use your individual work account. Leave the website's password field empty.

Microsoft verifies the account. The workspace still checks the approved email address, active session and existing Supabase user ID. An administrator must grant access separately for a different address. A shared mailbox should be accessed through the user's own account as described in [Microsoft's guidance](https://learn.microsoft.com/en-us/microsoft-365/admin/email/about-shared-mailboxes).

If the button is missing, confirm the provider was saved in the correct project and reload. For a redirect error, check the two different URLs above. To turn the option off, disable Azure in Supabase. The website rechecks the setting within 30 seconds on the next sign-in page load.
