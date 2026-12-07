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

PostgreSQL stores the searchable mail index, labels, flags, and app settings. S3-compatible object storage holds the original email files and their attachments. Create the mail bucket and any separate backup bucket before using them. Both apps use existing buckets. Check **Settings → Health → Mail storage** or the container logs if the connection fails.

**Local MinIO.** The environment examples set `COMPOSE_PROFILES=local-storage`. This starts a separate MinIO service inside each Compose project. PostgreSQL and MinIO are reachable from the app over the project's network. Create the bucket named in `S3_BUCKET` using the MinIO console or the `mc` client.

**Backblaze B2, Amazon S3, or Cloudflare R2.** Clear `COMPOSE_PROFILES` in that instance's environment file to run without MinIO. Set these values to match your provider:

| Setting | Value |
| --- | --- |
| `S3_ENDPOINT` | The provider’s full S3-compatible URL, including `https://` for hosted storage |
| `S3_REGION` | The bucket's region, or `auto` for R2 |
| `S3_BUCKET` | The exact existing bucket name dedicated to this instance. For B2, use the name shown in the Buckets list. |
| `S3_ACCESS_KEY` and `S3_SECRET_KEY` | The bucket credentials |
| `S3_FORCE_PATH_STYLE` | `true` or `false` to match the provider |

For a B2 endpoint in region `us-west-004`, set `S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com`. The two Compose files use the same unprefixed variable names in their own environment files. If you use a custom deployment, map its variables to `S3_ENDPOINT`, `S3_ACCESS_KEY`, and `S3_SECRET_KEY`.

If you see **Invalid S3 endpoint** or `getaddrinfo EAI_AGAIN https`, check **Settings → Storage → Mail storage now** and compare the active endpoint with the value in the running container. Enter a single URL with one scheme. If you have a separate backup endpoint, check `S3_BACKUP_ENDPOINT` too. After editing a Compose environment file, recreate the app container with `docker compose --env-file <file> -f <compose-file> up -d --force-recreate app`. A bucket lookup failure after the URL is accepted can indicate a mismatched name, region, or application key.

When moving an existing archive, copy the original objects and verify the destination before switching the endpoint. See [Storage](17-storage.md) for more detail.

## Choose where backups are stored

`S3_*` tells Seamless where to read and write your everyday mail files. `S3_BACKUP_*` sets the destination for encrypted database backups. The endpoint and region tell Seamless how to reach the backup provider. The bucket and keys tell it where to write and which credentials to use. Each backup setting defaults to its corresponding mail setting, so the same bucket works without extra configuration.

A separate bucket keeps the database backup available if someone deletes the mail bucket. Separate credentials or a separate provider can also reduce the impact of a compromised mail-storage key. Set the optional backup overrides when you want that separation.

These settings choose a destination. Enable automatic backups in **Settings → Backup**, or click **Back up now** for a one-off backup. The standard backup holds the database, including the searchable index and app settings. To keep a copy of the original email files and their attachments in backup storage as well, turn on **Include emails**. See [Backup and restore](11-backup-restore.md).

To configure read-only IMAP backup or restore or import old mail after Viewer starts, see [Seamless Viewer](30-viewing-old-mail.md).
