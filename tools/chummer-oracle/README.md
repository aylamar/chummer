# Chummer oracle

A differential test against Chummer itself. The engine is a port of Chummer5a, so the best check
that a rule is right is to ask Chummer what it computes for the same character.

## How it works

`.github/workflows/chummer-oracle.yml` runs on pull requests and pushes that touch `packages/`,
and by hand from the Actions tab:

On other pull requests the workflow starts but skips these jobs, which GitHub counts as passed. This
keeps the checks that `master` requires from waiting forever.

1. **inputs** (Linux) writes the characters for Chummer to load into an `oracle-input` artifact:
   - `samples/`: twelve complete sample characters (`ORACLE_SAMPLES` in
     `packages/chum5/src/oracle.test.ts`), chosen to cover each build method, career mode, every
     kind of magic and resonance user, heavy ware and vehicles;
   - `roundtrip/`: this repository's export of each of those;
   - `generated/`: 6 random characters built through the engine's commands
     (`packages/engine/src/test-utils/random-character.ts`) and exported;
   - `extra/`: characters from `ORACLE_EXTRA_CHARACTERS_URL`, if that secret is set (see below).
2. **chummer** (Windows) builds the pinned Chummer5a (the commit in
   `tools/fetch-fixtures/fetch.mjs`) with `ChummerWebOracle.cs` added to its test project, or
   takes that build from the cache. It loads every input character in a Chummer process of its
   own, one per core (a process slows down with every character it has loaded), gives each 90
   seconds, and writes what Chummer computes for each character to a `chummer-oracle` artifact:
   attribute totals and maximums, essence, initiative, condition monitors, limits, armor,
   composure and the other derived values, every skill's pool and karma and point cost, skill
   groups, quality karma, each weapon's pool, damage, AP and accuracy, the total cost of every
   item, and the nuyen left of characters in creation.
3. **compare** (Linux) runs `packages/chum5/src/oracle.test.ts` against those files and publishes
   `oracle-accuracy.md` in the job summary and as an artifact. The round trip compares what
   Chummer computes for our export of a file with what it computes for the file itself, so
   anything the export loses shows up.

Nothing Chummer wrote is committed: the oracle files describe Chummer's test characters, which
stay out of the repository like the characters themselves.

## Running the comparison locally

```sh
pnpm fixtures
gh run download --name chummer-oracle --dir .fixtures/oracle        # latest run of the workflow
gh run download --name oracle-input --dir .fixtures/oracle-input
pnpm --filter @chummer/chum5 exec vitest run src/oracle.test.ts
```

The test skips when `.fixtures/oracle/` is missing, so `pnpm test` works without it.
`ORACLE_MIN` (a fraction, e.g. `0.95`) makes the test fail below that share of matching values.

## Adding characters

The 34 sample characters lean on street samurai, adepts and mages saved by older Chummer
versions. Before this change they had:

| Gap                                     | Samples |
| --------------------------------------- | ------- |
| Point buy (Karma) or Life Module builds | 0       |
| A.I. characters (programs)              | 0       |
| Characters in career mode               | 7       |
| Technomancers                           | 5       |
| Riggers with more than two vehicles     | 2       |
| Dwarves and trolls                      | 3       |

The generated characters fill the build-method, talent and gear gaps with random but legal
choices; they are only as varied as the commands the engine offers. Real characters are still the
best test. To add some without committing them:

- Zip the `.chum5` files, put the zip where the runner can fetch it (a release asset of a private
  repository, or any download link), and set its URL as the `ORACLE_EXTRA_CHARACTERS_URL`
  repository secret. Chummer loads them on the next run, and the report checks the engine
  against Chummer's values for each, under `extra/`.
- Characters saved by a current Chummer give the cleanest comparison; older saves are upgraded by
  Chummer on load the same way they are here.
