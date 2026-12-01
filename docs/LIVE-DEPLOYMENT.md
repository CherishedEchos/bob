# Live deployment: Ninety3 Carpentry & Build at bob.cresaro.co

This is a **separate** Render web service from the sales demo (`bob`, free plan, `render.yaml`), and the demo stays exactly as it is. Reference config: `render.live.yaml`.

## 1. What to deploy

- **Code:** `main`. It now includes the tested pilot release, Overview as home, the simpler Jobs to price record, and the live-only switch `BOB_DEMO_WORKSPACES=off`. Without the switch, a new database also gets the two fictional demo workspaces, with logins using the public password `bob-demo`.
- **Runtime:** Node 22 (`NODE_VERSION=22`; the app needs Node ≥ 22.5 for its built-in SQLite).
- **Build command:** `npm ci && npm run build`
- **Start command:** `npx next start -p $PORT -H 0.0.0.0`
- **Health check path:** `/login`

## 2. Where everything is saved

- **One SQLite database file** holds accounts, sessions, invites, every record (jobs, customers, diary, leave, extras, Jobs to price) **and uploaded photos, videos and documents** (stored as blobs in the same file).
- There's no external database or object storage to create; Supabase isn't used by this release.
- **Create:** a Render persistent disk on the live service, mount path `/var/data`, 1 GB to start. Then set `BOB_DB_PATH=/var/data/bob.sqlite`.
- **Migrations:** none to run by hand. On every start Bob creates or updates its tables (additive only, versioned with `PRAGMA user_version`). `supabase/migrations` is for a future Supabase move and isn't used here.
- **Instance:** **Starter**, Render's lowest paid instance type (a persistent disk needs a paid instance).
  - Check the current price on Render's pricing page before choosing; disks are billed per GB on top.
  - Starter's memory is small; watch it during the pilot, as 60 MB video uploads are the heaviest thing Bob does.
- Services with a disk run as a single instance, and deploys briefly interrupt service.
- **Backups:** `docs/BACKUP-RESTORE.md`. Download from `/api/cresaro/backup` (Cresaro admins), or run `scripts/backup-db.cjs` in Render Shell.

## 3. Environment variables

