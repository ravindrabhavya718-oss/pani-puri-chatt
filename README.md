# Chatori Gali — Customer Loyalty

Mobile-first QR loyalty app for Chatori Gali Pani Puri & Chaat. The existing React/Vite frontend is hosted on GitHub Pages; Supabase provides Google authentication, PostgreSQL, row-level security, purchase approvals, and scheduled expiry.

## Live Site and QR

- Customer entry: <https://ravindrabhavya718-oss.github.io/pani-puri-chatt/>
- Protected vendor console: <https://ravindrabhavya718-oss.github.io/pani-puri-chatt/#/vendor>
- The permanent customer QR encodes exactly: <https://ravindrabhavya718-oss.github.io/pani-puri-chatt/?qr=CHATORI-COUNTER-01>
- Its immutable token is `CHATORI-COUNTER-01`. Do not regenerate, replace, rotate, reprint from a different URL, or alter this QR during application changes, migrations, or deployments. If its database record is unavailable, restore the original record; do not generate a substitute.
- The app uses hash routing so refreshes work on GitHub Pages without exposing the vendor page as the default destination.

The QR only starts a purchase request. A vendor must confirm the purchase before a stamp is issued.

## Customer Welcome and Registration

Opening the unchanged permanent QR starts three sequential illustrated scenes with animated camera motion, crossfades, captions, and a **Skip Intro** control. After the final welcome scene, the customer entry screen collects a first-time customer's name and offers Google sign-in. No background music is used.

The entered name is held in the browser session only until Google authentication completes. The authenticated customer's existing profile is loaded first; the name is saved only when that profile has no name. Returning customers keep their existing profile and loyalty card, and an already signed-in customer scanning the QR goes directly to their card.

## Vendor Dashboard and Customer QR

The protected dashboard route is `/#/vendor`:

<https://ravindrabhavya718-oss.github.io/pani-puri-chatt/#/vendor>

To access it:

1. Provision the vendor's Google account as described in **Supabase Setup** below.
2. Sign out of any customer account.
3. Open the public customer site and select **Vendor / Admin dashboard sign-in** below the Google sign-in button.
4. Choose the provisioned Google account and continue. Authorized vendors are sent to the dashboard. Unprovisioned accounts stay on the customer page and cannot access vendor operations.

An already-authorized vendor also has a **Vendor Dashboard** link in the signed-in navigation. Direct visits, refreshes, and unknown routes do not bypass the route guard; database RPCs independently enforce vendor authorization.

The dashboard's **QR Code Management** section displays the original permanent QR only when its existing token record is present. It never creates or rotates a QR. Use **Download QR PNG** to save the image, **Copy Customer URL** to copy the immutable entry URL, or **Print QR Placard** to print a placard containing only the customer-facing QR. If the record is missing, the dashboard warns the vendor and requires the owner to restore the original; it does not offer a replacement.

The GitHub Pages deployment workflow runs the QR invariant test before building. It checks the fixed token and exact customer entry URL. Do not edit those constants or the canonical URL without explicit owner authorization.

## Loyalty Rules

- Google sign-in creates or reuses one Supabase account. First-time customers save their name before using the card.
- One pending purchase request is allowed per customer. It expires after 15 minutes.
- A vendor-authenticated account must approve the request; customers cannot approve requests, including their own.
- Approval issues one stamp with a database timestamp. The database enforces a 12-hour per-customer cooldown atomically.
- Each stamp expires individually 10 days after issue. The existing hourly `pg_cron` job expires stamps, pending requests, and vouchers; card reads also process expiry.
- Five active stamps automatically become one cryptographically random voucher. Vouchers expire after 30 days and can be redeemed once by a vendor.

Customer card reads are scoped to the authenticated user. Direct table writes and the former PIN-based role elevation and public stamp/reward RPCs are disabled by the additive secure migration.

## Supabase Setup

1. Configure GitHub Actions repository secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. These are the public Supabase URL and anon/publishable key; never put the service-role key or Google client secret in Vite environment variables.
2. Set Supabase **Authentication → URL Configuration → Site URL** to:
   `https://ravindrabhavya718-oss.github.io/pani-puri-chatt/`
   Add that same URL to the redirect allowlist.
3. Configure Google as an Authentication provider in Supabase. Keep the Google OAuth client secret in Supabase.
4. Link the project and inspect the migration history:
   ```bash
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase migration list --remote
   ```
5. Apply the migrations:
   - On a new Supabase database, run `npx supabase db push --linked`.
   - This project's existing production database already contains the first two baseline migrations' schema, but may not have their migration-history rows. **Do not push those baseline migrations again** if the schema already exists. After verifying the existing tables, functions, policies, and cron job, register the two baseline versions as applied, then push the new additive migration:
     ```bash
     npx supabase migration repair --status applied 20261216000001 20261216000002 --remote --yes
     npx supabase db push --remote
     ```
     Do not run the repair command on a fresh database or before confirming the baseline schema is present.
     The pending QR-preservation migration (`20261217000003`) checks that the original active, non-expiring `CHATORI-COUNTER-01` row exists and aborts if it does not. It does not update, deactivate, delete, or recreate QR rows. Review the migration list and that precondition before applying it.
6. Securely provision the first trusted administrator from Supabase **Authentication → Users → select the administrator account → Edit app metadata** by setting:
   ```json
   {"role":"admin"}
   ```
   Promote the actual stall-owner account the same way, using:
   ```json
   {"role":"vendor"}
   ```
   Only a Supabase administrator can edit `app_metadata`; never set `role` in user metadata, add a public PIN, or expose a service-role key. Have the user sign out and back in to refresh the trusted app-metadata claim. Assign the `admin` role only to a trusted administrator.
7. Push to `main` or run **Actions → Deploy to GitHub Pages → Run workflow**.

The existing production database has been inspected previously and its baseline schema was found without recorded migration-history rows. Re-check the current project before any production migration operation; database changes preserve customer rows, while the security migration resets legacy profile roles to `customer` until trusted app-metadata vendor roles are assigned.

### Expiry Edge Function (Optional)

The database cron job is preferred. If using the Edge Function instead, set a private random secret and deploy:

```bash
npx supabase secrets set CRON_SECRET="REPLACE_WITH_A_RANDOM_SECRET"
npx supabase functions deploy expire-stamps
```

Configure the external scheduler to `POST` to the function URL with the `x-cron-secret` header. The function rejects requests when the secret is missing or incorrect. Never send the service-role key to a browser or external scheduler.

Example request (the anon key is public; the cron secret is private):

```bash
curl -X POST "$SUPABASE_URL/functions/v1/expire-stamps" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "x-cron-secret: $CRON_SECRET"
```

## Local Development and Checks

```bash
npm ci
npm run dev
npm test
npm run build
```

Without Supabase configuration the app displays a local preview only; it deliberately does not issue simulated stamps, purchase approvals, or vouchers. Keep `.env.local` private and untracked. `.env.example` contains placeholders.

For local Supabase development, use Docker Desktop and run:

```bash
npx supabase start
```

Then copy `.env.example` to `.env.local`, configure the local Supabase URL and anon key, and configure Google OAuth in the local Supabase Auth settings.
