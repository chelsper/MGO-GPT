# Deploying the single-box hosting POC to AWS Lightsail

This guide takes a new AWS Lightsail instance to a running copy of the web app
with PostgreSQL and HTTPS on the same machine. The stack itself is described in
[`deploy/lightsail/README.md`](../deploy/lightsail/README.md).

**Scope.** This is a proof of concept for hosting outside Vercel. Production
remains on Vercel and Neon and is not changed by anything here. Do not load
production donor data or production credentials onto the POC instance.

**Verification status.** The Docker stack was built and exercised on a local
Docker host (startup, empty-database initialization, password sign-up and
sign-in, authenticated API calls). The Lightsail steps, HTTPS with a real
domain, and OAuth sign-in have not been run end to end; treat the first
deployment as the test of this document and correct it where it is wrong.

## What gets deployed

```
Internet ──80/443──> caddy ──3000──> app ──5432──> db
                     (HTTPS)        (Node)        (PostgreSQL 17, Docker volume)
```

All three run as Docker Compose services on one instance. Only Caddy is
reachable from the internet; the database has no published port.

## Before you start

| You need | Notes |
| --- | --- |
| AWS account with Lightsail access | |
| A DNS name you control | Required for HTTPS and OAuth sign-in. Plain HTTP on the IP address works for a first smoke test only. |
| Read access to this repository from the instance | If the repository is private, use a read-only deploy key rather than a personal token. |
| OAuth client for the POC | A separate client registration from production, with the POC callback URL. Optional if you only use password sign-in. |

## 1. Create the instance

1. In the Lightsail console choose **Create instance**.
2. Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
3. Choose a plan with **at least 2 GB of memory**. 4 GB avoids needing swap for
   the image build (step 3). Check current pricing in the console.
4. Create the instance, then on its **Networking** tab:
   - Create and attach a **static IP** (free while attached).
   - Under **IPv4 firewall**, add a rule for **HTTPS (TCP 443)**. SSH (22) and
     HTTP (80) are open by default; both 80 and 443 must be open for Caddy to
     obtain a certificate.
5. In your DNS provider, create an **A record** for the POC host name pointing
   at the static IP. Wait until it resolves before starting the stack with a
   domain, or certificate issuance will fail and retry.

## 2. Install Docker

Connect with the browser SSH client or your own SSH key, then:

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
exit
```

Reconnect so the group change applies, and confirm:

```bash
docker compose version
```

## 3. Add swap (2 GB instances only)

The image build compiles the whole app and can run out of memory on a 2 GB
instance. Skip this on 4 GB or larger.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 4. Get the code

```bash
git clone <repository-url> mgo-gpt
cd mgo-gpt
git checkout <branch-or-tag-to-deploy>
```

## 5. Configure

```bash
cd deploy/lightsail
cp env.example .env
chmod 600 .env
```

Generate the secrets on the instance. Do not reuse production values.

```bash
openssl rand -hex 24      # POSTGRES_PASSWORD (letters and digits only)
openssl rand -base64 32   # AUTH_SECRET
openssl rand -hex 32      # CRON_SECRET
```

Edit `.env`:

| Variable | Value |
| --- | --- |
| `SITE_ADDRESS` | The POC host name, for example `poc.example.org`. Leave `:80` for plain HTTP on the IP address. |
| `POSTGRES_PASSWORD` | Generated above. **Set it before the first start.** It is fixed when the database volume is created; changing it later requires changing it inside PostgreSQL too. |
| `AUTH_SECRET` | Generated above. |
| `AUTH_ALLOW_CREDENTIALS` | `true` to allow password sign-up and sign-in. |
| `WORKSPACE_EMAIL_DOMAIN` | Email domain allowed to sign up. |
| `WORKSPACE_BOOTSTRAP_ADMIN_EMAILS` | Address that becomes the first admin when it signs up. |
| `OKTA_CLIENT_ID`, `OKTA_CLIENT_SECRET`, `OKTA_ISSUER` | The POC OAuth client. Leave empty to use password sign-in only. |
| `BLACKBAUD_*` | Leave empty unless the POC is approved to reach NXT. |
| `RESEND_*`, `SUBMISSIONS_RECIPIENT_EMAIL` | Leave empty so the POC sends no email. |
| `CRON_SECRET` | Generated above, so the internal endpoints are not left open. |

If you use OAuth sign-in, register this callback URL with the provider:

```
https://<host name>/api/auth/callback/<provider id>
```

For the current Okta provider block the provider id is `okta`.

## 6. Build and start

From `deploy/lightsail`:

```bash
GIT_COMMIT_SHA=$(git rev-parse HEAD) docker compose up -d --build
```

The first build takes several minutes. Then:

```bash
docker compose ps
```

`app` and `db` should show `healthy`. On first start PostgreSQL runs
`initdb/01-auth-tables.sql` to create the sign-in tables; the app creates the
rest of its tables on the first request that needs them.

## 7. Verify

1. Open `https://<host name>/`. The sign-in page should load with a valid
   certificate. (With `SITE_ADDRESS=:80`, use `http://<static IP>/`.)
