# Seamless Docker stacks

Run these commands from the main `Seamless/` checkout. Use `docker compose` if Compose is installed as a Docker CLI plugin.

| App | Compose file | Environment file | Default address |
| --- | --- | --- | --- |
| Seamless | [docker-compose.yml](docker-compose.yml) | `.env.seamless` | [localhost:4900](http://localhost:4900) |
| Seamless Viewer | [docker-compose.viewer.yml](docker-compose.viewer.yml) | `.env.viewer` | [127.0.0.1:4902](http://127.0.0.1:4902) |

For a new installation, copy the [Seamless example](seamless.env.example) and the [Viewer example](viewer.env.example) to their respective environment files. Fill in `SEAMLESS_SECRET`, `POSTGRES_PASSWORD`, and `S3_SECRET_KEY` with separate values. Generate local secrets with `openssl rand -hex 32`. The database password must be URL-safe because Compose inserts it into a PostgreSQL URL. Keep an existing app's `SEAMLESS_SECRET` when migrating, since it decrypts stored credentials and backups.

```bash
docker-compose --env-file .env.seamless -f stack/docker-compose.yml up -d
docker-compose --env-file .env.viewer -f stack/docker-compose.viewer.yml up -d
```

Each Compose project owns its own network, PostgreSQL volume, object-storage volume, and app-data volume. PostgreSQL and MinIO are reachable within their project networks. Viewer runs in Viewing mode. Seamless publishes its optional IMAP and SMTP facades on ports 1143 and 1587 when the app enables them. For testing mail receipt, Seamless also has an optional `demo` profile with GreenMail.

Both stacks use the published `2.10.13` image by default. Set `SEAMLESS_IMAGE` in either environment file to choose another release. A mail server running on the Docker host can be reached from Seamless at `host.docker.internal` if the mail server listens on an address reachable from Docker.

## Local or external object storage

PostgreSQL holds searchable email metadata and app settings. Object storage holds the original email files, including their attachments. The examples enable local MinIO with `COMPOSE_PROFILES=local-storage`. Create the buckets named in the environment before importing or receiving mail. With the default names, run these commands after starting the MinIO services:

```bash
docker-compose --env-file .env.seamless -f stack/docker-compose.yml exec minio sh -c 'mc alias set local http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc mb --ignore-existing local/seamless'
docker-compose --env-file .env.viewer -f stack/docker-compose.viewer.yml exec minio sh -c 'mc alias set local http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc mb --ignore-existing local/seamless-viewer'
```

Both apps use existing buckets. Connection errors appear in **Settings → Health → Mail storage** and in the container logs.

To use B2, Amazon S3, or Cloudflare R2 instead, clear `COMPOSE_PROFILES` and set `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, and `S3_FORCE_PATH_STYLE` for the provider. Use a full endpoint URL and the existing bucket name for each app. An existing archive needs its objects copied to the chosen bucket before changing the endpoint. A separate backup provider or bucket can be configured with the `S3_BACKUP_*` settings in [.env.example](../.env.example).

## Inspect the local deployment

```bash
docker-compose ls
docker ps --filter name=seamless
git worktree list
```

Use the Compose files in the main checkout for this deployment. Other worktrees contain the Compose files from their respective Git branches.

The local deployment was moved from source-run apps and shared MinIO to these two Compose projects. The old containers are stopped. The original volumes and private database snapshots under `data/compose-migration-*/` are available for rollback.
