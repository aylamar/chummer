# Using Chummer Web

This guide is for players. It assumes someone has already set up the server and a ruleset; if that is
you, start with the [self-hosting guide](self-hosting.md).

Chummer Web is heavily based on [Chummer5a](https://github.com/chummer5a/chummer5a), the desktop
character manager. Its team made the rules data and logic behind this app; see the
[credits](../README.md#credits). **About, licence and source code**, at the bottom of every page, has
the same credit, the licence and a link to the source.

## Build a character

1. Open **Characters** and choose **New character**.
2. Pick the ruleset and a build method: Priority, Sum to Ten, Point buy (karma) or Life modules.
3. Choose **Start building** and work through the tabs. Changes save as you go, and a message after
   each one offers **Undo**.
4. The **Finish** tab lists anything the build check found.

To bring in a character you already have, see [importing characters](importing.md).

## Move to career mode

When creation is done, choose **Move to career mode** on the **Finish** tab. The same button on the
sheet takes you there.

- Fix what the build check found, or tick the box to ignore it, for example for house rules.
- Enter the starting nuyen roll for your lifestyle. Roll real dice, or tap **Roll**.
- The logs start with your leftover karma (up to 7, unless the ruleset's settings change it) and
  leftover nuyen (up to 5,000¥) plus the roll.

A character cannot go back to creation. To keep the version you built, duplicate it first.

## Play from the sheet

- **Damage and Edge** are on the **Overview** tab. On the other tabs they are in the line under the
  tabs, or beside the sheet on wide screens. Wounds lower your dice pools automatically.
- **Dice:** tap a dice pool to roll it, or **Roll dice** for any number of dice. The roller handles
  limits and thresholds, and can spend Edge to push the limit or reroll misses.
- **Items:** tap an item's name to see what it does. **Group by** sorts long lists by type,
  legality, location or whether the item is equipped.
- **Notes** are written in place on the **Notes** tab.

## Change and advance a character

**Edit** beside the sheet's tabs opens the page that changes what you are looking at, and **Done**
returns to the sheet. For a character in creation, that page is the builder. In career mode it has:

- **Advance**: raise attributes and skills with karma.
- **Karma and nuyen**: add what was gained or spent, change an entry's date or reason, and undo
  logged purchases. Tapping the karma or nuyen balance on the sheet opens this too.
- **Magic** or **Resonance**: learn spells or complex forms, and initiate or submerge.
- **Gear** and **Contacts**: buy and manage items, and keep your contacts.
- **More**: the profile, effects and calendar.

## Share and manage

**More** beside the character's name opens **Share and manage**:

- **Create share link** makes a link that shows the sheet to anyone who has it, without an account.
  They cannot change anything. Your notes, game notes, your own name and the notes on your contacts
  are left out; the character's concept, description and background are shown. **Revoke** turns a
  link off.
- **Tags** sort your characters, for example by campaign. The **Characters** page filters by them.
- **Export .chum5** saves a file that desktop Chummer can open.
- **Duplicate character**, **Portraits** and **Delete character** are here too.

## Look up rules and write descriptions

**Rules** searches everything in the ruleset, such as qualities, gear and spells. The data says what
an item changes but has no rulebook text, so anyone with an account can write a description, here or
from an item on a sheet. Everyone on the server sees it, and so does anyone with a share link to a
character that has the item.

## Your account

The person icon at the top opens your account, where you can change the theme and your password.
Changing the password logs out your other devices. If you forget it, ask an admin to reset it.

### Two-factor login

Two-factor login is optional. With it on, logging in takes your password and a 6-digit code from an
authenticator app on your phone, such as Google Authenticator, Aegis or 1Password.

1. On your account page, choose **Set up** beside **Two-factor login** and enter your password.
2. Scan the QR code with the app. If Chummer Web is open on the same phone, open the app from the
   link or type in the key instead.
3. Enter the code the app shows and choose **Turn on two-factor login**. Your other devices are
   logged out.
4. Save the ten backup codes somewhere other than your phone. Each one logs you in once without the
   app, through **Use a backup code**. They are not shown again.

**Manage** on the account page makes new backup codes or turns two-factor login off. To move to a new
phone, turn it off and set it up again. If you lose both the phone and the backup codes, ask an admin
to turn it off for you.
