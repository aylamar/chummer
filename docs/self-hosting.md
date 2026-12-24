# Self-hosting Chummer Web

This guide takes a fresh server to a running app with an imported, playable character. You need a
machine with Docker and Docker Compose, and a copy of Chummer5a's `data` folder (from a Chummer5a
install or its GitHub repository). Chummer Web does not ship any sourcebook data.

## 1. Start the app

```sh
git clone https://github.com/aylamar/chummer.git
cd chummer
cp .env.example .env
```

Edit `.env`:

- `ORIGIN`: the address people type to reach the app, such as `https://chummer.example.com` or
  `http://192.168.1.20:3000`. Logins fail if this does not match.
- `BETTER_AUTH_SECRET`: a long random string. `openssl rand -base64 32` makes one.
- `POSTGRES_PASSWORD`: any password for the bundled database.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD`: the first admin account, created on the first start.
  Leave the password empty to create the admin in the browser at `/setup` instead.

Then start it:

```sh
docker compose up -d
docker compose ps        # app shows "healthy" after about 30 seconds
```

The app listens on port 3000 (change `PORT` in `.env` for another host port). It applies database
migrations every time it starts, so upgrades need no extra step.

To serve it over HTTPS, put a reverse proxy such as Caddy, Traefik or nginx in front of port 3000
and set `ORIGIN` to the `https://` address.

## 2. Upload rules data

1. Log in as the admin and open **Admin**, then **Rules data**.
2. Zip Chummer's `data` folder and upload it. It is listed as base data.
3. Optional: zip each folder from Chummer's `customdata` folder and upload it the same way. It is
   listed as custom data. Custom data can add records and change existing ones with Chummer's
   `amend_`, `override_` and `custom_` files.
4. Choose **New ruleset**, give it a name, pick the base data, tick the custom data to apply (in
   order), and tick the books you allow. Leave every book unticked to allow all of them.
5. **Save and compile**. The compile report lists anything that could not be applied.

The first ruleset becomes the default. Characters remember which ruleset they were made with.

### Descriptions

The rules data says what an item changes but has no rulebook text. Anyone signed in can write a
description, from an item on a character sheet or from **Rules**. Everyone on the server sees it,
and so does anyone with a share link to a character that has the item. Descriptions are kept in the
database, so uploading new rules data does not remove them.

### Import a settings file

A settings file is the `.xml` that desktop Chummer saves in its `settings` folder, with your books,
build rules, house rules and custom data choices. Upload the rules data and custom data first, then:

1. Under **Rulesets**, choose the file and pick **Import settings**.
2. Check the ruleset it fills in. It lists custom data that is not uploaded yet, books the data does
   not have, and changed options that Chummer Web does not apply yet.
3. **Save and compile**.

New characters made with that ruleset and its build method use the file's rules. Imported `.chum5`
characters that name the settings file use it too, so keep its original file name. Importing a file
with the same name again updates the ruleset.

## 3. Import or build characters

- **Import**: on **Characters**, choose one or more `.chum5` or `.chum5lz` files and a ruleset, then
  **Import**. Each character gets an import report listing anything the ruleset does not know; those
  items are kept as they were saved and still show on the sheet. See
  [importing characters](importing.md).
- **Build**: **New character** starts the builder with Priority, Sum to Ten, Point buy (karma) or
  Life modules. Life modules that let you pick an attribute or skill ask for it when you add them.
  **Edit character** on a sheet opens the builder again, for imported characters too.
- **Career mode**: **Move to career mode** on the sheet of a character still in creation lists
  anything the build check found, which you can fix or ignore. It asks for the starting nuyen roll
  of a lifestyle (roll real dice or tap **Roll**), then starts the logs with leftover karma (up to 7) and nuyen (up to 5,000¥) plus the roll.

