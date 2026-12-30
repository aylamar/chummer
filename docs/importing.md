# Importing characters from Chummer

Chummer Web imports the `.chum5` and compressed `.chum5lz` files that Chummer5a saves for Shadowrun
5th edition.

## How to import

An admin first needs to upload rules data and create a ruleset with the books and custom data your
characters use (see the [self-hosting guide](self-hosting.md#2-upload-rules-data)).

1. Open **Characters** and choose **Import**.
2. Choose one or more files, pick the ruleset, and choose **Import files**. On a computer you can
   also drop the files anywhere on the page.
3. Each file gets a line in the results, with a link to the character's sheet.

You can import up to 30 files at a time. A file can be up to 20 MB, and one import up to 40 MB.
Only a character with more on it than any real one is refused as too large; portraits do not count.

To read a character's import report later, open **More** on its sheet and choose **Import report**.

## What is kept

Everything in the file is read: identity and notes, attributes, skills and specializations,
qualities, magic and resonance, gear, weapons, armor, cyberware, vehicles, lifestyles, contacts,
the karma and nuyen logs, and the calendar.

Items are matched to the ruleset by their Chummer id, then by name. An item the ruleset does not
know is kept exactly as it was saved and still shows on the sheet. The import report lists it, so an
admin can add the missing book or custom data to the ruleset. If another ruleset has it, you can
[change the character's ruleset](using.md#change-the-ruleset) instead of importing it again.

Imported characters use the bonuses Chummer saved with them, so their sheets match what Chummer
showed. Items you add afterwards get their bonuses from Chummer Web's own rules engine.

## Creation and career mode

A character saved in creation mode opens in the builder, where you can finish it. A character saved
in career mode stays in career mode, with its karma and nuyen balances taken from its logs.

## Exporting back to Chummer

Open **More** on the sheet and choose **Export .chum5**. The
[wishlist](using.md#plan-purchases-with-a-wishlist) is not exported, because Chummer has none. Nor is gear
that is still [on order](using.md#order-gear-for-delivery), although its nuyen is spent: receive or cancel it first.

## Notes

**Notes** and **Game Notes** in the file become two notes in the character's folder; see
[Take notes](using.md#take-notes). Exporting puts them back, under whatever name you gave them and in
whatever folder they are. If you deleted one, it is blank in the file. Your other notes are not
exported, because the file has no place for them.

Headings, bold, italics, strikethrough, lists and links are converted both ways, between Chummer's
rich text and Markdown. Chummer's other formatting, such as colors and fonts, is left out.

## Limits

- Shadowrun 4th and 6th edition files are not supported.
- Chummer's print sheets are not available. Print the sheet page from your browser instead.
