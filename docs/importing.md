# Importing characters from Chummer

Chummer Web imports `.chum5` files and compressed `.chum5lz` files saved by Chummer5a for
Shadowrun 5th edition.

## How to import

1. Make sure an admin has uploaded rules data and built a ruleset that has the books and custom
   data your characters use (see the [self-hosting guide](self-hosting.md)).
2. Open **Characters**, choose one or more files, pick the ruleset, and choose **Import**.
3. Each file gets a line in the results. Open a character to see its sheet, or its
   **Import report** under **Share and manage**.

## What is kept

Everything in the file is read: identity and notes, attributes, skills and specializations,
qualities, magic and resonance, gear, weapons, armor, cyberware, vehicles, lifestyles, contacts,
the karma and nuyen expense log, and the calendar.

Items are matched to the ruleset by their Chummer id, then by name. An item the ruleset does not
know is still kept exactly as it was saved and shown on the sheet; the import report lists it so
you can add the missing book or custom data to the ruleset.

Imported characters use the bonuses Chummer saved with them, so their sheets match what Chummer
showed. After you change an imported character, items you add get their bonuses from Chummer Web's
own rules engine.

## Creation and career mode

A character saved in Chummer's creation mode opens in the builder, where you can finish it. A
character saved in career mode opens in career mode with its karma and nuyen balances taken from its
expense log.

## Limits

- To export back to `.chum5`, open **Share and manage** on the sheet and choose **Export .chum5**.
- Shadowrun 4th and 6th edition files are not supported.
- Chummer's print sheets are not available; use the sheet page or the browser's print.
