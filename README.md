# Within

[![CI](https://github.com/priyanshupathak32/within/actions/workflows/ci.yml/badge.svg)](https://github.com/priyanshupathak32/within/actions/workflows/ci.yml)

**Live app: [within-nu.vercel.app](https://within-nu.vercel.app)**

Set a monthly limit for each kind of spending, log what you spend, and see at month end which limits held and which didn’t.

![This month: what is left, a form to add an expense, and each category against its limit](docs/month.png)

## What it does

- **Log an expense in seconds.** Pick a category, type the amount, done. You see straight away what is left of that limit.
- **Know your pace.** The month bar compares spending with the date and says how much a day you can still spend.
- **Review the month.** See where you went over and by how much, next to the five months before it.
- **Set limits that fit.** When a limit keeps failing, Within suggests a realistic one. Past months keep the limits they had.
- **Keep your data yours.** Search, edit, undo, export to CSV, or delete the whole account.

It works on phones and in light and dark mode, and supports 11 currencies.

![Month-end review: categories against their limits, a suggested change, and six months side by side](docs/review.png)

<p>
  <img src="docs/phone-month.png" width="280" alt="This month on a phone, in dark mode">
  <img src="docs/phone-review.png" width="280" alt="The review on a phone, in dark mode">
</p>

The people and amounts in these pictures are made up.

## Built with

Next.js, React and TypeScript, with Postgres for storage and any SMTP service for email. The live app runs on Vercel, Neon and Brevo.

| Folder | What is in it |
| --- | --- |
| `app` | Pages, and the API under `app/api/v1` |
| `components` | Screens and forms used by the pages |
| `lib` | Budget rules, sign-in, database access |
| `migrations` | Database changes, applied in order |
| `tests`, `e2e` | API and browser tests |

## Run it yourself

With Docker:

```sh
docker compose up --build
```

Open http://localhost:3000. Emails the app sends appear at http://localhost:8025.

Without Docker, using your own Postgres 15+ and Node 22+:

```sh
npm install
cp .env.example .env     # then set DATABASE_URL
npm run migrate
npm run dev
```

With `SMTP_URL` empty, confirmation and reset links print in the terminal.

## Put it online

You need a host that runs Node or Docker, a Postgres database, an SMTP account and a domain with HTTPS.

1. Set the variables in `.env.example` on the host. `APP_URL` must be the exact public `https://` address: sign-in rejects requests from any other origin.
2. Run `npm run migrate` (in the image: `node scripts/migrate.mjs`) before starting each new version. It is safe to run repeatedly.
3. Start the app: `docker build` and run the image, or `npm run build && npm start`.
4. Point the host's health check at `/api/health`.

The database user that runs migrations must be allowed to create roles. If the app connects as a different user, grant it the restricted role (`grant within_app to <user>`) and read/write access to `users`, `sessions`, `email_tokens`, `rate_limits` and `schema_migrations`.

Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app. Too high a number lets a visitor fake their IP address and dodge the sign-in throttle.

### Free setup: Vercel, Neon and Brevo

1. On Vercel, import this repository, and add a Neon Postgres database to the project from the Storage tab, in Singapore. Check that this added `DATABASE_URL`; if not, add it yourself with the pooled address Neon shows.
2. On Brevo, verify a sender address and create an SMTP key.
3. In the Vercel project's environment variables, for Production, set `SMTP_URL` to `smtp://LOGIN:KEY@smtp-relay.brevo.com:587` (write any `@` in the login as `%40`) and `MAIL_FROM` to the verified sender.
4. Redeploy. Each production build runs the migrations first.

Also set `APP_URL` to the address people use, starting with `https://`. A build stops with the names of any missing settings, and `/api/health` says whether the configuration or the database is at fault. Leave `TRUSTED_PROXY_HOPS` at 1. Vercel's free plan is for personal, non-commercial use.

### Before opening it to the public

- Turn on automatic database backups, and restore one to check it works.
- Publish a privacy policy and terms. The app stores email addresses and spending records.
- Send server logs somewhere you will see errors. Failures are logged as one JSON line with the `x-request-id` the user received.

## How users are kept apart

Every query on categories, limits and transactions goes through `withUser()` in `lib/db.ts`. It switches to the `within_app` database role, which has row-level security: Postgres returns only the signed-in user's rows, even if a query forgets to filter. That role cannot read the account tables at all. `tests/api.test.ts` checks both.

New tables holding user data need a `user_id`, a policy and a grant, as in `migrations/001_init.sql`.

## Rules worth knowing

- Amounts are whole numbers of paise or cents.
- A limit has a start month. Changing it never alters how earlier months are judged.
- Removing a category that has expenses archives it, so past months stay complete.
- Limit suggestions need three finished months of spending.

## API

All under `/api/v1`, JSON in and out. Errors look like `{ "error": { "code", "message" } }`.

| Request | Purpose |
| --- | --- |
| `POST /auth/signup`, `login`, `logout`, `forgot`, `reset`, `verify` | Accounts |
| `GET`, `PATCH`, `DELETE /me` | Profile, password, delete account |
| `POST /me/verification` | Send the confirmation email again |
| `GET /categories?month=2026-12`, `POST /categories` | List, add |
| `PATCH`, `DELETE /categories/:id` | Rename, change limit (`limit` with `from`), archive |
| `GET /transactions?month=&category=&q=&cursor=`, `POST /transactions` | List by page, add |
| `PATCH`, `DELETE /transactions/:id` | Edit, delete |
| `GET /summary?month=2026-12&months=6` | Spend and limit per category per month |
| `GET /export` | All expenses as CSV |

**For the mobile app:** send `"client": "mobile"` when signing up or in. The reply includes a `token`; store it in the device's secure storage and send `Authorization: Bearer <token>`. Send your own UUID as `id` when adding a transaction, so a retry on a poor connection cannot record it twice. `lib/budget.ts` has no server or browser dependencies and can be shared.

## Tests

Both need Postgres on localhost with a user `within`, password `within`, that may create databases. Each uses its own database, recreated every run.

```sh
npm test                              # rules, API, and isolation between users
npx playwright install chromium       # once
npm run build && npm run e2e          # every screen in a real browser
```

The browser tests also check accessibility in both themes, narrow phones, lost connections and the turn of the year. Set `TEST_DATABASE_URL` or `E2E_DATABASE_URL` to use another server; the database name must end in `_test`.

GitHub runs all of them on every push.
