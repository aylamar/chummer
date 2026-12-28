# Chummer Web: guide for agents

Chummer Web is a self-hosted, mobile-friendly, multi-user Shadowrun 5e character manager. It reads
Chummer5a's XML rules data and imports `.chum5` characters. The project plan lives in the
"Chummer Web project plan" doc; milestones M0 to M8 and their work packages (WP) come from it.

## Layout

| Path                   | What                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `apps/web`             | SvelteKit app (Svelte 5, adapter-node, Tailwind 4, Better Auth, Drizzle)  |
| `packages/expr`        | Chummer expression evaluator (`Rating * 7500`, `(12 + Rating)F`, ...)     |
| `packages/xml`         | Order-preserving XML DOM, XPath subset, custom data merge (`amend_` etc.) |
| `packages/data`        | Typed records and normalizers for each rules data file                    |
| `packages/engine`      | Pure rules engine: improvements, derived values, requirements             |
| `packages/chum5`       | `.chum5` / `.chum5lz` importer                                            |
| `tools/fetch-fixtures` | Downloads Chummer data, custom packs, test characters and C# source       |
| `tools/chummer-oracle` | Differential test against Chummer itself, run by CI (see its README)      |
| `tools/release`        | Drafts the next release: its version and notes (run by CI)                |
| `docs/`                | Guides for self-hosters and players                                       |
| `docker/`              | Container entrypoint, backup script and Caddy config                      |
| `.fixtures/` (ignored) | Output of `pnpm fixtures`; tests read real data from here                 |

## Commands

```sh
pnpm install
pnpm fixtures          # once; downloads Chummer5a data at the pinned commit into .fixtures/
pnpm db:up             # dev Postgres via docker-compose.dev.yml (or use any local Postgres)
cp apps/web/.env.example apps/web/.env   # read by pnpm dev
export DATABASE_URL=postgres://chummer:chummer@localhost:5432/chummer   # db:migrate needs it
pnpm --filter @chummer/web db:migrate
pnpm dev               # http://localhost:5173
pnpm test              # Vitest in every package (web tests need Postgres)
pnpm lint && pnpm check
pnpm --filter @chummer/web build && pnpm e2e   # Playwright, phone (390x844) and desktop
```

`pnpm e2e` uses its own `<database>_e2e` database. `pnpm dev` works with an empty
`BETTER_AUTH_SECRET`, but the build fails until you set one in `apps/web/.env`.

Set `TURBO_TELEMETRY_DISABLED=1` in sandboxes without internet access to Vercel.

## Conventions

- **Port faithfully.** Read the C# in `.fixtures/source/Backend` (the pinned commit in
  `tools/fetch-fixtures/fetch.mjs`) and cite the file and method in a comment above each port, e.g.
  `// Port of Chummer/Backend/Static/Managers/XmlManager.cs: AmendNodeChildren`.
- **When behaviour is unclear, follow Chummer**, not the rulebook, and leave a `// CHUMMER:` note.
- **Rules packages stay pure.** `packages/*` may not import `fs`, `path`, `http`, `postgres`,
  `drizzle-orm`, `svelte`, `@sveltejs/*` or call `fetch`. ESLint enforces this
  (`eslint.packages.js`). Tests may read fixtures with `node:fs`.
- **Never commit Chummer data files or test characters.** Load them from `.fixtures/`. Tests that
  need fixtures should skip with a clear message when `.fixtures/` is missing.
- **Every rules function has unit tests** built from real data records and, where possible, a real
  test character. Engine code keeps 90%+ line coverage.
- **Snapshots** are fine for whole-record output, reviewed by hand the first time.
- **Accuracy reports** (`packages/*/reports/*.md`) are written by the tests. Don't edit them by hand;
  commit the new version when a change moves the numbers.
- **Character documents store choices, never derived totals.** The engine recomputes totals.
- **Database access** goes through repository functions that take the `db` as a parameter, so tests
  can pass the per-file schema from `createTestDb()` (`apps/web/src/lib/server/db/test-db.ts`).
  Character queries are scoped to the owner unless the caller is an admin. `getCharacter()` also lets
  in the GM of the character's campaign; use `getOwnCharacter()` for what a GM may not do.
- **Route tests** call the real load functions, actions and endpoints through
  `apps/web/src/lib/server/test-app.ts`. `pnpm test` fails if the web app's `.ts` files fall below
  90% of lines or 80% of branches; Svelte components are left to `pnpm e2e`.
- **Schema changes:** edit `apps/web/src/lib/server/db/schema.ts`, then
  `pnpm --filter @chummer/web exec drizzle-kit generate --name <change>`. Never edit applied
  migrations. Avoid `pgEnum` (it pins tables to the `public` schema and breaks per-test schemas).
- **Imports in the web app** use the `#lib/...` alias with a file extension
  (`#lib/utils.ts`, `#lib/components/ui/index.ts`).
- **UI**: shadcn-style components in `apps/web/src/lib/components/ui`, built on Bits UI. Phone
  first: test at 390x844. Pickers open as full-screen sheets on phones.
- **Licence:** GPL-3.0-or-later. Start new source files with
  `// SPDX-License-Identifier: GPL-3.0-or-later`.
- **Env vars:** any new one goes in `.env.example`, `apps/web/src/env.ts` and the self-hosting doc.
- **Docs:** when a button, page or step changes, update `docs/` in the same PR.

## Releases

After each app change on `master`, CI publishes the Docker image as `edge` and updates one draft on
the [releases page](https://github.com/aylamar/chummer/releases) with the changes since the last
release. Nothing is released until a maintainer publishes that draft. Then `release.yml` publishes
the image under its version and as `latest`.

The draft suggests a version. To release under another one, edit the draft's tag; saving it as a draft
keeps that version while more is merged. Everything above the **What's Changed** part is yours to write
and stays; CI rewrites that part after each merge.

The commit titles since the last release decide the version, and are the lines people read in the
notes. A squashed pull request gets its title from the pull request, so write that for them.

| Title                                       | Listed under     | Version       | Before 1.0.0  |
| ------------------------------------------- | ---------------- | ------------- | ------------- |
| `feat!: ...`, or `BREAKING CHANGE:` in body | Breaking changes | 1.4.2 → 2.0.0 | 0.4.2 → 0.5.0 |
| `feat: ...`                                 | Features         | 1.4.2 → 1.5.0 | 0.4.2 → 0.5.0 |
| `fix: ...`                                  | Bug fixes        | 1.4.2 → 1.4.3 | 0.4.2 → 0.4.3 |
| `perf: ...` and any other type              | Improvements     | 1.4.2 → 1.4.3 | 0.4.2 → 0.4.3 |
| `ci:`, `docs:`, `test:`, `style:`, `chore:` | not listed       |               |               |

A change is breaking when a self-hoster has to do something by hand to upgrade, such as setting a new
required variable. Self-hosters pull `docker-compose.yml` and `docker/` from `master` but run the last
release, so changes there must work with that image too. The versions in `package.json` files are not
used; the tags are the only record.

## Definition of done for a work package

1. `pnpm lint`, `pnpm check` and `pnpm test` pass, and `pnpm e2e` if the UI changed.
2. New code has tests; engine code has 90%+ line coverage.
3. CI's **Build success** check passes. It is the only one `master` requires and covers every other
   job, including the comparison with Chummer when `packages/` changed.
4. The PR lists what was ported, what was skipped and why, and open questions.
5. One package per PR where possible, under about 1,000 changed lines excluding snapshots.