| Name | Required | What it does | Where the value comes from |
|---|---|---|---|
| `NODE_VERSION` | Yes | Node 22 | Type `22` |
| `BOB_DB_PATH` | Yes | Where the database (records and files) lives | `/var/data/bob.sqlite` (on the disk) |
| `BOB_PERSISTENT_STORAGE` | Yes | Tells Bob the disk is permanent; without it owners see a "storage isn't permanent" warning | `true`, once the disk is attached |
| `BOB_DEMO_WORKSPACES` | Yes | **Live-only:** no fictional workspaces or demo logins are ever created | `off` |
| `BOB_SHOW_DEMO_LOGINS` | Yes | Hides "Try the demo" on the sign-in page (also hidden automatically when the setting above is `off`) | `false` |
| `BOB_WORKSPACES_FILE` | Yes | The workspace and its first users (Luke and Ryan, both owners) | `/etc/secrets/workspaces.json` (a Secret File, see step 4) |
| `BOB_PUBLIC_URL` | Yes | The address in invite links | `https://bob.cresaro.co` |
| `BOB_ENCRYPTION_KEY` | Yes | Encrypts connected-account tokens (email or accounting) | Render: **Generate** (or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) |
| `BOB_PLATFORM_ADMINS` | Yes | Cresaro staff who can download backups and see AI usage (customers never can) | Your own login email, e.g. `<you@cresaro.co>` |
| `ANTHROPIC_API_KEY` | Optional | Ask Bob uses Claude (otherwise Bob's built-in rules engine answers) | Anthropic Console → API keys: `<sk-ant-…>` |
| `ELEVENLABS_API_KEY` | Optional | Bob's spoken replies | ElevenLabs → Profile → API key: `<…>` |
| `BOB_MAIL_TRANSPORT`, `RESEND_API_KEY`, `BOB_MAIL_FROM` | Strongly recommended | Emails team invites and password reset links (otherwise Bob shows invite links to send by hand, and "Forgotten your password?" says to contact Cresaro) | Resend account with a verified sending domain: `resend`, `<re_…>`, `Ninety3 via Bob <invites@cresaro.co>` |
| `BOB_MAIL_ALLOWED_RECIPIENTS` | Optional | While testing: only these addresses or `@domains` can receive invite emails | e.g. `<you@cresaro.co>` |

**Leave unset on the live service:**
- `BOB_DEMO_LUKE_EMAIL`, `BOB_DEMO_LUKE_PASSWORD`, `BOB_DEMO_RYAN_EMAIL`, `BOB_DEMO_RYAN_PASSWORD`, `BOB_DEMO_PASSWORD`: these are demo-only;
- `BOB_INSECURE_COOKIES`: testing only.

**How production stays clear of demo features:**
- **Demo sign-ins and sample-data seeding:** `BOB_DEMO_WORKSPACES=off` means no demo workspaces or demo users exist. The sign-in page offers no demo, and `owner@ninety3.example` with `bob-demo` is refused.
- **Reset controls:** "Reset sample data" is refused by the server for any live workspace (it only works on `dataMode: "sample"`), and provisioned workspaces are always live.

## 4. Create the workspace, make Luke and Ryan Admins, invite them

There's no sign-up screen. The workspace is created from a Secret File when the service first starts:

1. Copy `docs/workspaces.ninety3-live.example.json` (name **"Ninety3 Carpentry & Build"**).
2. Replace `LUKE_LOGIN_EMAIL` and `RYAN_LOGIN_EMAIL` with the emails they'll sign in with.
3. Render → live service → **Environment → Secret Files → Add Secret File**: filename `workspaces.json`, paste the contents.
4. Within seconds of each start, Bob creates the empty live workspace and Team records for each person, and prints **one single-use invite link each** to **Logs**:
   - everyone listed in the file becomes an **Admin** (full access); `"owner"` and `"office"` both mean Admin;
   - this happens when the database is first opened. The sign-in page opens it, and Render's health check (`/login`) loads that page every few seconds, so keep the health check path as `/login`. (Before this fix, nothing opened the database until someone tried to sign in, so no links appeared in the logs after a deploy);
   - search the logs for `invite link for`;
   - each link expires after 7 days and works only for that email.
5. **Nothing is emailed.** Provisioning never sends email, even if email delivery is set up. You copy each link from the log and send it yourself, when you choose. Creating the workspace doesn't create accounts either: each person sets their own password when they open their link.
6. Lost link: add `"newLink": true` to that user in the Secret File and restart. **Remove it again once they've set up their account** (while it's there and they haven't signed up, every restart replaces their link). Once someone has set up their account, they're skipped.
7. Removing a temporary owner (e.g. a Cresaro test login): another owner opens **Team → that person → Remove access**. An owner can remove a co-owner, but never themselves and never the last owner. Also delete them from the Secret File.

Later invitations are made in the app: **Team → Invite someone** (name, email and access level). Access levels:
- **Admin:** everything, including money, settings, the team and permissions.
- **Staff:** the operational side: overview, the whole diary, jobs, enquiries, customers, tasks, materials, documents shared with the team, photos and Ask Bob. No money or commercially sensitive information (job values, quotes, invoices, payments, costs, prices, office-only files), no settings, no team management. Ask Bob follows the same rules.

Employee or Subcontractor is a separate choice (employment type) and doesn't change access. Older roles convert automatically on start-up: the old Admin becomes Admin, and My work only / Site team become Staff (the log says how many were converted).

Only an Admin can invite people or change access. In **Team**, tap a person to **Change access** (takes effect on their next click), **Remove access**, **Archive** (keeps their history), or **Delete permanently** (only when they have no history; their email can then be invited again). Nobody can change or delete their own access, and the last Admin can't be removed. Those *are* emailed, if `BOB_MAIL_TRANSPORT` is set up. Otherwise Bob shows the link and says plainly that nothing was sent.

## 4-support. Cresaro support access (platform administrators)

Cresaro staff are **not** team members of a customer's business. Anyone whose email is in `BOB_PLATFORM_ADMINS`:
- signs in at the normal sign-in page and lands on **/support** (or opens it from the account menu → **Cresaro support**);
- chooses a workspace and types a **reason**; the visit lasts up to 2 hours, with owner permissions;
- never appears on that business's team, diary, availability, assignment or member lists;
- is shown a blue "Cresaro support access" strip the whole time, with **Exit support**.

Every visit (who, which business, why, when it started and ended) is recorded twice: in the business's own **Activity**, which its owners can read, and in the **Recent support access** list on /support. Changes made during a visit show as "<name> (Cresaro support)". Removing someone from `BOB_PLATFORM_ADMINS` ends their access on their next click.

A platform admin listed in `BOB_WORKSPACES_FILE` is skipped (the log says so), so no team login or Team record is made for them. If one was added as a team member earlier, open **/support → Leave team, keep support access**. This removes them from the team and its lists. It's refused if it would leave the business with no owner, either signed up or with an unused setup link waiting.



- **Forgotten your password?** on the sign-in page emails a link that works once, for 60 minutes. The page gives the same answer whether or not the email has a login. Limit: 3 requests per email per hour. Choosing a new password signs that login out on every other device.
- If email isn't set up, or a link doesn't arrive, Cresaro can make a link by hand: Render → live service → **Shell**, then run `node scripts/reset-link.cjs person@example.com`. Give the printed link only to that person.
- Passwords are stored as scrypt hashes; nobody, including Cresaro, can see them.

## 4b. Email (invites and password resets)

Bob sends its own emails through **Resend** (resend.com). The free plan covers 3,000 emails a month (100 a day), far more than a small team needs. Set up:
1. Create a Resend account and **Domains → Add domain** `cresaro.co`.
2. Add the DNS records Resend shows (an MX and TXT record on `send.cresaro.co`, and a DKIM TXT record) at the DNS provider for `cresaro.co`. Wait for Resend to show **Verified**.
3. **API Keys → Create** (permission: Sending access, domain: cresaro.co).
4. On the live service add `BOB_MAIL_TRANSPORT=resend`, `RESEND_API_KEY=<the key>`, `BOB_MAIL_FROM=Bob <invites@cresaro.co>`. Don't set `BOB_MAIL_ALLOWED_RECIPIENTS` on the live service (it limits who can receive email, for testing only).
5. Test: Team → Invite someone, using your own email. The Team screen shows "Sent" only when Resend accepted it, and "Failed" with the reason otherwise.

## 5. Subcontractor access on this release

Implemented and tested in `d415bc5`, so it's included in `main`:

- **Team → Invite someone:** picks up existing crew profiles (their bookings stay attached), single-use links that expire after 7 days, resend and cancel, pending/accepted status, remove access.
- **Removing access** signs them out immediately (membership is re-checked on every request); their bookings and updates stay.
- **Subcontractors land on My work** and see only the jobs they're booked on: date, time, site address and directions, who they're working with, notes shared with the crew, files shared with the team, and adding photos or updates.
- **Enforced on the server:**
  - other jobs, office-only files and private notes return "not found";
  - the company data, diary and operations endpoints refuse them (403);
  - a direct link to a job sends them to My work;
  - **Ask Bob** refuses them at the route *and* inside the engine;
  - **file links** for another job, or office-only files, return 404.
  - Tests: `tests/pilot-access.test.ts`, `scripts/e2e-pilot-acceptance.cjs` (56 checks).
- **One sharing decision to review:** My work shows the customer's name and phone ("Call …") to the crew booked on a job.

## Click-by-click checklist

Nothing below is done for you. Each step is yours.

**B. Create the live service**
1. Render → **New + → Web Service** → connect **CherishedEchos/bob** → branch **main**.
2. **Name:** `bob-ninety3` · **Region:** Frankfurt · **Runtime:** Node.
3. **Build command:** `npm ci && npm run build` · **Start command:** `npx next start -p $PORT -H 0.0.0.0`.
4. **Instance type:** Starter (check the price shown).
5. **Advanced → Add Disk:** name `bob-data`, mount path `/var/data`, size 1 GB.
6. **Advanced → Health Check Path:** `/login`.
7. **Environment Variables:** add every "Required" row from the table in section 3.
8. **Secret Files → Add:** `workspaces.json`, with Luke's and Ryan's real emails (section 4).
9. **Create Web Service** and wait for **Live**.

**C. Domain**
1. Service → **Settings → Custom Domains → Add** `bob.cresaro.co`.
2. At the DNS provider for `cresaro.co`, add the **CNAME** Render shows (`bob` → `bob-ninety3.onrender.com`). Wait for Render to show the certificate as issued.

**D. Check it before inviting anyone**
1. Open `https://bob.cresaro.co/login`. There's no "Try the demo"; `owner@ninety3.example` with `bob-demo` must fail.
2. **Logs:** search `Created live workspace "Ninety3 Carpentry & Build"` and `invite link for` (one line per person who hasn't set up their account yet).
3. **Manual Deploy → Restart service.** Logs show **no new** links (the unexpired ones are kept), which proves the database survived the restart.
4. Sign in with your `BOB_PLATFORM_ADMINS` email if you have an account. Otherwise skip this and download a backup later from `/api/cresaro/backup` once you've been added. Keep the backup safe.

**E. When you're ready, and not before**
1. Send Luke his link, and Ryan his, yourself.
2. After they accept: Luke and Ryan are both shown as **Admin** in Settings → Team, and there's **no** "storage isn't permanent" strip.
