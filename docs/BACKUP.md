# Backups

A backup is one file with everything: the database, all photos, and the server's keys. **It holds private photos and keys, so keep it as safe as the server itself.**

## Every night

WIMS makes a backup at 3:00 and keeps the last 14, in `/data/backups` in the `wims-data` volume. That helps after a mistake, but not when the disk breaks. Copy them somewhere else, at least once a week.

## Make one now and take it with you

**In the web app:** Server settings, Backups, **Back up now**, then **Download or restore**. It asks for your password.

**On the command line,** in the folder with `compose.yml`:

```sh
docker compose exec server node dist/cli.js backup
docker compose cp server:/data/backups/. ./backups
```

With a copy of this repository, `pnpm backup` does both.

## Restore

Restoring replaces everything on the server, and signs everyone in as they were at the time of the backup. WIMS checks the file completely before it changes anything, and keeps the data it replaces until the next restore.

**In the web app:** Server settings, Backups, **Download or restore**. On a new computer, set up WIMS first with any admin account; the backup replaces it.

**On the command line** (Linux and Mac):

```sh
docker compose exec -T server sh -c 'cat > /data/restore.tar.gz' < backups/backup-2026-01-31-03-00-00.tar.gz
docker compose exec server node dist/cli.js restore /data/restore.tar.gz
docker compose restart server
```

On Windows, use the web app, or `pnpm restore backups\backup-2026-01-31-03-00-00.tar.gz` in a copy of this repository.

Afterwards, delete the copy with `docker compose exec server rm -f /data/restore.tar.gz`.

## Move to a new computer

Make a backup, install WIMS on the new computer, restore the backup there, and move the address to the new computer. Phones notice nothing, because the server's keys moved too. Then stop the old one: two servers with the same keys would confuse the phones.

## Test it

A backup you never restored is a guess. Once in a while, restore one on another computer and look for an item.
