# Chummer Web

A self-hosted, mobile-friendly, multi-user Shadowrun 5e character manager. It reads
[Chummer5a](https://github.com/chummer5a/chummer5a)'s XML rules data, including custom data
folders and `amend_` files, and imports existing `.chum5` characters.

Build characters on your phone with Priority, Sum to Ten, Karma or Life Module builds, play them
in career mode with a karma and nuyen log, and share read-only sheets. One account per player, with
admins who can see every character.

## Self-hosting

```sh
cp .env.example .env    # set ORIGIN, BETTER_AUTH_SECRET, POSTGRES_PASSWORD and ADMIN_PASSWORD
docker compose up -d    # app on http://localhost:3000, Postgres 17 and daily backups alongside
```

Rules data is not bundled: an admin uploads a zip of Chummer's `data` folder after the first login.
The [self-hosting guide](docs/self-hosting.md) covers setup, configuration, backups, restores and
upgrades, and [importing characters](docs/importing.md) explains what an import keeps.

## Development

Needs Node 22, pnpm 10 and Postgres (17 via Docker, or any local Postgres 16+).

```sh
pnpm install
pnpm db:up && pnpm --filter @chummer/web db:migrate
pnpm dev
```

`pnpm fixtures` downloads Chummer5a's data files and sample characters (used by tests) into
`.fixtures/`. `pnpm test`, `pnpm lint`, `pnpm check` and `pnpm e2e` run the checks CI runs.
See [CLAUDE.md](CLAUDE.md) for conventions.

## Licence

GPL-3.0-or-later, the same as Chummer5a. See [LICENSE](LICENSE).
