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
4. The **Finish** tab lists anything the build check found. That includes the limits at creation: spells,
   rituals and preparations up to twice Magic each, complex forms up to Logic, no more bonded
   foci than Magic with a total Force up to twice Magic, and gear with a device rating of 6 at most. The
   house rule **Complex forms may pass Logic** turns the one for complex forms off.

To bring in a character you already have, see [importing characters](importing.md).

## Move to career mode

When creation is done, choose **Move to career mode** on the **Finish** tab. The same button on the
sheet takes you there.

- Fix what the build check found, or tick the box to ignore it, for example for house rules.
- Enter the starting nuyen roll for your lifestyle. Roll real dice, or tap **Roll**.
- The logs start with your leftover karma (up to 7, unless the ruleset's settings change it) and
  leftover nuyen (up to 5,000¥) plus the roll.

To go back to creation, restore a version from before the move: see
[history](#see-the-history-and-go-back).

## Play from the sheet

- **Damage and Edge** are on the **Overview** tab. On the other tabs they are in the line under the
  tabs, or beside the sheet on wide screens. Wounds lower your dice pools automatically.
- **Edge** is spent from the highest number down, so the last number still lit is what you have left.
  Tap a number to spend it and any above it, or the first greyed-out one to get it back. In career
  mode, **Burn a point** under the numbers lowers your Edge for good, after asking. **Undo** takes it
  back if that was a mistake. Raising Edge again costs karma.
- **Dice:** tap a dice pool to roll it, or **Roll dice** (the dice at the top on a phone) for any number of dice. The roller handles
  limits and thresholds, and can spend Edge to push the limit before or after the roll, reroll misses, soften a glitch (**Close
  Call**) or roll five initiative dice (**Blitz**). **Add bonus or deduction** changes the dice and
  keeps a note of what for. Tick **Keep these for the next rolls** for one that stays, such as cover.
- **Qualities that count at times:** with an **Allergy**, **Prejudiced**, **Simsense Vertigo** or
  **Unsteady Hands**, the roller has a button with the dice it costs, on the tests it can matter for.
  Tap it when it applies. With **Combat Paralysis**, tick **First roll of the fight** when you roll
  initiative, and the score is halved.
- **How a number is worked out:** point at a calculated number, such as Armor, a limit, a vehicle's
  Handling, the Essence of an implant or the cost of a lifestyle, to see what adds up to it. On a
  phone, tap a number with a dashed line under it. A tap on a dice pool opens the roller, which shows
  the same. For a weapon's damage, AP, accuracy and recoil compensation on a phone, tap the weapon
  first. A number of an item without a line under it is simply what the item's book lists.
- **Defending and other actions:** the **Actions** tab has the dice for when someone attacks you, and for
  what you can do in a turn. See [defend, resist and act](#defend-resist-and-act).
- **When you go down,** a line under the damage boxes says whether you are unconscious, dying or dead, and
  how fast it gets worse.
- **Attacks:** on the **Gear** tab, tap a weapon's dice pool. See [attack with a weapon](#attack-with-a-weapon).
- **Weapons and armor:** on the **Gear** tab, choose **Equip** or **Unequip** beside a piece of armor. For
  a weapon, tap it first. What is not equipped says so.
- **Things that are used up**, such as slap patches, grenades, reagents and drugs, have a **Use** button
  on the **Gear** tab once the character is in play. It asks first, and how many if you have several. With
  the last one, the item leaves your gear. Drugs bought as doses have **Take a dose** instead, and
  **Wore off** to end their effects. Loose rounds have no button, because weapons load and fire them.
- **Vehicles and drones:** on the **Gear** tab, **−** and **+** change the damage and Matrix damage of
  each one.
- **Matrix:** the **Matrix** tab lists Matrix actions with their dice pools and counts the Overwatch
  Score. See [act in the Matrix](#act-in-the-matrix).
- **Items:** tap an item's name to see what it does. **Group by** sorts long lists by type,
  legality, location or whether the item is equipped.
- **Page references** open your own PDF of the book once you
  [link your rulebooks](#open-your-rulebook-pdfs).
- **Spirits and sprites:** the **Magic** or **Resonance** tab lists the ones you have bound or
  registered, and the ones you can call. See [spirits and sprites](#spirits-and-sprites).
- **Free adept powers** from a mentor spirit or a bonded qi focus are listed on the **Magic** tab with
  the rest and cost no power points. If one needs a skill or another choice, pick it on the **Magic** tab
  of the page that **Edit** opens.
- **Notes** about the character are on the **Notes** tab. Tap one to read or change it without leaving
  the sheet. See [Take notes](#take-notes).

### Roll real dice

In the dice roller, choose **Real dice**. It says how many dice to roll. Type in your hits and, for
glitches, your ones, then choose **Show result**: the app applies the limit, threshold, damage and
Edge. For initiative, type what your dice add up to. If you always roll your own, set **Dice** in your
[account settings](#your-account). The Overwatch Score then asks for your 2d6 too.

### Stay below the lifestyle you need

A character with the quality **Creature of Comfort** loses dice while they stay somewhere worse than
the lifestyle they are used to: 1 die for each lifestyle below it, on Social and healing tests.

1. Under **Condition** on the sheet, tick **Staying below** the lifestyle.
2. Under **Staying at**, pick the lifestyle of the place. The app starts with your own best lifestyle,
   if that is below the one you need.
3. Clear the box when you are back in comfort.

The dice come off your Social skills on the sheet, in the career editor and on the GM screen, and off
the [healing tests](#healing-and-insomnia) on the campaign's calendar. Point at a number, or tap it, to
see why it is lower. The loss does not grow with each day. First Aid and Medicine lose nothing, because
the app takes healing tests to be those the character makes to recover. An exported `.chum5` leaves this
out.

### Spirits and sprites

Your tradition decides which spirit goes with each spell category: a spirit of fire is a combat
spirit for one magician and a manipulation spirit for another. The category is under each spirit's
name in **Spirits you can summon**.

- Tap a spirit to see its attributes, initiative, limits, powers and weaknesses. Its dice pools can
  be tapped to roll them.
- **Immunity to normal weapons** is the hardened armor a materialized spirit has against physical
  weapons that are not magical.
- Set the **Force** at the top of the list to compare spirits before you summon one. Technomancers
  have the same list for sprites, with **Level**.
- To add a spirit, choose **Edit**, pick its type and choose **Bind** (**Register** for a sprite). Set
  its Force and services there too. In play, a technomancer can have as many registered sprites as
  their Logic.
- A spirit gets one optional power for every 3 full points of Force. Pick them under the spirit on
  the same page.
- With the **Custom** tradition, choose the spirit for each spell category on that page first.

The dice are for an unhurt spirit. Take off its wounds with **Add bonus or deduction**. Optional
powers are not part of Chummer's files, so an exported `.chum5` leaves them out.

### Defend, resist and act

**Defense**, on the **Actions** tab, has the dice against ranged and melee attacks and suppressive fire,
and for surprise.

1. Tap the dice of the kind of attack.
2. Tap what applies, such as **Good cover**, **Prone** or how the attacker fires. **Dodge**, **Full
   Defense** and the other interrupt actions say what they take off your initiative. Take that off
   yourself, or let the GM do it.
3. Roll. If the attacker has more hits, tap **Damage** and type the damage with their net hits, the AP and
   the kind. The result says how many boxes are left, whether armor turns them into Stun, and whether they
   knock you down. Fill in the boxes yourself. For a fall, open **Spells, toxins and special
   damage** under **Resistance**, then **Falling damage**, and type the metres.

**Resistance** has the dice against each kind of spell, toxins, fire, fear
and the like, with what your gear and qualities add.

**Actions** lists what the books let you do, with your dice, the limit and what it costs. Search it, or
pick a group. **Out of reach** says what is missing for the rest. An action marked
**By weapon** uses the dice of a weapon: open it to pick one. For summoning and compiling, set the Force or Level, and the hits of the spirit or sprite to
resist the drain.

The tests for driving, under **Vehicles**, take the Handling of your vehicle as the limit. With more than one
vehicle, or a Speed that counts instead, choose it under **Limit**. Tap **In AR** (limit +1), **In VR or
jumped in** (limit +2), or **Jumped in with hot-sim** (limit +2 and 1 die). Sensors and the guns of a vehicle
only get the die for hot-sim.

To lift or carry more than usual, tap the dice of **Lift and carry** on the **Overview** tab. The roller
says how many kilograms you can manage without a test, and the result says how many with your hits.

**Scatter** rolls where a grenade, rocket, missile or area spell lands when the attack has fewer than 3
hits. The direction is the number on the Scatter Diagram of the core rulebook.

### Cast a spell

On the **Magic** tab, tap a spell to set its Force and see its drain, its area or range, and how the
target resists. Tap its dice to roll it.

- **Reagents** set the limit in place of the Force. Take the drams off your gear with **Use** there.
- For a combat spell, type the **Target's hits** to see the damage. A spell with an area is aimed at a
  spot instead, like a grenade: 3 hits put it there.
- While you sustain a spell that changes your own numbers, such as Armor or Increase
  Agility, set its **Net hits on you** under **Sustaining**. The sheet counts them until you
  choose **Stop**. Increase Reflexes adds to your Initiative and its dice, up to 5 dice in all.
- The drain dice include your initiate grade when you know **Centering**, and the Force of a centering
  focus with it.
- With active foci whose total Force is above your Magic, a line warns of focus addiction.

### Use foci

A focus counts while it is bonded and equipped. Only one focus adds its Force to a test, so the app uses
the best one that fits.

- Power, alchemical, disenchanting and spellcasting foci are already in your dice.
- Summoning, binding, counterspelling and ritual spellcasting foci fit only some spirits or spells. Tap
  the dice of the action, or of the ritual, and then the focus if it fits. If another focus is
  already in the dice, the button adds only the difference.
- A banishing focus raises the limit instead of the dice.
- **Spell defense**, when you resist a spell, adds your Counterspelling dice, your initiate grade if you
  know **Shielding**, and a counterspelling focus for that kind of spell.
- A weapon focus is part of the weapon you pick when you buy it, and adds its dice to that weapon only,
  also for a parry. With two weapons of the same name, the second is listed as **(2)**. If the focus is
  switched off in play, open the character for editing, clear **Equipped** on the focus, and tick it again
  once you have reactivated it.
- You can bond no more foci than your Magic, with a total Force of at most five times your Magic. A
  stacked focus counts as one focus.

### Attack with a weapon

The dice roller starts with the weapon's dice, its Accuracy as the limit, and its damage and AP. What
wounds and sustained spells take off is already included.

1. For a gun, pick the **Firing mode**. The app takes off the dice for recoil and says what the mode takes
   off the target's defense. It counts the rounds you fired, with any weapon, in **Rounds fired before**. Set
   that to 0 after a Simple or Complex Action other than shooting.
2. Pick the range, light and weather. They do not add up: only the worst counts, or one step worse if
   two are equally bad.
   **Blind fire** is for a target you can't see. It counts as total darkness, not on top of it.
3. For a shotgun loaded with shot, pick the spread under **Shotgun ammunition**. It changes the damage and
   the Accuracy with the range you picked. If a scope makes you pick a shorter range, put the difference in
   damage under **Add bonus or deduction**.
4. Tap what else applies, such as **Called shot** or **Running**. Tap it again to take it off.
   Tap **Take Aim** once for each action you aimed: it adds a die, or a point of Accuracy with **Take Aim
   for Accuracy**. With a smartgun it adds both. Half your Willpower, rounded up, is the most that counts.
   **Add bonus or deduction** is for everything else. Every number can be changed, and each one can also
   change the damage or AP.
5. Check the list of what adds up to the dice, then choose **Roll**. The button says how many dice it
   rolls.
6. Type the **Target's hits** to see whether it hits, and for how much damage.

The app does not roll for the target or mark the damage. If the target resists, roll that from its own
sheet, on its **Actions** tab.

Everyone has an **Unarmed Attack**, and claws, bites and the like that come with a metatype, quality or
power are listed as weapons too. They can't be sold or changed, because they are not items.

Open **Weapons, mods and autosofts** under a vehicle or drone to fire its weapons. Each is listed once
for every way to fire it: **by hand** (Gunnery + Agility), **remotely** (Gunnery + Logic) and **by its
Pilot** (Pilot + the targeting autosoft for that weapon, from the vehicle or from your active rigger
command console).

### Act in the Matrix

The **Matrix** tab is there for characters with a commlink, a cyberdeck or a living persona. It lists the
Matrix actions from the ruleset's books, each with its dice and limit.

1. Check the device you act through. If you have several, pick one: it becomes the active device,
   which also counts for Matrix initiative.
2. Under **Situation**, turn on what applies, such as **Hot sim** or **Target on another grid**, and set
   the noise that is left after noise reduction. This changes the dice of every action until you turn it
   off or leave the page.
3. Tap an action's dice to roll it. Tap its name to see the test, what it does, and the dice for more
   marks at once or with a specialization.

**Out of reach** lists the actions you can't take now and why, such as a device without Attack.
**Matrix defense** has the dice for when someone acts against you, and to resist Matrix and biofeedback
damage.

A program runs while it is equipped in the device. Those that change your own numbers are counted:
Encryption, Toolbox, Stealth and Decryption raise an attribute, Edit, Exploit and Track raise the limit
of their action, Armor, Shell, Biofeedback Filter, Defuse and Sneak add defense dice, Virtual Machine
makes room for two more, and Signal Scrub takes 2 off the noise.

The **Overwatch Score** is the GM's secret. In a campaign only the GM sees and counts it, on this tab or on
the [GM screen](#the-gm-screen). A player sees and counts it too while their character runs the
**Baby Monitor** program: it has to be equipped, and so does the device it is in. Without a campaign
you keep the score yourself. Share links never show it.

After an action marked **OS**, add the target's hits. Tap **15 minutes: +2d6** as time passes, and
**Reset** when the character reboots. At 40 the app warns of convergence.

## Change and advance a character

**Edit** beside the sheet's tabs opens the page that changes what you are looking at, and **Done**
returns to the sheet. For a character in creation, that page is the builder. Its
**Gear** tab has the same search and section buttons as in play. Tap an item to change or remove it.

In career mode the page has:

- **Advance**: raise attributes and skills with karma.
- **Karma and nuyen**: add what was gained or spent, change an entry's date or reason, and undo
  logged purchases. Tapping the karma or nuyen balance on the sheet opens this too.
- **Magic** or **Resonance**: learn spells or complex forms, and initiate or submerge.
- **Gear** and **Contacts**: buy and manage items, and keep your contacts.
- **More**: the profile, effects and calendar.

What you pick from a list is not bought or learned yet. The next step shows what it costs and what
you have left after it. A greyed-out button says why when you point at it, or tap it on a phone.

### Plan purchases with a wishlist

**Gear** has a **Wishlist** button beside **All**, in play and in the builder. Put things on the list
with the buttons there, or with **Add to the wishlist** in the last step of any purchase. You do not
need the nuyen for that.

- Each thing shows its price and availability, with its grade and what is ticked for it.
- **Buy** beside a thing buys only that one. A mod for something else on the list has to wait for that
  thing, or be ticked with it.
- Tick several things to try them out together. **Ticked together** shows the total, the nuyen you would have left,
  the Essence, and what changes on your sheet, such as Reaction or Magic.
- Open a thing to change its rating, quantity or grade, or to add what goes on it: mods for a drone,
  accessories for a weapon, parts for a cyberlimb. The drone's own numbers include its ticked mods.
- What is not ticked stays on the list for later, with its price.
- **Buy the ticked things** pays for those and leaves the rest on the list. In play each thing gets its
  own entry in the nuyen log. In the builder the buttons say **Add**.

The list warns when something would hold more than it has room for, or when no Essence would be left.
It does not make the availability test for you. A list holds up to 50 things.

## Take notes

**Notes**, in the main menu, has all your notes. Only you can see them, not your GM or the admins,
until you [share](#share-notes) one.
(Whoever runs the server could still find them in its database.)

- **New note** starts one, and **+** beside a folder starts one in it. Each character gets a folder
  with **Notes** and **Game Notes** when you make or import it. You can rename, move or delete them
  like any other. Notes stay when the character is deleted.
- What you type saves by itself about a second after you stop, and **Saved** shows when it has.
  **Save** saves at once and keeps that text as an entry of its own in the note's history.
- **Write** changes the note, and **Read** shows it as it will look. The buttons above the text add
  headings, bold, lists, links and the like, or type Markdown yourself:

  | Type                          | For             |
  | ----------------------------- | --------------- |
  | `# Heading`, `## Smaller one` | Headings        |
  | `**bold**`, `*italic*`        | Bold and italic |
  | `- item`, `1. item`           | Lists           |
  | `[text](https://example.com)` | A link          |
  | `> text`                      | A quote         |

- The three dots beside a note or folder move it up or down, put it in another folder, and rename or
  delete. With a mouse you can also drag notes and folders into place. A folder dropped on the lower
  half of another one goes into it, and on the upper half before it.
- Folders can hold folders, up to ten deep. Choose **New folder in here** behind a folder's three dots.
  A character's sheet shows the notes in its folder, but not those in folders inside it.
- The clock above the text opens the **note history**. Pick an earlier version to read it, and choose
  **Restore this version** to go back to it.
- Deleted notes go to the **Trash** for 30 days. **Restore** brings one back, and **Delete** removes it
  for good. Deleting a folder also deletes the folders inside it, and puts all
  their notes in the trash.

[Exporting a character](importing.md#exporting-back-to-chummer) puts its **Notes** and **Game Notes** in
the file. Your other notes are not part of it.

### Share notes

You can share notes with the people in your campaigns, as a GM or as a player:

- The share button above a note's text shares that note. To share a folder, open its three dots and
  choose **Share**. That covers all notes and folders in it, also those you add later.
- Pick **Can read** or **Can edit** for everyone in the campaign, or for one person. Someone who gets
  both can do the more generous of the two. Sharing with a campaign includes people who join later.
- What others share is under **Shared with me** in **Notes**.
- Those who can edit can change the title and the text. In a shared folder they can also add notes with
  **+**. Such a note belongs to the owner of the folder, like the others in it.
- Only you can move, delete or share the note, and see its history, which says who wrote each version.
- Choose **Not shared** to stop. Sharing also ends when either of you leaves the campaign.
- People you can share with see your username, and you see theirs.

Several people can write in a note at the same time. You see what the others type, with their names
where they are, and **Also here** lists who has it open. What two people type is merged, also when one
of them lost the connection for a while. Undo only takes back what you typed yourself.

## See the history and go back

The **History** tab of the sheet lists every change with its date and time, and who made it when that
was not you. Damage and Edge taps made within a few minutes of each other are one entry. Open an entry
to see what it changed.

**Restore this version** puts the character back to how it was right after that change. It first shows
what will change, including damage, karma and nuyen. Restoring adds an entry of its own and
removes nothing, so you can return to any later version the same way. Tags, portraits and share links
stay as they are, and so do your notes, which have a [history of their own](#take-notes).

If the character is in a campaign, you can catch up on what you lost by going back. The sheet asks you
to confirm it again, as when time passes: day job pay, lifestyle costs, finished training, and karma
or nuyen that the GM gave to everyone. See [Catch up](#catch-up).

The history starts when a character is created, imported or copied. For characters that were already
on the server when this feature arrived, it starts with their next change. The latest 1,000 versions
of each character are kept, or fewer if your storage fills up. Deleting a character deletes its
history.

## Share and manage

**More** beside the character's name (three dots on a phone) opens **Share and manage**:

- **Create share link** makes a link that shows the sheet to anyone who has it, without an account.
  They cannot change anything. Your notes, your own name, the notes on items, contacts
  and custom improvements, and what your GM wrote about contacts are left out; the character's concept, description and background are shown.
  **Revoke** turns a link off.
- **Tags** sort your characters, for example by campaign. The **Characters** page filters by them.
- **Change ruleset** moves the character to another ruleset; see [below](#change-the-ruleset).
- **Export .chum5** saves a file that desktop Chummer can open.
- **Duplicate character**, **Portraits** and **Delete character** are here too.

## Change the ruleset

A character can move to another ruleset without importing it again, for example when it joins a
campaign with different books or house rules. Your edits, logs, notes and portraits stay.

1. Open **More** on the sheet and choose **Change ruleset**.
2. Pick the new ruleset and choose **See what changes**. The page lists totals and dice pools that
   change, items the new ruleset does not have, items from books it does not allow, and, for a
   character in creation, anything new in the build check. Nothing is saved yet.
3. Choose **Change to** followed by the ruleset's name.

Nothing is removed from the character. An item the new ruleset does not have keeps the rules it had,
and items keep the price they were bought for. If the new ruleset came from a Chummer settings file,
the character uses that file's rules; one still in creation does so only when its build method is the
file's. To go back, change the ruleset again, or restore the version from before the change in the
[history](#see-the-history-and-go-back). Restoring also takes back any edits you made since.

## Play in a campaign

**Campaigns** lists the campaigns you play in, the ones you run, and public ones you can ask to join.

### Join one

1. Open the invite link your GM sent you, or pick a public campaign and choose **Ask to join**.
2. Pick one of your characters and choose **Continue**. The page says what the GM will be able to do.
   If the campaign is locked to another ruleset, it also lists what switching to it changes. Nothing
   has happened yet, so you can still choose **Cancel**.
3. Choose **Join**, or **Ask to join** in a public campaign, where the GM has to let you in. A
   character that needs another ruleset switches to it as it gets in.

While a character is in a campaign:

- The GM can see and change everything on it, except your [notes](#take-notes). The **History** tab shows
  who made each change, and you can restore an earlier version.
- An open sheet updates by itself a few seconds after the GM changes something.
- **Calendar** on the campaign's page shows the in-game date, what everyone is training and when it will be
  done, your own pay, lifestyle costs, [addictions](#addictions) and
  [healing](#healing-and-insomnia), and the events that are shared with you. Choose one for its details. **Add event** makes your own. Only you see it, not even the GM, unless you pick **Everyone in the campaign** or **Specific
  people**.
- When your GM has planned your next game, its real date and time show on the campaign's page and under
  **Session nights** on its calendar, in your own time zone.
- When a month has passed, your sheet asks you to confirm your day job's pay and what your lifestyles
  cost. **Confirm** adds both to your nuyen log. **Later** leaves it waiting, with a notice on the
  sheet. If you do not answer, your GM can do it for you.
- **Contacts** on the campaign's page lists the people the GM keeps for everyone. See
  [Contacts of the campaign](#contacts-of-the-campaign).
- Raising attributes other than Edge, and skills, takes training, unless the GM turned that off. See [Train](#train).
- The other players see its name, metatype and portrait, and nothing else. When they
  [share notes](#share-notes), they also see your username.
- Only you and admins can delete, duplicate, export, tag or share it.
- If the campaign has a locked ruleset, the character cannot change to a different one.

A character can be in one campaign at a time. **Leave** on the campaign's page takes it out, which ends
the GM's access at once and drops training that is not finished. A character that switched ruleset
keeps the new one.

### Train

While training takes time in the campaign, raising an attribute other than Edge, a skill or a skill group, or learning a
specialization, spell, complex form, martial art, metamagic or initiation grade in the career editor
asks what to do:

- **Start training** sets the karma aside. The character changes once the training is done. You can
  start without having all the karma yet.
- **Buy now without training** does it at once, as outside a campaign.

**Training** at the top of the **Advance** tab shows how far each one is.

- Training goes on whenever the GM moves the date. By default it is one thing at a time, in the order
  of the list. **Do first** moves one to the top. The GM can allow several at once.
- **Pause** stops one, and **Cancel** frees its karma. Karma that is set aside cannot be spent on
  anything else.
- When training is done, your sheet asks you to confirm it, along with pay and lifestyles. If you are
  short on karma, it says by how much. It waits until you have enough, unless you tick **Take it
  anyway**. Your karma then goes below zero, and you cannot spend any until you have earned it back.

| Training for           | Time                                                                   |
| ---------------------- | ---------------------------------------------------------------------- |
| Edge                   | None. It is raised at once                                             |
| Other attribute        | New rating × 1 week                                                    |
| Skill                  | New rating × 1 day up to 4, × 1 week from 5 to 8, and × 2 weeks from 9 |
| Skill group            | New rating × 2 weeks                                                   |
| Specialization         | 30 days                                                                |
| Spell, complex form    | 12 days divided by the hits on the learning test, rounded up           |
| Initiation             | 30 days for each roll of the extended test                             |
| Submersion, all others | Set by the GM                                                          |

- **Tests:** start the training, make the test, and enter the hits or the number of rolls in the
  **Training** list. The days count from then on. After that only the GM can change the time.
- **Instructor:** for a skill, tick **An instructor teaches it** before you start. It takes a quarter
  off the time.
- **Dependents** add half to all of these times.
- **Limits:** one downtime can raise an attribute by 2, a skill by 3 and a skill group by 1. It
  counts when you start the training, and canceling gives it back. The next downtime begins after
  [days without training](#training), or when the GM says so.

### Catch up

Going back to an earlier version takes back what the campaign has booked on your character since. The
campaign's date does not go back, so your sheet offers those things again:

- **Confirm** books all of it, in this order: karma and nuyen from the GM, pay, lifestyles, training.
  Your GM can do it for you on the **Downtime** page.
- Training that was finished is done and waits in the **Training** list. If you went back because you
  regret it, choose **Cancel** there, and its karma is free. Training that was still going on is not
  affected.
- Pay and lifestyles use the rates of today. Time that the GM left you out of stays that way.
- What you added to the log by hand, bought or changed since then does not come back by itself.
- If you then go forward again to the version you came from, everything is as it was and nothing is
  booked twice.

If you do not want it at all, ask your GM to choose **Clear**.

### Run one

Anyone with an account can start a campaign with **New campaign**, and is then its GM.

- **Private** campaigns are only for people with the invite link. **Public** ones are listed for
  everyone on the server, and you choose **Let in** or **Decline** for each request.
- Whoever has the invite link and an account joins without asking, in public campaigns too. **New
  link** replaces it, and the old one stops working.
- **Ruleset** in the settings can lock the campaign to one of the server's rulesets. If you change it
  later, characters already in the campaign stay as they are until their player, or you, opens **See
  what changes** and confirms.
- Tap a character to open its sheet and edit it like your own. **Remove** takes it out of the
  campaign.
- **Delete campaign** is in the settings. The characters stay with their players, and your NPCs move to
  your characters.

#### The GM screen

**GM screen**, in the row of links on each of the campaign's pages, lists every character with their damage, Edge, initiative, armor
and most used dice pools. It is laid out for a computer. On a phone the table scrolls sideways.

- **−** and **+** change damage and Edge a point at a time. If a player marks damage at the same
  moment, both count.
- The dice pools are the full number of dice to roll, not limits. What wounds and sustained spells
  take off is already included.
- Point at initiative, armor or a pool to see what adds up to it.
- Tap a weapon under a name to [attack with it](#attack-with-a-weapon). **Weapons** opens the list for
  those with a full sheet. Edge spent on the roll is taken off that character. Players do not see your
  rolls.
- **Give karma and nuyen** rewards everyone at once, for example after a run. Say what it is for and
  type the amounts for everyone. You can then change them for a single character, or untick one. It
  goes straight into each character's log, dated today in the campaign. Characters still in creation
  are left out.
- Tap a name to open the full sheet and change anything else.
- The screen updates by itself as players change their sheets, and says when someone is waiting to
  join. It also marks who is short on nuyen for a lifestyle, or on karma for training that is done.

#### NPCs

The GM screen also lists your NPCs, such as opponents and contacts, with their own damage and dice
pools. Players cannot see them or that there are any.

**Add NPCs** offers two kinds:

- **Typed-in stats** are enough for a fight. Only a name, initiative and physical boxes are needed. Add
  total armor, dice pools and weapons as you like, or type attributes to fill in what follows from them.
- A **full sheet** is a copy of one of your characters, an imported `.chum5` file or a new character
  that you build in the editor.

Then, for both kinds:

- You can add several at once, for example four gangers. Each has its own damage. **Copy** adds one more.
- **Stats** changes the typed-in stats. For an NPC with a full sheet, what you type there counts instead
  of the sheet, and an empty field goes by the sheet again.
- Type an **Astral** or **Matrix initiative** for an NPC that projects or goes into VR. You can then pick
  it in a fight. It rolls 3 dice, or 4 in hot sim.
- Type stats without wounds. The screen takes them off initiative, dice pools and weapon dice by itself.
- To use an NPC in another campaign of yours, choose **Copy a character or NPC of yours** there and
  pick it.
- **Show** lets the players see an NPC's name and portrait on the campaign's page, and nothing else.
  **Hide** takes it away again.
- **Remove** asks whether to delete the NPC or keep it among your characters. One with typed-in stats
  can be copied into a campaign again, but not played.
- NPCs get no pay, lifestyle costs, training or awards. They can use another ruleset than the one the
  campaign is locked to.
- The **Characters** page does not list NPCs. It links to the GM screens that have some.

A campaign can have 50 NPCs. They count toward your storage like your other characters.

#### Running a fight

**Start a combat** on the GM screen keeps the turn order. Players follow it on their own
screens, without the NPCs you have not shown them. The fight is kept on the server, so it survives a
reload and shows the same on every device.

1. Tick the characters and NPCs in the fight. For someone who needs no damage tracked, type a name, an
   initiative and the dice instead. **Add fighters** adds more at any time.
2. Type what each player rolled and choose **Set**, or **Roll** to let the app roll. **Roll for the
   rest** rolls for everyone without a score. Initiative and dice come from the
   sheet or the NPC's stats.
3. **Start turn** begins with the highest score, and **Next** moves on. Its label says who is next.
4. When everyone has acted, all scores drop by 10 and those still above 0 act again. When nobody is,
   a new combat turn starts and everyone rolls again.

- **Back** takes back the last step, up to 20 of them.
- **-5** and **-10** take an interrupt action off a score, such as Block or Full Defense. To change it
  to anything else, type the score and choose **Set**.
- **Surprised**, in the first turn, takes 10 off the score of someone who failed the surprise test. They
  can't defend in that Action Phase.
- The first score of someone with **Combat Paralysis** is halved when the app rolls it. If the player
  rolls instead, type the score already halved.
- When wounds or anything else change the initiative on a sheet, the score changes with it. Whoever
  has a full condition monitor is marked as down and passed over.
- The menu under someone's initiative switches between **Physical**, **Astral** and **Matrix** with AR,
  cold sim or hot sim, before the roll or during the fight. It has what the character can use: astral
  for those who can project, and Matrix for those with a commlink, deck or living persona, and for A.I.s
  with a home node. Astral perception goes at the physical initiative.
- Switching during a fight changes the score, and the app rolls the dice they gain or lose. If the
  player rolls instead, type the new score and choose **Set**.
- **Seize** puts someone first until the turn ends. Take the point of Edge off in the table below.
- **Act now** lets someone act out of turn, for example after a delayed action. Whoever was acting is
  done.
- Ties go to the higher Edge, then Reaction, then Intuition, then to chance.
- For someone who joins later in a turn, enter the full roll. The passes that are over are taken off.
- **Leave fight** takes someone out of the turn order. Their character or NPC stays in the campaign.
- **End combat** clears the turn order. Damage stays on the sheets.

**What players see.** During a fight, the campaign's page shows its players the turn order, whose go it
is and who is next. The sheet of a character in the campaign has a line with the same. Both update by
themselves.

- The players' characters are shown with their score. For an NPC there is only the name, portrait and
  place in the order.
- NPCs start out hidden, and so do fighters you typed in by name. **Show** and **Hide** in the tracker
  change that. For an NPC they do the same as in the list of NPCs, so it also shows on the campaign's
  page.
- While someone hidden acts, players keep seeing the last fighter they know of as acting, and a pass
  in which only hidden fighters act does not show. If everyone in the fight is hidden, players see no
  fight at all.

**Admins** who are not the GM see the turn order as players do, also on the GM screen, which leaves out
all NPCs for them. See [Campaign spoilers](self-hosting.md#campaign-spoilers) to change that.

#### Contacts of the campaign

**Contacts** in the row of links lists the fixers, street docs and others that your players know. You
describe each once, and every player sees it.

- **Add contact** asks for a name, role, location and connection, and for what players see. **Your
  notes** are for you alone.
- Choose a contact and **Add to the sheet** to give it to a character, with a loyalty from 1 to 6.
  Players can do this for their own characters. In the editor, **From the campaign** under **Contacts**
  opens the same list.
- **Change contact** also changes it on every sheet that has it, and adds an entry to the **History**
  of those characters. Loyalty, notes, and whether it is an enemy, family or blackmailed are each
  character's own.
- If a sheet already has a contact of the same name, that one becomes the campaign's contact. It keeps
  its loyalty and notes.
- Untick **Show to every player** for someone only part of the group knows. Then only players who have
  the contact on a sheet see it.
- When you delete a contact, or a character leaves the campaign, the character keeps it as an ordinary
  contact.

A contact with dice pools and damage of its own is an [NPC](#npcs). The two are separate, so a contact
of the campaign does not show on the GM screen. A campaign can have 200 contacts.

#### The calendar

**Calendar** in the row of links keeps the in-game date, events and training. It is laid
out for a computer. On a phone the month is a list.

- A campaign starts on May 1, 2077. Pick another **Start date** when you start it or in the settings.
- **Next day**, **Next week** and **Next month** move the date on. A week or a month asks you first. If
  the time brings pay, lifestyle costs or the end of a training, you see that before anything changes.
- **Back a day** takes the date back, as far as the start date. What has happened stays: days that were
  trained, pay that waits, and what is already on the characters. That day does not count a second time
  when you move on again.
- **Pick a date** goes to any day from the start date on, in one of two ways:
  - **Only set the date** changes the date without any time passing. A training that had 5 days left
    still has 5 days left, and so do healing, cravings, Addiction tests, lifestyles and days without
    training. Events stay on their dates. Day jobs still pay at the end of a calendar month.
  - **Let the time pass** counts the days up to a later date, as the buttons do. For an earlier date it
    is **Go back to that day**, which works like **Back a day**.
- **Add event** puts an event on any day, past or future. On a computer, **+** in a day does the
  same for that day. A day can have several events. Give one a **Time**, or a **Last day** if it takes
  several days.
- Choose an event to see its details. **Change event** and **Delete event** are there.
- **Who sees it** is **Only me** until you pick **Everyone in the campaign** or **Specific people**.
  Events that only you see have a lock. A shared event shows at once, also when its day is still to
  come.
- Players make events too. You see those that they share with everyone or with **GM**, but not their
  private ones. You can delete a player's event that you see, but not change it.
- What each character trains is under **Training**, and on the day it will be done. Everyone in the
  campaign sees this. The day moves when the training is paused, reordered or given another time.
- Day-job pay and lifestyle costs show on the days they fall due, and under **Pay and lifestyles**.
  You see everyone's, and players only those of their own characters. What is paid by the day, such as
  a hospital stay, shows on the first day only.
- Cravings and Addiction tests show the same way, under **Addictions**. See [Addictions](#addictions).
- Wounded characters and those with Insomnia show under **Healing and sleep**. See
  [Healing and Insomnia](#healing-and-insomnia).
- Notes without a date are listed under **About the campaign**, for example people, places and house
  rules. Give one a date to turn it into an event. Only you and admins can write these.

**Session nights** at the top of the calendar are the real dates you meet to play. They are separate
from the in-game days below them.

- **Add session** plans one, up to two years ahead. Type the time in your own time zone. Everyone sees it
  in theirs. **Details** can say where you meet.
- If a session is already planned, a new one starts out a week after the last, with the same details.
- The pencil changes a session or deletes it. Only you and admins can plan them.
- Every player in the campaign sees all of them, and the next one on the campaign's page. A session
  drops off the list six hours after it starts.

The in-game date also shows in the career editor of each character, above the player's own calendar.

#### Addictions

The calendar keeps track of characters that are addicted or take drugs. The player and the GM see this,
and either can answer it. The other players see nothing of it.

- **Cravings** come from the quality **Addiction**: once a month when it is mild, every two weeks when
  moderate, every week when severe and every day when it is burnout. They count from the day you first
  move the date on. If that is wrong, choose the craving, then **Change the date**.
- When a craving is due, choose it and say how it went: **Got a fix**, **Passed the test** or **Failed,
  in withdrawal**. Withdrawal lasts until the next fix. A single dose counts as a fix at every level.
- **Withdrawal** takes dice off Mental tests, Physical tests or both, by what the drug does: 2 when
  mild, 4 when moderate or severe and 6 when it is burnout. What is no drug, such as gambling or BTLs,
  counts as Mental. Defense counts as Physical. Tests with Magic or Resonance, resisting
  damage or drain, and initiative lose nothing.
- **Social skills** lose 2 dice when severe and 3 at burnout, in withdrawal or not. This also holds
  outside a campaign.
- The sheet, the career editor and the GM screen take these off by themselves. Point at a number, or tap
  it, to see which addiction it is from. They are also listed under the damage boxes.
- The craving also shows from when the character has gone without for long enough to try to quit. For a
  BTL, name the kind, such as **Tripchip**, because each has its own rating.
- **Addiction tests** come from taking drugs. Choose **Take a dose** at a drug in the career editor, which
  also links to the calendar, and the test shows 11 weeks later, less the drug's Addiction Rating. Each week without another dose lowers the threshold
  by 1, and at 0 there is no test. If the character is already addicted to that drug, the dose is a fix
  too.
- After the test, choose **Test made**. If it failed, add or change the quality on the sheet yourself.
- Undoing a dose on the sheet does not take it off the calendar. **Stop tracking** does.
- Moving the date does not stop for cravings. They wait on the calendar, and only the latest one has to
  be answered. For a character that is left out of the time, all of this moves on by the same days.

#### Healing and Insomnia

The calendar shows when a wounded character should be back on their feet. The player and the GM see
this, and either can record how it goes. The other players see nothing of it.

- A character with damage on the sheet is listed under **Healing and sleep**, with the day it would be
  healed. **Condition** on the sheet links there. **Start resting** puts that day on the calendar as
  **Healed (estimate)**.
- The day is an **estimate**: it takes average rolls without glitches, and counts the bonus dice. It
  moves with every test you record.
- **Bonus dice** add to every healing test until the character is healed, for example for a
  doctor's care or a good clinic. Say what they are for, and choose **Save bonus**. Each hit on a medic's
  Medicine test gives 1 die. Type a negative number for what takes dice off, and 0 to remove the bonus.
  A [Creature of Comfort](#stay-below-the-lifestyle-you-need) loses its dice here without that.
- **Stun damage** heals first. Roll Body + Willpower for every hour of rest, with one die less each
  time. If the dice run out, the app starts over the next day, as the rules do not say.
- **Physical damage** heals once the Stun damage is gone. Roll twice the Body for every full day of
  rest. After several days, record one test for each.
- **Roll** opens the dice roller with the right dice. There you can add another bonus for this roll
  alone, or spend Edge. **Record** below the result takes it over. If you rolled at the table instead,
  type the hits or pick a glitch, and choose **Record test**.
- The boxes on the sheet change with it. A glitch makes that day's healing take two days, and a
  critical glitch also adds 1D3 boxes, which the app rolls with the test. With real dice, you
  type them in.
- Moving the date counts as rest. If the character got up instead, choose **Stop resting** first, or
  **Change the date** of the next test. For a character that is left out of the time, all of this
  moves on by the same days.
- First aid, magic and anything else that heals at once goes on the sheet as before, and the estimate
  follows.

**Insomnia** gets its own entry for a character with that quality. Roll Intuition + Willpower against 4
before a night's rest. **Roll** does it in the app, and **Record** below the result saves the night. If you
rolled at the table, choose **Slept well** or **Slept badly**. The calendar keeps the last 60 nights.

- A good night gives back 1 spent Edge on the sheet.
- After a bad night no Edge comes back for up to 24 hours. With **Insomnia (Basic)**, tests against Stun
  damage take two hours each. With **Insomnia (Full)**, no Stun damage heals until the next night, which also
  holds up Physical damage. The estimate takes the chance of bad nights into account.
- Insomnia does not slow the healing of Physical damage by itself.

#### Pay and lifestyle costs

When the date moves on, day jobs pay and lifestyles cost nuyen.

1. Move the date. If anyone has something new to pay or be paid, a page lists it for each character,
   and nothing has happened yet.
2. Clear **Include** for a character who should get no pay and owe nothing for this time.
3. Choose **Move to** the new date. Each player is then asked to confirm on their character's sheet.
   Nothing is booked before that.

**Downtime** in the row of links shows what still waits. **Apply** books it for a player who
does not answer. **Clear** drops it without paying or charging anything. Characters that went back to
an earlier version show here with what they can [catch up](#catch-up) on.

- Pay comes first, so it can help cover the lifestyles.
- A character who cannot afford a lifestyle is marked with how much is missing. What they can pay is
  booked, and the rest waits until you decide what happens. There is no automatic penalty.
- Each lifestyle has a date until which it is paid. It starts from the months already on the sheet,
  counted from the day you first move the date on. If that is wrong, use **Change the date**.
- Players can pay ahead under **Lifestyles** in the career editor. Time uses that up first.
- Hospital stays are charged by the day. Lifestyles that are owned cost nothing more.
- Moving the date back takes nothing back, and no day counts twice when you move on again. Setting the
  date without time passing charges and pays nothing. See [the calendar](#the-calendar).
- Characters still in creation are skipped.

A day job pays at the end of each month: 1,000¥ for 10 hours a week, 2,500¥ for 20 and 5,000¥ for 40.
Fame multiplies it: local by 2, national by 4, megacorporate by 6 and global by 10. You can change all
of these under **Day job pay** on the same page.

#### Training

**Training** in the campaign settings says whether training takes time, for one thing at a time or for
several at once. The **Downtime** page shows what each character trains.

- **Training time** is how many days a training takes in all. Change it and choose **Save**. Spells,
  complex forms and initiation wait for the result of their test, which you or the player can enter.
  Martial arts, metamagics and submersion have no usual time, so they do not start until you set one.
- **Days without training** stops everyone or one character on certain days, for example while they are
  on a job. A new downtime begins for them afterwards.
- **New downtime** begins one for everyone, so that they can raise things further. The
  [limits](#train) are for the players: you can start training for a character beyond them.
- You can also pause, reorder and cancel training. To start one for a player, open the character's
  career editor.
- When a character is short on karma at the end, you can take it anyway when you choose **Apply**. To
  clear the debt, log karma on the character.

## Look up rules and write descriptions

**Rules** searches everything in the ruleset, such as qualities, gear and spells. The data says what
an item changes but has no rulebook text, so anyone with an account can write a description, here or
from an item on a sheet. Everyone on the server sees it, and so does anyone with a share link to a
character that has the item.

## Open your rulebook PDFs

If you own the rulebooks as PDFs, a page reference such as **SR5 168** can open the book at that page.
Choose **Rulebook PDFs** on the **Rules** page or in your account settings, then **Choose a folder** or
**Choose files**. References to the books it finds turn into links on sheets and in **Rules**.

- **Your PDFs stay on your device.** They are never uploaded, and nobody else sees them. Set this up in
  each browser you use. Anyone who uses the same browser can open them.
- **Books are recognised** by a sentence on their first pages, as in Chummer, or else by the file name:
  the book's code or name, such as `SR5.pdf` or `Run Faster.pdf`. Files it does not recognise are
  listed, so you can pick the book yourself. A scan without text needs a good name or your pick.
- **Wrong page?** in the open book fixes a PDF that counts its pages differently. Type the page number
  printed on the page you see. It is needed once for each book.
- **Page numbers** are those of the English books. Translations can be a few pages off.

What the browser keeps depends on which one it is:

| Browser                                           | What it keeps                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Chrome and Edge on a computer, Chrome on Android  | Where your files are. After a restart it may ask for access again.                            |
| Safari and Firefox, and every browser on iPhone   | A copy of each linked book, which takes up space. Choose the files again after changing them. |
| Any browser, when the site's address is `http://` | A copy as well, unless the address is `localhost`.                                            |

Use a normal window: a private or incognito one forgets your books when you close it, and some versions
of Chrome crash there when they open one again.

If **Choose a folder** does nothing on your phone, use **Choose files**. Chrome does not allow some
folders, such as **Downloads** itself; pick a folder inside it, or the files. Safari can delete the
copies when you have not opened the site for a week. Adding the site to the Home Screen avoids that.

## Your account

The person icon at the top opens your account settings.

**Theme** is **Same as device**, **Light** or **Dark**. Your choice is saved with your account, so it
is the same on every device you log in on. Until you choose one, each device keeps its own.

The other settings also count on every device:

- **After logging in, open** picks the page you start on: **Home**, **Characters**, your **Last opened
  character** or **Last opened campaign**, the **GM screen** if you run a campaign, or **Where I left
  off**. If that page is gone, Home opens instead. A link you followed still opens first.
- **Dice** picks how the dice roller starts: the app rolls, or you roll real dice and type in the
  result. See [roll real dice](#roll-real-dice).
- **Weeks start on** sets the first day of the week in campaign calendars.

GMs always see everything in the campaigns they run, so there is nothing to turn on for that. Admins
also have [Campaign spoilers](self-hosting.md#campaign-spoilers), for campaigns run by someone else.

Under **Login** you can change your password, which logs out your other devices. If you forget it, ask an admin to reset it.

### Two-factor login

Two-factor login is optional. With it on, logging in takes your password and a 6-digit code from an
authenticator app on your phone, such as Google Authenticator, Aegis or 1Password.

1. On your account page, choose **Set up** beside **Two-factor login** and enter your password.
2. Scan the QR code with the app. If Chummer Web is open on the same phone, open the app from the
   link or type in the key instead.
3. Enter the code the app shows and choose **Turn on two-factor login**. Your other devices are
   logged out.
   Each code works once, so wait for the next one before you log in somewhere else.
4. Save the ten backup codes somewhere other than your phone. Each one logs you in once without the
   app, through **Use a backup code**. They are not shown again.

**Manage** on the account page makes new backup codes or turns two-factor login off. To move to a new
phone, turn it off and set it up again. If you lose both the phone and the backup codes, ask an admin
to turn it off for you.
