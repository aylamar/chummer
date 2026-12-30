# Chummer Web

A self-hosted, mobile-friendly Shadowrun 5e character manager for you and your group. It reads
[Chummer5a](https://github.com/chummer5a/chummer5a)'s XML rules data, including custom data
folders and `amend_` files, and imports existing `.chum5` characters.

> **Built on Chummer5a.** This project is heavily based on the work of the
> [Chummer5a](https://github.com/chummer5a/chummer5a) team, who have mapped Shadowrun 5e's rules in
> code and data over many years. See [Credits](#credits) for what comes from them.

- **Build** characters with Priority, Sum to Ten, Point buy (karma) or Life modules, checked against
  the rules as you go.
- **Play** from your phone: track damage and Edge, roll any pool from the sheet, and see what each
  item does.
- **Advance** in career mode, with karma and nuyen logs.
- **Move characters** in from Chummer, and back out as `.chum5` files.
- **Run a campaign:** players join with their characters, and the GM can open and edit them.
- **Share** read-only sheets by link.
- **Host** it for a group: one account per player, and admins who can see every character.

## Documentation

| Guide                                            | What it covers                                                  |
| ------------------------------------------------ | --------------------------------------------------------------- |
| [Self-hosting](docs/self-hosting.md)             | Setup, HTTPS, rules data, accounts, settings, backups, upgrades |
| [Using Chummer Web](docs/using.md)               | Building, playing, advancing and sharing characters             |
| [Importing characters](docs/importing.md)        | What an import from Chummer keeps, and its limits               |
| [Conventions](CLAUDE.md)                         | Code layout and rules for contributors and coding agents        |
| [Chummer oracle](tools/chummer-oracle/README.md) | How the rules engine is tested against Chummer itself           |

## Self-hosting

You need Docker with Docker Compose.

```sh
git clone https://github.com/aylamar/chummer.git
cd chummer
cp .env.example .env    # then set ORIGIN, BETTER_AUTH_SECRET, POSTGRES_PASSWORD and ADMIN_PASSWORD
docker compose up -d    # the app on http://localhost:3000, with Postgres and daily backups
```

Rules data is not included. After the first login, an admin uploads a zip of Chummer's `data` folder
and creates a ruleset from it. The [self-hosting guide](docs/self-hosting.md) goes through each step,
and says how to [use your own Postgres server](docs/self-hosting.md#use-your-own-postgres-server)
instead of the bundled one.

## Development

You need Node 22, pnpm 10 and Docker. Instead of Docker you can use your own Postgres 16 or newer,
with a `chummer` database, user and password.

```sh
pnpm install
cp apps/web/.env.example apps/web/.env
pnpm db:up              # starts Postgres 17 in Docker
export DATABASE_URL=postgres://chummer:chummer@localhost:5432/chummer
pnpm --filter @chummer/web db:migrate
pnpm dev                # http://localhost:5173
```

Open `/setup` to create the first admin account.

`pnpm lint`, `pnpm check`, `pnpm test` and `pnpm e2e` run the checks that CI runs. Run
`pnpm fixtures` once before testing: it downloads Chummer5a's data files and sample characters into
`.fixtures/`. [CLAUDE.md](CLAUDE.md) has the code layout, all commands and the conventions.

## Credits

Chummer Web would not exist without [Chummer5a](https://github.com/chummer5a/chummer5a) and
[everyone who has contributed to it](https://github.com/chummer5a/chummer5a/graphs/contributors).
Chummer5a itself continues the original Chummer by Keith Rudolph and Adam Schmidt. This project
takes from it:

- **The rules logic.** Much of the rules engine is a modified port, begun in December 2026, of
  Chummer5a's C# code to TypeScript: bonuses, build costs, dice pools, gear and career advancement.
  Comments in the code name the Chummer5a file or method that each port comes from.
- **The rules data.** Chummer Web reads the XML files that the Chummer5a team maintains, and their
  custom data format. They are not included here; you supply your own copy.
- **The character format.** `.chum5` and `.chum5lz` files are Chummer5a's, and imports and exports
  follow how it reads and writes them.
- **The tests.** The engine is checked against Chummer5a's sample characters, and against what
  Chummer5a itself computes.

If you find Chummer Web useful, please [support the Chummer5a team](https://ko-fi.com/Z8Z7IP4E).
Chummer Web is a separate project that they do not maintain, so report problems with it
[here](https://github.com/aylamar/chummer/issues), not to them.

## Licence

GPL-3.0-or-later, the same as Chummer5a, whose code this project ports. See [LICENSE](LICENSE).
