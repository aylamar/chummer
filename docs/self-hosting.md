# Self-hosting Chummer Web

This guide takes a fresh server to a running app with a playable character. You need a machine with
Docker and Docker Compose, and a copy of Chummer5a's `data` folder, from a Chummer5a install or
[its GitHub repository](https://github.com/chummer5a/chummer5a/tree/master/Chummer/data). Chummer Web
does not ship any sourcebook data.

1. [Start the app](#1-start-the-app), and [put it on the internet](#put-it-on-the-internet)
2. [Upload rules data](#2-upload-rules-data)
3. [Add characters](#3-add-characters)

For later: [accounts](#accounts), [configuration](#configuration),
[your own Postgres server](#use-your-own-postgres-server), [backups](#backups),
[upgrading](#upgrading), [changing the code](#if-you-change-the-code), [capacity](#capacity) and [health checks](#health-checks).

## 1. Start the app

```sh
git clone https://github.com/aylamar/chummer.git
cd chummer
cp .env.example .env
```

Edit `.env`:

- `ORIGIN`: the address people type to reach the app, such as `https://chummer.example.com` or
  `http://localhost:3000`. Logins fail if this does not match.
- `BETTER_AUTH_SECRET`: a long random string. `openssl rand -base64 32` makes one.
- `POSTGRES_PASSWORD`: a password for the bundled database, using only letters and digits.
  `openssl rand -hex 24` makes one. Characters such as `/` and `#` break the connection string. Choose
  it now: Postgres only reads it on the first start, so changing it here later locks the app out.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD`: the first admin account, created on the first start. Set the
  password before that start. If you leave it empty, you create the admin in the browser at `/setup`
  instead, and until you do, anyone who can open the app can make themselves the admin.

If you already run a Postgres server and want to use it,
[set it up](#use-your-own-postgres-server) before you go on.

Then start it:

```sh
docker compose up -d
docker compose ps        # app shows "healthy" after about 30 seconds
```

This downloads a ready-made image of the app from
[GitHub's container registry](https://github.com/aylamar/chummer/pkgs/container/chummer), for 64-bit
Intel, AMD and ARM machines such as a Raspberry Pi 4 or 5. If the download fails, Compose builds the
same image from the code, which takes a few minutes.

The app listens on port 3000 (change `PORT` in `.env` for another host port). It applies database
migrations every time it starts, so upgrades need no extra step.

Port 3000 answers on this machine only. To let other devices on your home network use it without
HTTPS, set `BIND_ADDRESS=0.0.0.0`, `ORIGIN=http://<this machine's address>:3000` and an empty
`ADDRESS_HEADER=`. Do not forward that port to the internet.

### Put it on the internet

People reach the app through a proxy that adds HTTPS. Pick one:

**The bundled Caddy proxy.** Point a domain name at your public address, forward ports 80 and 443 on
your router to this machine, and set in `.env`:

```sh
COMPOSE_PROFILES=https
DOMAIN=chummer.example.com
ORIGIN=https://chummer.example.com
```

Then run `docker compose up -d`. Caddy gets the certificate by itself. On Docker Desktop (Windows and
macOS), containers may see every visitor under one address, which makes everyone share the login
limits; a tunnel avoids that.

**A Cloudflare Tunnel.** No ports to forward. Run `cloudflared` on this machine, point the tunnel at
`http://localhost:3000`, and set `ORIGIN` to the tunnel's `https://` address and
`ADDRESS_HEADER=cf-connecting-ip`.

**Your own proxy** (nginx, Traefik). Point it at `http://127.0.0.1:3000`. It must set
`X-Forwarded-For`, and allow uploads of 100 MB. With several proxies in a row, set `XFF_DEPTH` to how
many there are. An open note keeps a connection open to show what others type, so the proxy must not
hold responses back (nginx and Traefik do not here) and should allow a connection to be quiet for at
least 30 seconds.

Before you open it up, check that:

- `ADMIN_PASSWORD`, `POSTGRES_PASSWORD` and `BETTER_AUTH_SECRET` are long and random.
- `REGISTRATION` is `invite` or `closed`.
- Admins have [two-factor login](#two-factor-login) on.
- `BIND_ADDRESS` is `127.0.0.1`, and your router does not forward port 3000. Docker's published ports
  can bypass host firewalls such as `ufw`.

## 2. Upload rules data

1. Log in as the admin and open **Admin**, then **Rules data**.
2. Zip Chummer's `data` folder and upload it. It is listed as base data.
3. Optional: zip each folder from Chummer's `customdata` folder and upload it the same way. It is
   listed as custom data. Custom data can add records and change existing ones with Chummer's
   `amend_`, `override_` and `custom_` files.
4. Choose **New ruleset**, give it a name, pick the base data, tick the custom data to apply (in
   order), and tick the books you allow. Leave every book unticked to allow all of them.
5. **Save and compile**. The compile report lists anything that could not be applied.

The first ruleset becomes the default. Characters remember which ruleset they were made with,
and players can [change it](using.md#change-the-ruleset) later.

To delete a ruleset, choose **Delete** next to it. If characters or campaigns use it, pick the ruleset
to move them to first; the default one is filled in. Every character keeps its items, edits and logs,
and its history says that you moved it. **Do not move them** leaves the characters without rules, so
they lose most of their numbers until someone changes their ruleset.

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

### Descriptions

The rules data says what an item changes but has no rulebook text, so anyone with an account can
write a description. Everyone on the server sees it, and so does anyone with a share link to a
character that has the item. A description can be up to 4,000 characters, and a person can save 200 a
day; admins have no limit. Descriptions are kept in the database, so uploading new rules data does
not remove them.

## 3. Add characters

On **Characters**, choose **Import** to bring in `.chum5` files, or **New character** to build one.
These guides are for your players too:

- [Importing characters](importing.md): what an import keeps, and what its report means.
- [Using Chummer Web](using.md): building, playing, career mode and sharing.

## Accounts

- `REGISTRATION=invite` (the default): admins create sign-up links on **Admin**, **Users**. Each link
  works once and expires after 14 days.
- `REGISTRATION=open`: anyone who can reach the site can sign up, up to 10 accounts an hour from one
  address.
- `REGISTRATION=closed`: only admins create accounts.

On **Admin**, **Users**, admins can also create accounts, reset passwords, make other people admins,
and disable or delete users. On **Admin**, **Characters**, they can see, open and edit every
character. Admins can also open and manage every campaign, private ones included. Deleting a user
deletes their characters, their notes and the campaigns they run; other players' characters are not affected.

After 10 failed logins for one username from the same address, or 50 from the same address in total,
further attempts are refused. The limits cover the last 15 minutes.

### Campaign spoilers

An admin may also be a player, so by default admins do not see what other GMs hide from their players.
The GM screen shows them fights the way players see them and leaves out NPCs, the lists of every
user's characters leave out the hidden ones, the calendar leaves out the GM's private events and
notes, and a campaign's contacts are shown as its players see them. To see everything, choose **Show** under **Campaign spoilers** in your account settings.
It counts for you alone, in every campaign, until you choose **Hide**. Campaigns you run
yourself always show everything.

Calendar events that a player has not shared with you stay hidden, also with **Show**.

Until then a direct link to a hidden NPC says that there is no such character, and you cannot add or
change NPCs and contacts in other GMs' campaigns. This avoids surprises, but it does not lock anything: any admin can
choose **Show**.

### Two-factor login

Anyone, admin or player, can turn on two-factor login on their account page. Nobody has to.
[Using Chummer Web](using.md#two-factor-login) has the steps. After 10 wrong codes in a row, the
account's code step is locked for 15 minutes.

If a player loses their phone and backup codes, choose **Turn off two-factor** beside their name on
**Admin**, **Users**. It also logs them out everywhere. Make sure the request really comes from them.

If you are locked out yourself and no other admin can help, turn it off on the server:

```sh
docker compose exec app node scripts/two-factor-off.js <username>
```

The codes depend on the time, so keep the server's clock right. They are also encrypted with
`BETTER_AUTH_SECRET`: if you change it, everyone with two-factor login on is locked out until you
turn it off for them.

## Configuration

Set these in `.env`, then run `docker compose up -d` to apply them.

| Variable             | Default           | What it does                                                                |
| -------------------- | ----------------- | --------------------------------------------------------------------------- |
| `ORIGIN`             | (required)        | Public URL of the app. Needed for login cookies and CSRF checks.            |
| `BETTER_AUTH_SECRET` | (required)        | Secret for logins and two-factor codes, 32 or more random characters.       |
| `DATABASE_URL`       | set by compose    | Your own Postgres server, with the `COMPOSE_FILE` below. Otherwise ignored. |
| `COMPOSE_FILE`       | (none)            | Turns the bundled database off. See the next section.                       |
| `POSTGRES_USER`      | `chummer`         | User of the bundled database.                                               |
| `POSTGRES_PASSWORD`  | `chummer`         | Password of the bundled database. Set your own before the first start.      |
| `POSTGRES_DB`        | `chummer`         | Name of the bundled database.                                               |
| `PORT`               | `3000`            | Host port for the app.                                                      |
| `BIND_ADDRESS`       | `127.0.0.1`       | Host address the port listens on. `0.0.0.0` opens it to your network.       |
| `CHUMMER_IMAGE`      | latest published  | App image to run. See [Upgrading](#upgrading).                              |
| `COMPOSE_PROFILES`   | (none)            | `https` starts the bundled Caddy proxy.                                     |
| `DOMAIN`             | (none)            | Domain name Caddy gets a certificate for.                                   |
| `ADDRESS_HEADER`     | `x-forwarded-for` | Header with the visitor's address, set by the proxy. Empty without one.     |
| `XFF_DEPTH`          | `1`               | How many proxies in a row add to `X-Forwarded-For`.                         |
| `APP_MEMORY`         | `1g`              | Most memory the app container may use.                                      |
| `STORAGE_QUOTA_MB`   | `500`             | Database space per user for characters, portraits and notes. `0`: no limit. |
| `ADMIN_USERNAME`     | (none)            | Creates this admin on start if no admin exists yet.                         |
| `ADMIN_PASSWORD`     | (none)            | Password for `ADMIN_USERNAME`, 8 or more characters.                        |
| `REGISTRATION`       | `invite`          | Who can sign up: `open`, `invite` or `closed`.                              |
| `DATA_DIR`           | `/data` in Docker | Where uploaded rules data is stored (the `datapacks` volume).               |
| `BODY_SIZE_LIMIT`    | `100M` in Docker  | Largest request body. Rules data uploads need about 15 MB.                  |
| `BACKUP_DIR`         | `./backups`       | Host folder the backup service writes to.                                   |
| `BACKUP_INTERVAL`    | `86400`           | Seconds between backups.                                                    |
| `BACKUP_KEEP_DAYS`   | `14`              | Backups older than this many days are deleted.                              |
| `BACKUP_PG_VERSION`  | `18`              | Version of `pg_dump` for your own Postgres server.                          |
| `BACKUP_DATABASE`    | `true`            | `false` leaves your own Postgres server out of the backups.                 |

A character's [history](using.md#see-the-history-and-go-back) uses about 15 KB for each saved change.
When it takes a user over `STORAGE_QUOTA_MB`, their oldest history is deleted to make room.

## Use your own Postgres server

Chummer Web can use a Postgres server that you already run, or a managed one. The bundled database is
then not started. You need Postgres 16 or newer, and Docker Compose 2.24 or newer
(`docker compose version`). If you already have characters in the bundled database, follow
[Move from the bundled database](#move-from-the-bundled-database).

1. On your server, create a user and a database that it owns. The app creates its own tables there,
   and changes them when you upgrade.

   ```sql
   CREATE USER chummer WITH PASSWORD 'your-password';
   CREATE DATABASE chummer OWNER chummer;
   ```

2. Set both of these in `.env`. The `POSTGRES_` values are no longer used.

   ```sh
   COMPOSE_FILE=docker-compose.yml:docker-compose.external-db.yml
   DATABASE_URL=postgres://chummer:your-password@db.example.com:5432/chummer?sslmode=require
   ```

3. Run `docker compose up -d`. `docker compose ps` lists `app` and `backup`, but no `db`. If the app
   keeps restarting, `docker compose logs app` says why.

About those two settings:

- **Special characters in the password** must be percent-encoded: `@` is `%40`, `/` is `%2F`, `#` is
  `%23`, `$` is `%24` and `%` is `%25`.
- **Encryption:** `sslmode=require` encrypts the connection but does not check who answers. If your
  server has a certificate from a public authority, use `sslmode=verify-full&sslrootcert=system` to
  check that too. Leave `?sslmode=require` out only for a server without TLS on a network you trust.
- **A server on this machine:** use `host.docker.internal` as the host, because `localhost` is the
  container itself. On Linux, Postgres must also listen on Docker's address (`listen_addresses` in
  `postgresql.conf`) and let Docker's networks in (`pg_hba.conf`).
- **On Windows,** put `;` instead of `:` between the file names in `COMPOSE_FILE`.
- **If you have a `docker-compose.override.yml`,** add it to the end of `COMPOSE_FILE`. Compose no
  longer reads it by itself.

The [backups](#backups) cover your server too. `pg_dump` cannot dump a server newer than itself, so
for a Postgres newer than 18, set `BACKUP_PG_VERSION` to its version. If you already back up that
server, `BACKUP_DATABASE=false` leaves it out. The uploaded rules data is always backed up, because
it is not in the database.

### Move from the bundled database

Do step 1 above. Then, with `.env` still unchanged, stop the app and take a last backup:

```sh
docker compose stop app
docker compose run --rm backup once
docker compose down
```

Now change `.env` as in step 2, and restore the newest `chummer-<time>.dump` as described under
[Restore to your own Postgres server](#restore-to-your-own-postgres-server). The rules data stays
where it is.

The old database is kept in the `pgdata` volume. To go back to it, run `docker compose down`, take the
two settings out of `.env` and run `docker compose up -d`. Changes made since the move are not in it.

## Backups

The `backup` service in `docker-compose.yml` writes two files to `./backups` once a day:
`chummer-<time>.dump`, a Postgres dump of every account and character, and
`datapacks-<time>.tar.gz`, the uploaded rules data. Only root can read them.

Copy them to another machine or cloud storage, because a backup on the same disk dies with it. Keep a
copy of `.env` as well: the backup service does not include it. Encrypt these copies, for example
with `restic` or `age`. The backups hold every account and character, and `.env` holds your database
password and `BETTER_AUTH_SECRET`, which signs everyone's logins.

Take a backup right now:

```sh
docker compose run --rm backup once
```

### Restore

Stop the app, restore the database and the rules data, then start everything again. Replace the
file names with the backup you want.

```sh
docker compose stop app backup
sudo cat backups/chummer-20260101-030000.dump | \
  docker compose exec -T db pg_restore --clean --if-exists --no-owner -U chummer -d chummer
sudo cat backups/datapacks-20260101-030000.tar.gz | \
  docker compose run --rm --no-deps -T --entrypoint tar app -xzf - -C /data
docker compose up -d
```

Use your `POSTGRES_USER` and `POSTGRES_DB` in place of `chummer` if you changed them. To move to a
new server, copy the repository's `.env` and the two backup files, run `docker compose up -d`, then
restore as above.

### Restore to your own Postgres server

With [your own Postgres server](#use-your-own-postgres-server) there is no `db` container, so the
backup service restores the database. This replaces what Chummer Web has in it now.

```sh
docker compose stop app backup
docker compose run --rm --entrypoint sh backup -c \
  'pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" /backups/chummer-20260101-030000.dump'
docker compose up -d
```

On Postgres 16, `pg_restore` reports one error about `transaction_timeout`. It is harmless: that
setting came with Postgres 17. To restore the rules data as well, run the `datapacks` command above
before `docker compose up -d`.

## Upgrading

Take a backup first, then update. Database migrations run on start.

```sh
docker compose run --rm backup once
git pull
docker compose pull
docker compose up -d
```

`docker image prune` then frees the space of the old version.

The [releases page](https://github.com/aylamar/chummer/releases) says what is new in each version, and
which ones need something from you to upgrade.

### `latest`, `edge` or one version

`CHUMMER_IMAGE` in `.env` decides which image `docker compose pull` gets:

| `CHUMMER_IMAGE`                  | What you get                                 | Who it is for                                        |
| -------------------------------- | -------------------------------------------- | ---------------------------------------------------- |
| `ghcr.io/aylamar/chummer:latest` | The newest release. This is the default.     | Most servers, and any that your group relies on      |
| `ghcr.io/aylamar/chummer:edge`   | Every change once its tests pass, unreleased | Trying changes early, best on a separate test server |
| `ghcr.io/aylamar/chummer:1.4`    | The newest fixes for 1.4, no new features    | Servers that should change as little as possible     |
| `ghcr.io/aylamar/chummer:1.4.2`  | Always that release                          | Choosing the moment of every upgrade yourself        |

To switch, back up, set the line in `.env`, and pull:

```sh
docker compose run --rm backup once
# in .env: CHUMMER_IMAGE=ghcr.io/aylamar/chummer:edge
docker compose pull
docker compose up -d
```

None of these update a running server by themselves: you get a newer image when you pull.

**Going back to an older image**, such as from `edge` to `latest`, does not undo changes the newer one
made to the database, and the older app may not work with them. Either wait for a release that
includes them, or [restore](#restore) the backup from before you
switched.

In a version such as `1.4.2`, the last number goes up for fixes, the middle one for new features, and
the first one when an upgrade needs a step from you. Before `1.0.0`, the middle number goes up for
both.

If you upgrade from a version without `BIND_ADDRESS`, port 3000 now answers on this machine only. See
[Start the app](#1-start-the-app) to open it to your network or the internet.

## If you change the code

Give your build its own name in `.env`, so that `docker compose pull` does not replace it with the
published image, then build it:

```sh
echo 'CHUMMER_IMAGE=chummer-web:local' >> .env
docker compose up -d --build
```

Chummer Web is licensed under the GPL, and its About page links to the source code of this
repository. If other people use a version you have changed, point `SOURCE_URL` in
`apps/web/src/lib/about.ts` to your own source.

## Capacity

One server comfortably handles a group of 50 players. In a load test of the production build (one
Node.js process), 50 connections requesting as fast as they could for 15 seconds got about 75 full
character sheets a second (median 650 ms under that load), or about 100 picker searches a second.

## Health checks

`GET /healthz` answers `{"ok":true}` when the app and its database are up. Docker uses it for the
container's health status.
