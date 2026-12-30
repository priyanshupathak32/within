# Within

[![CI](https://github.com/priyanshupathak32/within/actions/workflows/ci.yml/badge.svg)](https://github.com/priyanshupathak32/within/actions/workflows/ci.yml)

**Live app: [within-nu.vercel.app](https://within-nu.vercel.app)**

Set a monthly limit for each kind of spending, log what you spend, and see at month end which limits held. Split bills with friends and keep track of who owes whom. Bills, income, savings goals and net worth are there when you want them.

![The month: what is left, a form to add an expense, bills still to come, and each category against its limit](docs/month.png)

## What it does

**Month.** Add an expense in a few seconds: type a note and the category fills itself in. See what is left, what is spoken for by bills still to come, and how much a day you can spend.

**Review.** See where you went over and by how much, how much of your income you kept, and six months side by side, or a whole year at a glance. When a limit keeps failing, Within suggests a realistic one. Past months keep the limits they had.

**Plan.** Set limits, let what is left of one roll into the next month, add rent, EMIs, subscriptions and pay once so each is recorded on its date, and save towards goals with a monthly amount worked out for you.

**Loans**, under Plan. Enter what you owe, the rate and the EMI, and see when it ends and what the interest comes to. Try an extra payment, once or every month, and see how much time and interest it saves. EMIs can be recorded as expenses on their dates, and net worth follows the balance.

**People.** Keep a khata of money you lend and borrow, with a promised date and a reminder you send from your own WhatsApp. Split a bill with friends, equally or by amount, whoever paid: only your share counts as spending, and the rest goes into their balance. They don’t need an account.

**Net worth**, under Plan. Track what you have and what you owe, and watch the difference change over a year.

**Shared budgets.** Invite family, a partner or flatmates by link or email. Everyone sees the same budget, each payment shows who paid, a payment can be split equally or by amount, and the review says who owes whom and lets you mark it as paid back. Personal budgets stay private.

**Reminders.** Turn them on in Settings to get a notification before a bill, an EMI or a promised repayment is due, and when a month ends. It is sent once, in the daytime, and stops when you sign out.

**Import and export.** Read a bank statement in CSV form on your own device, check it, and save. Importing the same file twice adds nothing twice. Download everything, or delete the whole account, at any time.

It works on phones and in light and dark mode, and supports 11 currencies.

## Install it on a phone

- **Android:** open the live app in Chrome and tap **Install**, or **⋮ → Add to Home screen**.
- **iPhone:** open it in Safari and tap **Share → Add to Home Screen**.

It updates itself and syncs through your account. After the first visit it also opens without internet: it shows what was last saved on the device, and an expense added offline is kept and sent once when the connection returns. Signing out removes all of it from the device.

![Month-end review: categories against their limits, suggested changes, and six months side by side](docs/review.png)

![Loans: when each one ends, its interest, and what paying early saves](docs/loans.png)

![People: who owes you, whom you owe, and what is overdue](docs/people.png)

![Net worth: a year's trend, with accounts and loans below](docs/worth.png)

![A shared budget in review: limits, who paid what, who owes whom, and what was paid back](docs/shared.png)

<p>
  <img src="docs/phone-month.png" width="260" alt="The month on a phone, in dark mode">
  <img src="docs/phone-goals.png" width="260" alt="Goals on a phone, in dark mode">
  <img src="docs/phone-worth.png" width="260" alt="Net worth on a phone, in dark mode">
</p>

The people and amounts in these pictures are made up.

## The phone app

The website installs as an app, and that is the simplest way to use it. `mobile` holds a separate Android app (Expo and React Native) with the month, review, plan, net worth and settings. People, splitting, loans, reminders and the year view are on the website only for now. It uses the budget rules in `lib` and the API below, so both always show the same numbers. An expense added without signal is kept on the phone, counted at once, and sent once when the signal returns.

To get an APK, open **Actions → Android app → Run workflow** on GitHub, then download **within-apk** from the finished run. It also builds when `mobile` or the shared rules change. This APK is for trying the app out: it is signed with the public test key that comes with React Native, so it cannot go on Google Play as it is.

To work on it, run `npm install` and `npx expo start` in `mobile`. Set `EXPO_PUBLIC_WEB_URL` to use a server other than the live one. Importing statements, exporting and changing a password are done on the website.

## Built with

Next.js, React and TypeScript, with Postgres for storage and any SMTP service for email. The live app runs on Vercel, Neon and Brevo.

| Folder | What is in it |
| --- | --- |
| `app` | Pages, and the API under `app/api/v1` |
| `components` | Screens and forms used by the pages |
| `lib` | Budget rules, statement reading, category guesses, sign-in, database access |
| `migrations` | Database changes, applied in order |
| `mobile` | The Android app |
| `tests`, `e2e`, `e2e-mobile` | API, browser and phone app tests |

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

Reminders go out when something calls `/api/cron/morning` once or twice a day. Vercel does this by itself, from `vercel.json`; elsewhere, add a scheduled job. Calling it more often sends nothing extra. To let only your own job call it, set `CRON_SECRET` and send it as a Bearer token. The keys for notifications are made on first use and kept in the database.

Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app. Too high a number lets a visitor fake their IP address and dodge the sign-in throttle.

### Free setup: Vercel, Neon and Brevo

1. On Vercel, import this repository, and add a Neon Postgres database to the project from the Storage tab, in Singapore. Check that this added `DATABASE_URL`; if not, add it yourself with the pooled address Neon shows.
2. On Brevo, verify a sender address and create an SMTP key.
3. In the Vercel project's environment variables, for Production, set `SMTP_URL` to `smtp://LOGIN:KEY@smtp-relay.brevo.com:587` (write any `@` in the login as `%40`) and `MAIL_FROM` to the verified sender.
4. Redeploy. Each production build runs the migrations first.

Also set `APP_URL` to the address people use, starting with `https://`. A build stops with the names of any missing settings, and `/api/health` says whether the configuration or the database is at fault. Leave `TRUSTED_PROXY_HOPS` at 1. Vercel's free plan is for personal, non-commercial use.

### Before opening it to the public

- Turn on automatic database backups, and restore one to check it works.
- Running your own copy? Put your name and address in `lib/site.ts`, and check that `app/privacy` and `app/terms` are true for how you run it. When the app starts storing or sharing something new, update the privacy page in the same change.
- Send server logs somewhere you will see errors. Failures are logged as one JSON line with the `x-request-id` the user received.

## How users are kept apart

Every query on someone’s own data goes through `withUser()` in `lib/db.ts`. It switches to the `within_app` database role, which has row-level security: Postgres returns only the signed-in user's rows, even if a query forgets to filter. That role cannot read the account tables at all. Every deployment proves this on the real database before it goes live, and stops if any table is exposed.

`tests/tenancy.test.ts` attacks every route as another user. It finds routes and tables by itself, so new ones are covered. Each user can store up to `MAX_TRANSACTIONS_PER_USER` transactions, so nobody can fill the shared database.

A budget is the space all of this lives in. Everyone has a personal one, whose id equals their user id, and may belong to shared ones; the `user_id` column on these tables holds the budget’s id. `withUser()` opens a budget only if the person is a member of it, checked in the same transaction as the work.

New tables holding user data need a `user_id`, a policy and a grant, as in `migrations/002_money_plan.sql`.

## Rules worth knowing

- Carrying is set per category and has a start month like a limit does. What is unspent is added to the next month; going over uses that up but never lowers the next month.
- A shared budget is evened out month by month, between the people who were in it that month. Someone who joined later owes nothing for earlier months.
- A shared budget has one owner, who invites and removes people. If they delete their account it passes to whoever has been in it longest.
- When someone leaves a shared budget, what they recorded stays.
- Amounts are whole numbers of paise or cents.
- A limit has a start month. Changing it never alters how earlier months are judged.
- Removing a category that has expenses archives it, so past months stay complete.
- Income is a transaction with no category (`categoryId: null`).
- Repeating payments are recorded when the app is next opened, each on its own date. Deleting a recorded one does not bring it back.
- An expense is written to the device before it is sent, with its own id, so a lost reply or a second try cannot record it twice. Everything else needs a connection.
- `public/sw.js` keeps the screens, `lib/kept.ts` the numbers, and `lib/outbox.ts` the unsent expenses.
- Money put towards a goal is not counted as spending.
- Limit suggestions need three finished months of spending.

## API

All under `/api/v1`, JSON in and out. Errors look like `{ "error": { "code", "message" } }`.

| Request | Purpose |
| --- | --- |
| `POST /auth/signup`, `login`, `logout`, `forgot`, `reset`, `verify` | Accounts |
| `GET`, `PATCH`, `DELETE /me` | Profile, password, delete account |
| `POST /me/verification` | Send the confirmation email again |
| `GET /categories?month=2026-12`, `POST /categories` | List, add |
| `PATCH`, `DELETE /categories/:id` | Rename, change limit (`limit` or `carry`, with `from`), archive |
| `GET /transactions?month=&category=&q=&cursor=`, `POST /transactions` | List by page, add |
| `PATCH`, `DELETE /transactions/:id` | Edit, delete |
| `GET /summary?month=2026-12&months=6` | Spend, limit and carried amount per category, income, and in a shared budget who paid and what was settled, per month |
| `POST /transactions/import` | Add up to 2,000 at once, skipping those already there |
| `GET /suggestions` | The last category used for each note |
| `GET`, `POST /repeats`, `PATCH`, `DELETE /repeats/:id` | Repeating payments |
| `POST /repeats/run` with `today` | Record what has come due; call it when the app opens |
| `GET`, `POST /goals`, `PATCH`, `DELETE /goals/:id` | Savings goals |
| `POST /goals/:id` | Put money in, or take it out with `"take": true` |
| `GET /accounts?month=2026-12`, `POST /accounts`, `PATCH`, `DELETE /accounts/:id` | Balances and a 12-month trend |
| `GET /export` | All transactions as CSV |
| `GET`, `POST /budgets`, `GET`, `PATCH`, `DELETE /budgets/:id` | Budgets the person belongs to, and who is in each |
| `POST /budgets/:id/invites`, `DELETE /budgets/:id/invites/:invite` | Make or cancel an invitation |
| `POST /settlements`, `DELETE /settlements/:id` | Record that someone paid another back, or undo it. `seen` is how many settlements your screen shows for the month; a `409` means it is out of date |
| `DELETE /budgets/:id/members/:person` | Remove someone, or leave |
| `POST /invites` with `token` | See an invitation; add `"accept": true` to join |

Add `?budget=<id>` to any request about limits, transactions, repeats, goals, accounts, import or export to work in a shared budget. Without it, the request is about the personal one. A `403` with code `no_budget` means the person is no longer in it.

**For the mobile app:** send `"client": "mobile"` when signing up or in. The reply includes a `token`; store it in the device's secure storage and send `Authorization: Bearer <token>`. Send your own UUID as `id` when adding a transaction, so a retry on a poor connection cannot record it twice. `lib/budget.ts` has no server or browser dependencies and can be shared.

## Tests

Both need Postgres on localhost with a user `within`, password `within`, that may create databases. Each uses its own database, recreated every run.

```sh
npm test                              # rules, API, and isolation between users
npx playwright install chromium       # once
npm run build && npm run e2e          # every screen in a real browser
(cd mobile && npm ci && npm run build:test) && npm run e2e:mobile   # the phone app's screens
```

The browser tests also check accessibility in both themes, narrow phones, lost connections and the turn of the year. Set `TEST_DATABASE_URL` or `E2E_DATABASE_URL` to use another server; the database name must end in `_test`.

GitHub runs all of them on every push, and runs the browser tests in Firefox and WebKit (the engine behind Safari) as a separate check that does not block a release.
