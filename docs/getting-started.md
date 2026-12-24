# Getting started

This guide takes you from a fresh clone to a running local instance with an admin account, working email and a first service. It takes about 20 minutes. Production deployment is covered in [infra/README.md](../infra/README.md) and the README's deployment section.

The in-app guides at `/docs` cover how to use the API once the platform is running. This page covers setting the platform up.

## 1. Requirements

| Tool | Version | Why |
|---|---|---|
| Node.js | 26 | Pinned in `.nvmrc`. `npm install` refuses other versions |
| npm | Bundled with Node | Installs dependencies |
| Docker | Any recent version | Runs PostgreSQL 16 and Valkey 9 locally |
| Git | Any | Clones the repository |

Install Node 26 with [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm):

```bash
nvm install 26   # or: fnm install 26
```

## 2. Clone and install

```bash
git clone https://github.com/Shelbyb/daywalker-service-auth.git
cd daywalker-service-auth
nvm use          # reads .nvmrc
npm install
```

## 3. Configure the environment

```bash
cp .env.example .env
```

Open `.env` and set these three secrets. Each one must be random and private:

```bash
openssl rand -base64 48   # JWT_SECRET
openssl rand -base64 48   # ENCRYPTION_SECRET
openssl rand -hex 32      # WEBHOOK_SECRET
```

Locally you can leave `LEASE_SIGNING_PRIVATE_KEY` empty. In development a random key is generated on each start, so tokens do not survive a restart. Production requires it; see `.env.example`.

The defaults in `.env.example` already point at the local containers from the next step, so `DATABASE_URL` and `VALKEY_URL` need no change.

## 4. Start PostgreSQL and Valkey

```bash
docker compose up -d
```

This starts PostgreSQL 16 on port 5432 (database `auth_token_db`) and Valkey 9 on port 6379.

## 5. Create the database schema

```bash
npm run db:deploy
```

This applies every migration in `prisma/migrations`. Run it again after pulling new changes.

## 6. Create an administrator

```bash
npm run admin:create -- --email you@example.com --name "Your Name"
```

The command asks for a password twice (input is hidden). To script it, set `ADMIN_PASSWORD` in the environment first. Running it again for the same email promotes that account to `ADMIN` and resets its password.

## 7. Start the app

```bash
npm run dev
```

Open <https://localhost:3000>. The dev server uses a self-signed certificate, so accept the browser warning once. Sign in with the administrator account from step 6.

## 8. Configure email

Invites, email verification and password resets need SMTP. As an administrator:

1. Open **Settings** and find the **Email (SMTP)** card.
2. Enter your provider's details. For [Resend](https://resend.com):

   | Field | Value |
   |---|---|
   | Host | `smtp.resend.com` |
   | Port | `2465` with **Implicit TLS** on, or `587` with it off |
   | Username | `resend` |
   | Password | your Resend API key |
   | From email | an address on a domain you have verified in Resend |

3. Click **Test**. A test message should arrive within a minute.

## 9. Optional: sign-up, SMS and payments

- **Public sign-up** is off by default. Turn it on with **Enable Signup** in the **Public Signup** card on **Settings**. New accounts can't sign in until they click the verification link in their email.
- **SMS two-factor** needs a [Twilio Verify](https://www.twilio.com/docs/verify) service. In the Twilio card on **Settings**, enter the Account SID, Auth Token and Verify Service SID, then test and save.
- **Stripe** is needed only for paid tiers and checkout. In the Stripe card on **Settings**, save your secret and publishable keys and run **Test Stripe Connection**. For local webhooks, forward Stripe events to the app with the Stripe CLI:

  ```bash
  stripe listen --forward-to https://localhost:3000/api/v1/webhooks/stripe
  ```

  Without a Stripe secret key, checkouts are simulated in development and refused in production.

## 10. Create your first service

1. Sign in as the administrator and open **Services**.
2. Create a service with a slug, for example `my-service`. Set its per-minute and per-hour rate limits.
3. Make sure the user you want has an entitlement to the service through a tier, then sign in as that user, open **Tokens** and create a token for the service. The token is shown once; copy it then.

Downstream services validate these tokens with `POST /api/v1/tokens/validate`. The full request and response format is in the README under **How Token Validation Works**, and in the in-app guide at `/docs/validating-tokens`.

## 11. Run the tests (optional)

The test suite needs a second database and Valkey running:

```bash
docker compose exec postgres createdb -U postgres auth_token_test
npm test
```

`npm test` applies migrations to `auth_token_test` before it runs. Coverage with the 80% line threshold that CI enforces is available as `npm run test:coverage`.

## 12. Optional: demo data

```bash
npm run db:seed
```

This loads sample tiers, services, users and client credentials with publicly known secrets. It refuses to run when `NODE_ENV=production`. Never use seeded credentials outside a local database.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm install` says the engine is not supported | You are not on Node 26. Run `nvm use` or `fnm use` |
| `Can't reach database server` | Run `docker compose up -d` and check `docker compose ps` |
| `prisma migrate deploy` fails | Check `DATABASE_URL` in `.env` matches the running container |
| Browser warns about the certificate | Expected in development. Accept it once |
| Emails don't arrive | Re-check the SMTP settings and use **Test**. Look at the server log for the SMTP error |

For integration problems after setup, see [TROUBLESHOOTING.md](../TROUBLESHOOTING.md).
