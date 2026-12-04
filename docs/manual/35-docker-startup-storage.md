# Docker startup and storage

Use the Compose files in the main `Seamless/stack/` folder. Each Compose project has its own PostgreSQL database and data volumes. Seamless runs in Live mode and Viewer is locked to Viewing mode.

| App | Compose file | Environment file | Default address |
| --- | --- | --- | --- |
| Seamless | `stack/docker-compose.yml` | `.env.seamless` | [localhost:4900](http://localhost:4900) |
| Seamless Viewer | `stack/docker-compose.viewer.yml` | `.env.viewer` | [127.0.0.1:4902](http://127.0.0.1:4902) |

## Start the stacks

Run commands from the main `Seamless/` checkout. For a fresh installation, copy the environment templates:

```bash
cp stack/seamless.env.example .env.seamless
cp stack/viewer.env.example .env.viewer
```

Fill in `SEAMLESS_SECRET`, `POSTGRES_PASSWORD`, and `S3_SECRET_KEY` for each instance. Generate separate local secrets with `openssl rand -hex 32`. Use a URL-safe PostgreSQL password because it goes in a connection URL. Set `PUBLIC_URL` to the address users will open. For an existing installation, preserve its `SEAMLESS_SECRET` so it can decrypt saved credentials and backups.

```bash
docker compose --env-file .env.seamless -f stack/docker-compose.yml up -d
docker compose --env-file .env.viewer -f stack/docker-compose.viewer.yml up -d
docker compose ls
```

If your host has the standalone Compose command, use `docker-compose` in place of `docker compose`. Run either startup command on its own to start just that instance. The examples pin a published release. Set `SEAMLESS_IMAGE` in the relevant environment file to select a different image tag, then use that stack's `pull` and `up -d` commands.

## Choose where email files are stored

PostgreSQL stores the searchable mail index, labels, flags, and app settings. S3-compatible object storage holds the original email files and their attachments. Each app needs a bucket for its own mail.

**Local MinIO.** The environment examples set `COMPOSE_PROFILES=local-storage`. This starts a separate MinIO service inside each Compose project. PostgreSQL and MinIO are reachable from the app over the project's network.

**Backblaze B2, Amazon S3, or Cloudflare R2.** Clear `COMPOSE_PROFILES` in that instance's environment file to run without MinIO. Set these values to match your provider:

| Setting | Value |
| --- | --- |
| `S3_ENDPOINT` | The provider's S3-compatible endpoint |
| `S3_REGION` | The bucket's region, or `auto` for R2 |
| `S3_BUCKET` | A bucket dedicated to this instance |
| `S3_ACCESS_KEY` and `S3_SECRET_KEY` | The bucket credentials |
| `S3_FORCE_PATH_STYLE` | `true` or `false` to match the provider |

When moving an existing archive, copy the original objects and verify the destination before switching the endpoint. Use the `S3_BACKUP_*` settings to send backups to a separate bucket or provider. See [Storage](17-storage.md) and [Backup and restore](11-backup-restore.md) for more detail.

To restore or import old mail after Viewer starts, see [Seamless Viewer](30-viewing-old-mail.md).
