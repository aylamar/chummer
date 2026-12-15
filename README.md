# Chummer Web

A self-hosted, mobile-friendly, multi-user Shadowrun 5e character manager. It reads
[Chummer5a](https://github.com/chummer5a/chummer5a)'s XML rules data, including custom data
folders and `amend_` files, and imports existing `.chum5` characters.

> Status: early development. See the milestones in the project plan.

## Self-hosting

```sh
cp .env.example .env    # set ORIGIN, BETTER_AUTH_SECRET and POSTGRES_PASSWORD
docker compose up -d    # app on http://localhost:3000, Postgres 17 alongside
```

The app runs database migrations on start. The first admin comes from `ADMIN_USERNAME` and
`ADMIN_PASSWORD`, or from the one-time `/setup` page if those are not set. `REGISTRATION` controls
sign-up: `invite` (default, admins create one-time links on the Users page), `open` or `closed`.

Rules data is not bundled. After first login an admin opens Admin, Rules data, uploads a zip of
Chummer's `data/` folder (and any `customdata/` folders), then creates a ruleset from them. Uploaded
packs are stored under `DATA_DIR` (`/data` in the image, kept in the `datapacks` volume).
`BODY_SIZE_LIMIT` caps request bodies; the image sets it to `100M` so uploads fit.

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
