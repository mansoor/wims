# Updates

1. Read the notes of the [new version](https://github.com/mansoor/wims/releases).
2. Make a backup and copy it to another place ([BACKUP.md](BACKUP.md)).
3. In the folder with `compose.yml`:

   ```sh
   docker compose pull
   docker compose up -d
   ```

   If you use the HTTPS add-on, write `-f compose.yml -f compose.https.yml` after `docker compose` in both.

WIMS changes its database by itself when it starts. Before that, it saves the old one as `before-update.db` next to it. If the change fails, nothing is changed, the server stops, and `docker compose logs server` says why.

**Phones:** on Android, install the new `.apk` over the old one. Nothing is lost. If the app and the server don't fit together, the app says which one to update. Update the server first.

## Choose when to update

`WIMS_VERSION=latest` in `.env` follows every version. Set `WIMS_VERSION=1.0` to get only fixes, or `WIMS_VERSION=1.0.0` to stay where you are.

## Go back

An older version refuses to open data of a newer one, so that it can't damage it. To go back:

1. Set `WIMS_VERSION` in `.env` to the older version.
2. Start with an empty volume. This **deletes** what is on the server now, so be sure that you have the backup:

   ```sh
   docker compose down
   docker volume rm wims-data
   docker compose up -d
   ```

3. Restore the backup from before the update. What happened since then is lost.