**Edit character** on a career character's sheet opens the page for raising attributes and skills,
learning spells, initiation and buying gear. **Karma and nuyen logs** opens the logs, which include
the entries of an imported character: add what was gained or spent, change an entry's date or reason,
and undo logged purchases.

## Accounts

- `REGISTRATION=invite` (the default): admins create one-time sign-up links on **Admin**, **Users**.
- `REGISTRATION=open`: anyone who can reach the site can sign up.
- `REGISTRATION=closed`: only admins create accounts.

Admins can see and open every character on **Admin**, **Characters**, and reset passwords or disable
users on **Admin**, **Users**. Owners can share a read-only link to a sheet from the sheet's
**Share and manage** section.

## Configuration

| Variable             | Default           | What it does                                                               |
| -------------------- | ----------------- | -------------------------------------------------------------------------- |
| `ORIGIN`             | (required)        | Public URL of the app. Needed for login cookies and CSRF checks.           |
| `BETTER_AUTH_SECRET` | (required)        | Secret for signing sessions, 32 or more random characters.                 |
| `DATABASE_URL`       | set by compose    | Postgres connection string. Compose builds it from the `POSTGRES_` values. |
| `POSTGRES_USER`      | `chummer`         | User of the bundled database.                                              |
| `POSTGRES_PASSWORD`  | `chummer`         | Password of the bundled database. Change it.                               |
| `POSTGRES_DB`        | `chummer`         | Name of the bundled database.                                              |
| `PORT`               | `3000`            | Host port for the app.                                                     |
| `ADMIN_USERNAME`     | (none)            | Creates this admin on start if no admin exists yet.                        |
| `ADMIN_PASSWORD`     | (none)            | Password for `ADMIN_USERNAME`, 8 or more characters.                       |
| `REGISTRATION`       | `invite`          | Who can sign up: `open`, `invite` or `closed`.                             |
| `DATA_DIR`           | `/data` in Docker | Where uploaded rules data is stored (the `datapacks` volume).              |
| `BODY_SIZE_LIMIT`    | `100M` in Docker  | Largest request body. Rules data uploads need about 15 MB.                 |
| `BACKUP_DIR`         | `./backups`       | Host folder the backup service writes to.                                  |
| `BACKUP_INTERVAL`    | `86400`           | Seconds between backups.                                                   |
| `BACKUP_KEEP_DAYS`   | `14`              | Backups older than this many days are deleted.                             |

## Backups

The `backup` service in `docker-compose.yml` writes two files to `./backups` once a day:
`chummer-<time>.dump`, a Postgres dump of every account and character, and
`datapacks-<time>.tar.gz`, the uploaded rules data. Copy that folder somewhere safe, such as
another machine or cloud storage.

Take a backup right now:

```sh
docker compose run --rm backup once
```

### Restore

Stop the app, restore the database and the rules data, then start everything again. Replace the
file names with the backup you want.

```sh
docker compose stop app backup
docker compose exec -T db pg_restore --clean --if-exists --no-owner -U chummer -d chummer \
  < backups/chummer-20260101-030000.dump
docker compose run --rm --no-deps -v "$PWD/backups:/backups:ro" --entrypoint sh app \
  -c 'tar -xzf /backups/datapacks-20260101-030000.tar.gz -C /data'
docker compose up -d
```

Use your `POSTGRES_USER` and `POSTGRES_DB` in place of `chummer` if you changed them. To move to a
new server, copy the repository's `.env` and the two backup files, run `docker compose up -d`, then
restore as above.

## Upgrading

```sh
git pull
docker compose up -d --build
```

Migrations run on start. Take a backup first.

## Capacity

A load test of the production build (one Node.js process), with 50 connections requesting as fast as they
could for 15 seconds, served about 75 full character sheets a second (median 650 ms under that
load) and about 100 picker searches a second. A group of 50 players browsing normally stays well
under that.

## Health checks

`GET /healthz` answers `{"ok":true}` when the app and its database are up. Docker uses it for the
container's health status.
