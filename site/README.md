# DevFlow's website

The landing page, the privacy policy, and a small API that keeps the email people leave before they download.
It runs as a Cloudflare Worker at https://devflow.prodigycorp.workers.dev: the page is built with Vite (three.js
for the 3D) and served as the Worker's static assets, the Worker answers `/api/*` and `/download/*`, and the emails live in a D1
database.

```
index.html, src/         the landing page: styles, behaviour, the 3D hero and logo
public/                  served as is: privacy.html (with its own style.css), fonts, images
worker/index.js          the Worker: `/api/*` and `/download/*` to the handlers below, the rest to the page
worker/download.js       POST /api/download: saves the email, answers with the download from the latest release
worker/apk.js            GET /download/<name>.apk: the Android app from this repo, as a named Android file
worker/signups.js        GET /api/signups with the admin token: every signup as CSV
schema.sql               the signups table
wrangler.jsonc           the Worker, its assets, the D1 binding, and which repo the downloads come from
```

## First deploy

```sh
cd site
npm install
npx wrangler login
npx wrangler d1 create devflow-site          # put the printed database_id in wrangler.jsonc
npm run db:init                              # creates the table in the real database
npm run deploy
npx wrangler secret put ADMIN_TOKEN          # a long random string
```

After that, `npm run deploy` is all a change needs. A domain of your own can be added to the Worker in the
Cloudflare dashboard (Settings, Domains and routes).

## Downloads

Each download button asks `/api/download`, which reads the latest release of `GITHUB_REPO` and picks the file
by its name: `*setup.exe` or `*.exe` (Windows), `*.msi`, `*.AppImage`, `*.deb`, `*.rpm`, and for the extension
a `.zip` with `extension` or `chrome` in its name. The Android app is
a file in this repo, named by `ANDROID_APK` in `wrangler.jsonc`: for a new version put the APK in `downloads/`, push it,
change `ANDROID_APK` and deploy. (It is too big for the Worker's assets, 25 MB at most, so `worker/apk.js` passes it on from GitHub with the file type and name phones need.) While the release has no such file, people are sent to the
release page. Once DevFlow is on the Chrome Web Store, set `CHROME_WEB_STORE_URL` in `wrangler.jsonc` and the
extension button goes there.

## The list of emails

```sh
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://devflow.prodigycorp.workers.dev/api/signups > signups.csv
```

`updates` is 1 for people who asked to hear about new versions; only write to those.

## Working on it

```sh
npm run dev              # the page alone, with hot reload (the download API isn't there)
npm run db:init:local    # once: the table in a local database
npm run preview          # build, then the page and the API together on http://localhost:8787
```

For the CSV export locally, put `ADMIN_TOKEN=something` in `site/.dev.vars`.
