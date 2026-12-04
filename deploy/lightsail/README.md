# Single-box hosting POC (Lightsail or any Docker host)

Runs the web app, PostgreSQL, and an HTTPS proxy on one machine with Docker
Compose. This is a proof of concept for hosting outside Vercel. It is not the
production deployment and must not hold production donor data or credentials.

| Container | What it does |
| --- | --- |
| `app` | `apps/web` built as a plain Node server (`apps/web/Dockerfile`, `server.mjs`) |
| `db` | PostgreSQL 17, data in the `pgdata` Docker volume, not reachable from outside |
| `caddy` | Listens on 80/443, obtains a certificate for `SITE_ADDRESS`, proxies to `app` |

For a step-by-step Lightsail walkthrough (instance, firewall, DNS, secrets,
verification, backup, troubleshooting) see
[`docs/lightsail-poc-deployment.md`](../../docs/lightsail-poc-deployment.md).

## How it differs from production

- **Database driver.** `DATABASE_DRIVER=pg` makes the app use a standard
  PostgreSQL connection (`src/app/api/utils/pgSql.js`) instead of the Neon HTTP
  driver. Without that variable the app behaves exactly as before.
- **Empty database.** The app creates its tables on first use. The four sign-in
  tables come from `initdb/01-auth-tables.sql`, a reconstruction rather than a
  copy of production's definitions.
- **Vercel-only behavior is off.** Code gated on `VERCEL_ENV=production`
  (scheduled refreshes, overnight activity, some email paths) stays inactive.
- **No scheduled jobs.** The Vercel crons are not recreated here.
- **No release gate in the image build.** The Dockerfile runs the production
  build only; the workflow tests and typecheck still run in CI.

## Run it

Use at least 2 GB of memory. Building the image on a small instance can run out
of memory; add swap first or build elsewhere and push the image.

1. Install Docker with the Compose plugin and clone this repository.
2. Open ports 80 and 443 in the instance firewall (Lightsail: Networking tab).
3. Point a DNS name at the instance's static IP if you want HTTPS and OAuth
   sign-in. Register `https://<domain>/api/auth/callback/<provider>` with the
   OAuth provider.
4. Configure and start:

   ```bash
   cd deploy/lightsail
   cp env.example .env      # fill in; see comments in the file
   docker compose up -d --build
   docker compose ps        # app and db should report "healthy"
   ```

5. Open the site and sign up with an address listed in
   `WORKSPACE_BOOTSTRAP_ADMIN_EMAILS` to get the first admin account.

## Operate it

```bash
docker compose logs -f app                 # application logs
docker compose up -d --build               # deploy a new version after git pull
docker compose exec db pg_dump -U mgo mgo > backup.sql   # manual backup
docker compose down                        # stop, keep data
docker compose down -v                     # stop and DELETE the database
```

There are no automatic backups. Take a Lightsail snapshot or run `pg_dump` on a
schedule if the POC data matters.
