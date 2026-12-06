# Deploying Splitr (free, for phones and laptops)

This guide puts Splitr online at a URL like **`https://splitr-yourname.web.app`**. Everyone in your group can open it on a phone or laptop, install it like an app, and see the same data, synced live.

**Cost: $0.** It runs on Firebase's free **Spark plan**. That plan has **no credit card and no billing account**, so you can't be charged even by accident. The worst case is that if a daily free limit is hit, the app stops syncing until the limit resets the next day (see [Free-tier limits](#free-tier-limits-and-why-20-people-fit-easily)).

| Piece | Service | Free? |
|---|---|---|
| Website + app files | Firebase Hosting | ✅ Spark plan |
| Login (Google + "continue without account") | Firebase Authentication | ✅ Spark plan |
| Database (groups, expenses, payments) | Cloud Firestore | ✅ Spark plan |
| Security | `firestore.rules` (in this repo) | ✅ |

---

## One-time setup (about 20 minutes)

You need: a Google account, Node.js 20.19 or newer (CI uses 22) (`node -v`), and this repo.

### 1. Create the Firebase project
1. Go to <https://console.firebase.google.com> and click **Create a project**.
2. Name it, e.g. `splitr-yourname`. The **project ID** shown under the name becomes part of your URL. Write it down.
3. Google Analytics: **turn it off** (not needed).
4. When the project opens, check the plan badge at the bottom-left. It should say **Spark (no-cost)**. If anything ever asks you to "upgrade to Blaze", say **no**.

### 2. Create the database
1. Left menu → **Build → Firestore Database → Create database**.
2. Edition: **Standard**.
3. Location: pick the one **closest to your group** (e.g. `asia-south1` (Mumbai), `europe-west1`, `us-central1`). **This can't be changed later.**
4. Choose **Start in production mode**. Our own rules replace the defaults in step 6.

### 3. Turn on sign-in
1. Left menu → **Build → Authentication → Get started**.
2. **Sign-in method** tab:
   - **Google** → Enable → choose your email as the support email → Save.
   - **Anonymous** → Enable → Save. This powers "Continue without account".

### 4. Register the web app and copy its keys
1. **Project settings** (⚙️ next to "Project Overview") → **General** → scroll to **Your apps** → click the **`</>`** (Web) icon.
2. Nickname: `splitr-web`. Leave "Firebase Hosting" unchecked (we set it up in step 6). Click **Register app**.
3. You'll see a `firebaseConfig = { ... }` block. In the repo folder run:
   ```bash
   cp .env.example .env.local
   ```
   Then copy each value into `.env.local`:
   ```ini
   VITE_FIREBASE_API_KEY=AIza...
   VITE_FIREBASE_AUTH_DOMAIN=splitr-yourname.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=splitr-yourname
   VITE_FIREBASE_STORAGE_BUCKET=splitr-yourname.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
   VITE_FIREBASE_APP_ID=1:1234567890:web:abc123
   ```
   > These keys are **not secret**. They're built into the web page and everyone can see them. What protects your data is `firestore.rules`. `.env.local` is git-ignored anyway.

### 5. Connect this folder to your project
```bash
npm install
npx firebase login          # opens a browser, sign in with the same Google account
npx firebase use --add      # pick your project, type "default" as the alias
```
This creates a small `.firebaserc` file naming your project. Git ignores it on purpose: the project name is also your app's address (`<project>.web.app`), so keeping it out of a public repo keeps the address private.

### 6. Deploy
```bash
npm run deploy
```
This builds the app and uploads three things: the website, the **security rules**, and the database index config. When it finishes it prints your URL:

```
✔  Deploy complete!
Hosting URL: https://splitr-yourname.web.app
```

### 7. Allow Google sign-in from your site (required, once)

On phones, browsers block sign-in that hops between two websites, so Splitr signs people in on the same site they opened (`splitr-yourname.web.app`). Google has to be told that site is allowed:

1. Open the [Google Cloud console credentials page](https://console.cloud.google.com/apis/credentials) and pick your project.
2. Under **OAuth 2.0 Client IDs**, open **Web client (auto created by Google Service)**.
3. Under **Authorized redirect URIs**, add both of these, then **Save**:
   - `https://splitr-yourname.web.app/__/auth/handler`
   - `https://splitr-yourname.firebaseapp.com/__/auth/handler` (usually already there)

It can take a few minutes to apply. Without it, Google shows **"Error 400: redirect_uri_mismatch"** when someone signs in.

Open your URL and you're live 🎉

---

## Automatic deploys (optional, recommended)

Once set up, every merge to `main` goes live by itself: GitHub runs lint, unit tests, the build and the security-rules tests, and deploys the site and rules only if all of them pass. It costs nothing: GitHub Actions is free for public repos, and deploying uses no Firebase quota.

One-time setup (about 10 minutes):

1. **Create a deploy key.** [Google Cloud console → IAM & Admin → Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts) → your project → **Create service account**, name it `github-deploy`. Give it the roles **Firebase Admin** and **Service Usage Consumer**. Then open it → **Keys → Add key → Create new key → JSON**. A `.json` file downloads.
2. **Add it to GitHub.** Your repo → **Settings → Secrets and variables → Actions → Secrets → New repository secret**. Name: `FIREBASE_SERVICE_ACCOUNT`. Value: the whole contents of the `.json` file. Then **delete the downloaded file**: anyone with it can deploy to your project.
3. **Add the app config.** Same **Secrets** tab → add six more secrets with the same names and values as your `.env.local`: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. They must be *secrets*, not variables: a public repo's Actions logs are public, and GitHub hides secret values there as `***`. Three of them contain your project name, which is your app's address.
4. *(Optional)* **Approve each deploy by hand.** Settings → **Environments → production → Required reviewers** → add yourself. Each deploy then waits for your click.

Deploys show under the repo's **Actions** tab. To redeploy without a code change, open **Deploy → Run workflow**. If a missing setting would produce a broken build, the run stops and names the setting instead of deploying.

**Keyless deploys (recommended, once the above works).** The key in `FIREBASE_SERVICE_ACCOUNT` never expires, so anyone who ever got it could deploy, including new security rules. With *Workload Identity Federation*, each deploy instead swaps GitHub's short-lived token (from this repo's `main` branch only) for Google credentials that last an hour, and no key is stored anywhere. The workflow switches over by itself once two variables are set. In [Cloud Shell](https://shell.cloud.google.com) (about 10 minutes):

```bash
PROJECT_ID=your-project-id          # the project's ID, not its number
REPO=anpixelartist/Splitr
SA=github-deploy@$PROJECT_ID.iam.gserviceaccount.com
PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project=$PROJECT_ID
gcloud iam workload-identity-pools create github --project=$PROJECT_ID --location=global --display-name=GitHub
# Only this repo's main branch may sign in
gcloud iam workload-identity-pools providers create-oidc splitr --project=$PROJECT_ID --location=global \
  --workload-identity-pool=github --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping='google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref' \
  --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding $SA --project=$PROJECT_ID --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

echo "GCP_WIF_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/splitr"
echo "GCP_WIF_SERVICE_ACCOUNT=$SA"
```

Add the two printed values as repository **variables** (Settings → Secrets and variables → Actions → **Variables**) and run **Actions → Deploy → Run workflow**. When the log says *"Signed in without a key"*, finish up:
- **delete the `FIREBASE_SERVICE_ACCOUNT` secret**;
- in the Cloud console, open the `github-deploy` service account → **Keys** → delete its key.

While you're there, the account only needs **Firebase Hosting Admin**, **Firebase Rules Admin** and **Service Usage Consumer**: swap out the broader **Firebase Admin** role.

**Feature switches.** Some features ship switched off and are turned on with a repository *variable* (not a secret): **Settings → Secrets and variables → Actions → Variables → New repository variable**, then **Actions → Deploy → Run workflow** to rebuild.

| Variable | Value | Turns on |
|---|---|---|
| `VITE_UPI_SHARE` | `1` | Sharing a UPI receipt to Splitr from PhonePe, Paytm, BHIM, super.money or Google Pay ([docs/upi-capture/vision.md](docs/upi-capture/vision.md)). Read on the phone; nothing is uploaded. It is on in production; delete the variable and redeploy to turn it off. |

**Undo a bad release:** Firebase console → **Hosting → Release history** → **Roll back** on the previous release (instant). Then revert the commit on `main` so the next deploy doesn't bring it back.

---

## Using it on phones and laptops

Send everyone the URL. Each person:

- **Android (Chrome):** open the URL → menu ⋮ → **Add to Home screen / Install app**.
- **iPhone (Safari):** open the URL → Share button → **Add to Home Screen**.
- **Laptop (Chrome / Edge):** click the install icon in the address bar, or just bookmark it.

**Accounts:** ask everyone to tap **Sign in with Google**. That way the same account works on their phone *and* laptop. "Continue without account" works too, but that profile stays on one device. People can upgrade later from **Profile → Sign in with Google** and keep all their groups.

**Groups:** create a group, then tap the **share** icon in the group header. It sends a link (`…/group/ABC234`) that opens a "Join group" screen. People can also type the 6-character code on the home screen.

**Offline:** the app opens and works offline. New expenses are saved on the device and sync automatically when the connection comes back. Joining a group needs a connection.

---

## Updating the app later

After changing code:
```bash
npm test            # app logic tests
npm run deploy      # build + upload
```
Installed apps pick up the new version automatically the next time they're opened (sometimes it takes closing and reopening once).

Also run `npm run lint` and `npm run test:rules` (needs Java 11+) before deploying; CI does both.

Only the rules changed? `npx firebase deploy --only firestore:rules` is faster.

---

## Free-tier limits (and why 20 people fit easily)

Spark plan quotas (check current numbers at <https://firebase.google.com/pricing>):

| Resource | Free limit | Expected use, ~20 people |
|---|---|---|
| Firestore document reads | 50,000 / day | ~3,000–10,000 / day |
| Firestore writes | 20,000 / day | < 500 / day |
| Firestore deletes | 20,000 / day | a handful |
| Firestore storage | 1 GiB | < 5 MB (an expense is ~0.5 KB) |
| Hosting storage | 10 GB | ~1 MB per deploy |
| Hosting transfer | 360 MB / day | ~1 MB per person per new version (then cached) |
| Authentication (Google + anonymous) | free | 20 users |

Why reads stay low: the app keeps an offline copy of your data, so reopening it only downloads what changed. Opening a group costs about one read per expense, plus a couple more for the security check.

**If a limit is ever hit:** syncing pauses (saves show "Couldn't save…") until the quota resets at midnight US Pacific time. Data on devices isn't lost. To see usage: Firebase console → **Firestore Database → Usage**.

**No automatic backups** on the free plan. For a group of friends that's normally fine. If you want a copy, the Firebase console lets you browse every document.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Yellow banner **"Local-only mode"** on the live site | `.env.local` was missing or incomplete when you ran `npm run deploy`. Fix it and deploy again. |
| **Google sign-in fails** with `auth/unauthorized-domain` | Authentication → **Settings → Authorized domains** → add the domain you opened the app on. `*.web.app`, `*.firebaseapp.com` and `localhost` are there by default. |
| Google shows **"Error 400: redirect_uri_mismatch"** | Step 7 is missing: add `https://<the site you opened>/__/auth/handler` to the OAuth client's *Authorized redirect URIs*. |
| You pick a Google account, come back, and **nothing changes** (or a "Google sign-in didn't finish" banner) | The app was served from somewhere other than Firebase Hosting (`*.web.app` / `*.firebaseapp.com`), so sign-in still hops between sites. Set `VITE_FIREBASE_AUTH_DOMAIN` to the domain you serve from, do step 7 for it, and deploy again. On Firebase Hosting this is automatic. |
| "Couldn't save…" / permission errors | Make sure the rules are deployed: `npx firebase deploy --only firestore:rules`. |
| People see an old version | Close the app fully and reopen it. On a laptop, refresh with Ctrl+Shift+R. |
| "Could not start a session" on first open | The very first launch needs internet (to create the account). After that it works offline. |

---

## Developing locally

```bash
npm run dev                # with .env.local → uses your real Firebase project
                           # without it      → "local-only mode", data stays in the browser
npm test                   # unit tests (money, splits, receipts, ...)
npm run test:rules         # security-rules tests (needs Java 11+, uses the Firestore emulator)
```

**Testing without touching real data** (needs Java):
```bash
npx firebase emulators:start --only auth,firestore --project demo-splitr
VITE_USE_EMULATORS=true npm run dev     # in a second terminal
```
The emulator has a fake Google sign-in, so you can test everything.

**Trying it on your phone while developing:** run `npm run dev -- --host` and open the printed `http://192.168.x.x:5173` address on a phone on the same Wi-Fi. "Continue without account" works there. For Google sign-in, add that IP under Authentication → Settings → Authorized domains.

---

## AI assistant connector (optional)

Splitr can also be used from Claude, ChatGPT and other AI assistants through a small connector in [`mcp/`](mcp/README.md). It is a separate Cloudflare Worker (free plan), not part of this build, and it signs people in with the same Firebase project. Setup, deploy and how to add it to each assistant: [mcp/README.md](mcp/README.md).

---

## Visit statistics (optional)

`stats/` is a small Cloudflare Worker that counts visits to the website and the app and shows them on a password-protected dashboard. It uses no cookies and stores no IP addresses: a visitor is a hash that changes every day. It runs on the free Workers and D1 plans.

```bash
cd stats && npm install
npx wrangler d1 create splitr-stats        # paste the database_id into wrangler.jsonc
npx wrangler d1 execute splitr-stats --remote --file schema.sql
npx wrangler secret put DASH_PASSWORD      # the dashboard password
openssl rand -base64 32 | npx wrangler secret put SESSION_KEY
npx wrangler deploy
```

Then set the repository variable `VITE_STATS_URL` to the worker's address so the deployed app sends visits, and list the website and app addresses in `ORIGINS` in `wrangler.jsonc`. Raw events are kept for 7 days. A nightly job folds them into daily totals, which are kept.

---

## Alternatives considered

- **Vercel / Netlify / Cloudflare Pages** could host the website for free too, but you'd still need Firebase for login and the database. Hosting on Firebase keeps everything in one console, and serving the sign-in handler from the same domain makes Google sign-in more reliable on iPhones.
- **Supabase** (free tier) would mean rewriting the data layer, and free projects pause after a week without use. Not worth it here.