2. Health check from the instance:

   ```bash
   docker compose exec app node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>console.log(r.status))"
   ```

   Expect `200`.
3. Sign up with the address in `WORKSPACE_BOOTSTRAP_ADMIN_EMAILS` and confirm
   you land in the app as an admin.
4. Check the logs for errors:

   ```bash
   docker compose logs --tail 100 app
   ```

## Updating

```bash
cd ~/mgo-gpt
git pull
cd deploy/lightsail
GIT_COMMIT_SHA=$(git rev-parse HEAD) docker compose up -d --build
```

The database volume is kept. Schema changes are applied by the app at runtime.

To roll back, check out the previous commit and run the same build command.
This does not undo schema changes the newer version already applied.

## Backup and restore

There are no automatic backups. The database lives in a Docker volume on the
instance disk.

```bash
# Backup
docker compose exec -T db pg_dump -U mgo mgo | gzip > mgo-$(date +%F).sql.gz

# Restore into an empty database
gunzip -c mgo-YYYY-MM-DD.sql.gz | docker compose exec -T db psql -U mgo mgo
```

A Lightsail **snapshot** of the instance captures the database as well and is
the simplest whole-machine backup.

## Stopping and removing

```bash
docker compose down        # stop, keep the database
docker compose down -v     # stop and DELETE the database and certificates
```

Delete the Lightsail instance and release the static IP when the POC ends. A
static IP that is not attached to an instance is billed.

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Build is killed or the instance stops responding | Out of memory. Add swap (step 3) or use a larger plan. |
| `Set POSTGRES_PASSWORD in .env` | `.env` is missing or the value is empty. |
| Browser shows a certificate error, or Caddy logs ACME failures | DNS does not yet point at the static IP, or port 80 or 443 is closed in the Lightsail firewall. Check `docker compose logs caddy`. |
| `password authentication failed for user "mgo"` | `POSTGRES_PASSWORD` was changed after the volume was created. Restore the original value, or run `docker compose down -v` to start with an empty database. |
| `relation "auth_users" does not exist` | The database volume was created before `initdb` was in place. Run the SQL by hand: `docker compose exec -T db psql -U mgo mgo < initdb/01-auth-tables.sql`. |
| OAuth sign-in returns a redirect or callback error | The callback URL registered with the provider does not match the host name exactly, or the site is on plain HTTP. |

## Known limits of the POC

- **No scheduled jobs.** The Vercel crons (portfolio and report refreshes) are
  not recreated.
- **Vercel-gated behavior is off.** Code that checks `VERCEL_ENV=production`
  stays inactive.
- **Sign-in tables are a reconstruction**, not a copy of production's
  definitions. Compare them before any real data migration.
- **No release gate in the image build.** Tests and typecheck run in CI, not in
  `docker compose up --build`.
- **Single machine.** No redundancy; the app is down during rebuilds and
  instance restarts.
