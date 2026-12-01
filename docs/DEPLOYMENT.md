# Production Deployment

This document covers configuring and operating the GitHub Actions deployment pipeline in `.github/workflows/deploy.yml` against a Linux VPS running Docker Compose.

## Pipeline Overview

The workflow runs automatically on every push to `main` and can be triggered manually via `workflow_dispatch`. Concurrent runs are serialized under the `deploy-production` concurrency group (`cancel-in-progress: false`).

1. **verify (`Build and Test`)**: Runs on `ubuntu-latest` with Node.js 20 and pnpm 9.15.0. Installs dependencies (`pnpm install --frozen-lockfile`), generates the Prisma client (`pnpm --filter @aar/database db:generate`), builds all workspace packages (`pnpm build`), and runs the test suite (`pnpm test`).
2. **deploy (`Deploy to VPS`)**: Runs only if `verify` succeeds. First validates that `DEPLOY_HOST`, `DEPLOY_USER`, and at least one of `DEPLOY_SSH_KEY` or `DEPLOY_PASSWORD` are configured. It then connects to the target VPS over SSH using `appleboy/ssh-action@v1.2.0` (`script_stop: true`), streams stderr to stdout (`exec 2>&1`) so all diagnostics appear in order under `[deploy]` logs, checks `git`/`docker`/`docker compose` and write permissions on `DEPLOY_PATH`, initializes Git in-place if `.git` is absent (safe even when `.env` already exists in a non-empty directory), runs Git with `-c safe.directory="$DEPLOY_PATH"` and `GIT_TERMINAL_PROMPT=0`, fetches `main` directly via `GITHUB_TOKEN` without ever writing credentials into `.git/config`, force-checks out and resets `main` safely without disturbing `.env`, verifies `.env` exists, rebuilds and restarts `api` and `web`, applies Prisma migrations (`pnpm --filter @aar/database db:deploy`), waits for `aar-api` (`healthy`) and `aar-web` (`running`)—printing `docker compose ps` and `docker compose logs --tail=50 api web` on timeout—and prunes dangling Docker images.

## 1. GitHub Repository Secrets

Configure the following secrets under **Settings > Secrets and variables > Actions** in your GitHub repository:

| Secret | Required | Default | Description |
| --- | --- | --- | --- |
| `DEPLOY_HOST` | Yes | — | Public IP address or hostname of the target VPS. |
| `DEPLOY_USER` | Yes | — | SSH username on the VPS (a dedicated non-root user in the `docker` group is recommended). |
| `DEPLOY_PORT` | No | `22` | SSH port on the VPS. |
| `DEPLOY_SSH_KEY` | Recommended | — | Private SSH key matching an authorized public key on the VPS. Prefer this over `DEPLOY_PASSWORD`. |
| `DEPLOY_PASSWORD` | Fallback | — | SSH password for `DEPLOY_USER`. Only used if `DEPLOY_SSH_KEY` is not set. Avoid in production. |
| `DEPLOY_PATH` | No | `/opt/aar-lojistik` | Absolute path on the VPS where the repository is checked out and `docker compose` runs. |

`GITHUB_TOKEN` is provided automatically by GitHub Actions with `contents: read` permission and is used to clone or fetch private repositories over HTTPS without persisting the token in `.git/config`.

## 2. One-Time VPS Preparation

Run the following steps once on the target Ubuntu/Debian VPS before triggering the first deployment.

### Install Docker Engine and Compose Plugin

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git

sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
```

Verify the installation:

```bash
docker --version
docker compose version
```

### Prepare the Deployment Directory

Create `/opt/aar-lojistik` (or the custom path configured in `DEPLOY_PATH`) and assign ownership to your deploy user:

```bash
sudo mkdir -p /opt/aar-lojistik
sudo chown -R "$USER":"$USER" /opt/aar-lojistik
cd /opt/aar-lojistik
```

If you want to inspect `.env.example` locally before the first workflow run, clone the repository now (the workflow will also clone it automatically on first run if `.git` is absent):

```bash
git clone --branch main --single-branch https://github.com/<org-or-user>/<repo>.git .
```

### Create the Production `.env` File

The workflow aborts if `$DEPLOY_PATH/.env` does not exist. Create it from `.env.example` and restrict permissions:

```bash
cp .env.example .env
chmod 600 .env
```

Generate strong random values for `POSTGRES_PASSWORD` and `JWT_SECRET`:

```bash
openssl rand -hex 32   # use for POSTGRES_PASSWORD
openssl rand -hex 64   # use for JWT_SECRET
```

Update `/opt/aar-lojistik/.env` with your production values. Below are the environment variables consumed by `docker-compose.yml`:

| Variable | Default in `docker-compose.yml` | Notes |
| --- | --- | --- |
| `POSTGRES_USER` | `aar` | PostgreSQL role name. |
| `POSTGRES_PASSWORD` | `aar_dev_password` | **Must be overridden** with a strong production password. |
| `POSTGRES_DB` | `aar_logistics` | PostgreSQL database name. |
| `POSTGRES_PORT` | `5432` | Host port mapped to Postgres container port `5432`. |
| `JWT_SECRET` | `replace-with-a-64-byte-random-secret` | **Must be overridden** with a 64-byte random secret. |
| `JWT_EXPIRES_IN` | `15m` | Access token lifetime. |
| `TZ` | `Europe/Istanbul` | Timezone for the API container. |
| `API_PORT` | `3000` | Host port mapped to API container port `3000`. |
| `WEB_PORT` | `8080` | Host port mapped to Web (nginx) container port `80`. |
| `VITE_API_URL` | `/api` | Build-time API base URL for `apps/web`. Keep `/api` when proxying through nginx. |
| `REDIS_PASSWORD` | `aar_redis_dev_password` | Only needed if starting the optional `redis` profile. |
| `REDIS_PORT` | `6379` | Only needed if starting the optional `redis` profile. |

> `docker-compose.yml` constructs `DATABASE_URL` inside the `api` container from `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` pointing at the internal `postgres:5432` service. Keep `POSTGRES_PASSWORD` consistent across restarts once the `aar_pgdata` volume is initialized.

## 3. Security Guidance

- **Use SSH key authentication (`DEPLOY_SSH_KEY`)**: Generate a dedicated Ed25519 key pair for GitHub Actions:
  ```bash
  ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/aar_deploy_ed25519
  ```
  Append `~/.ssh/aar_deploy_ed25519.pub` to `~/.ssh/authorized_keys` on the VPS for `DEPLOY_USER`, store the private key in the `DEPLOY_SSH_KEY` GitHub secret, and leave `DEPLOY_PASSWORD` unset.
- **Avoid root login and rotate shared credentials**: Create a dedicated deploy user (`adduser deploy && usermod -aG docker deploy`), disable root SSH login (`PermitRootLogin no`) and password authentication (`PasswordAuthentication no`) in `/etc/ssh/sshd_config`, then reload `sshd`. If a shared root password was ever used during initial server provisioning, rotate it immediately with `passwd root`.
- **Protect `.env` and database ports**: Keep `.env` readable only by the deploy user (`chmod 600 .env`) and never commit it to Git. Restrict firewall rules (e.g., `ufw`) so `POSTGRES_PORT` (`5432`) and `API_PORT` (`3000`) are not exposed publicly if traffic terminates at a reverse proxy.

## 4. Manual Re-Deploy and Rollback

### Manual Re-Deploy (`workflow_dispatch`)

To re-run the build, test, and deployment pipeline without pushing a new commit:

1. Open the repository in GitHub and go to **Actions > Deploy Production**.
2. Click **Run workflow**, select the `main` branch, and confirm **Run workflow**.

### Rollback Procedure

#### Option A: Git Revert (Recommended)

Reverting the faulty commit on `main` keeps Git history and the VPS state aligned and triggers the standard `Deploy Production` workflow automatically:

```bash
git checkout main
git pull origin main
git revert <bad-commit-sha>
git push origin main
```

#### Option B: Direct Rollback on the VPS

If you need to restore a previous commit immediately on the host without waiting for CI:

```bash
ssh <DEPLOY_USER>@<DEPLOY_HOST>
cd /opt/aar-lojistik
git log --oneline -n 10
git reset --hard <known-good-commit-sha>
docker compose build api web
docker compose up -d --remove-orphans
docker compose ps
```

> Note: Prisma migrations applied by `db:deploy` are not automatically rolled back by `git reset`. If the faulty release included destructive schema changes, restore the database from a backup before bringing the previous application version back up.

## 5. Troubleshooting SSH Deployment Failures

When `appleboy/ssh-action` (`drone-ssh`) fails with `Process exited with status 1`, check the `[deploy]` log lines in the **Deploy via SSH** step to pinpoint which phase aborted:

### Missing or Misconfigured GitHub Actions Secrets
- **Symptom**: The `Validate deployment secrets` step fails with `ERROR: Missing required GitHub Actions secrets: ...`, or `drone-ssh` fails to authenticate.
- **Fix**: Verify `DEPLOY_HOST`, `DEPLOY_USER`, and `DEPLOY_SSH_KEY` (or `DEPLOY_PASSWORD`) under **Settings > Secrets and variables > Actions**. Ensure `DEPLOY_SSH_KEY` contains the full private key including `BEGIN`/`END` lines and that the matching public key is in `~<DEPLOY_USER>/.ssh/authorized_keys` on the VPS.

### Missing `.env` File or Directory Permissions
- **Symptom**: `[deploy] ERROR: Missing /opt/aar-lojistik/.env on target host` or `[deploy] ERROR: Deploy user does not have write permission to /opt/aar-lojistik`.
- **Fix**: Ensure `$DEPLOY_PATH` is owned by `DEPLOY_USER` and contains a valid `.env` file:
  ```bash
  sudo mkdir -p /opt/aar-lojistik
  sudo chown -R <DEPLOY_USER>:<DEPLOY_USER> /opt/aar-lojistik
  chmod 600 /opt/aar-lojistik/.env
  ```

### Git Sync Failures (`[deploy] Syncing main branch...`)
- **Symptom**: `[deploy] ERROR: Failed to fetch main branch from ...`, `[deploy] ERROR: Failed to checkout main branch.`, or `[deploy] ERROR: Failed to reset working tree to origin/main.`
- **Fix**: Inspect the Git stderr output streamed directly above the `[deploy] ERROR:` line and address the underlying cause:
  - **Directory ownership / root-owned files**: Although the workflow passes `-c safe.directory="$DEPLOY_PATH"`, files or `.git/` objects owned by `root` (for example from an earlier manual `sudo git` run) will block `fetch`, `checkout`, or `reset`. Reclaim ownership recursively:
    ```bash
    sudo chown -R <DEPLOY_USER>:<DEPLOY_USER> /opt/aar-lojistik
    ```
  - **Private repository token access**: Confirm `.github/workflows/deploy.yml` grants `permissions: contents: read` and that repository Actions settings allow `GITHUB_TOKEN` read access to the repository.
  - **Host network or DNS access to `github.com`**: Verify the VPS can resolve and reach GitHub over HTTPS:
    ```bash
    curl -fsSI https://github.com
    ```

### `DEPLOY_USER` Not in the `docker` Group
- **Symptom**: `permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock`.
- **Fix**: Add `DEPLOY_USER` to the `docker` group on the VPS and start a new SSH session (re-running the workflow opens a fresh session):
  ```bash
  sudo usermod -aG docker <DEPLOY_USER>
  ```

### Container Healthcheck or Startup Failures
- **Symptom**: `[deploy] ERROR: Services failed to become ready (api=..., web=...)`. The workflow automatically prints `docker compose ps` and the last 50 log lines of `api` and `web`.
- **Fix**: SSH into the VPS and inspect full container logs and status:
  ```bash
  cd /opt/aar-lojistik
  docker compose ps
  docker compose logs --tail=200 api web
  ```
  Common causes include an invalid `POSTGRES_PASSWORD` (mismatched with an existing `aar_pgdata` volume), a missing `JWT_SECRET`, or a failed Prisma migration.
