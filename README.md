# A Ripple in Time — NPC Upload

For Foundry VTT 13 and Pokémon Carbon 4.4.3. Import an NPC's name and skills, and upload portrait and token images separately. No lore, journals, backstory, or campaign reference documents are included.

## Public use and adaptation

This project is public and free to take, use, copy, and modify under the MIT license. It was written for **MrMints's A Ripple in Time campaign**, not as a universal actor importer. For another person's campaign, adapt the campaign name/branding and default image folder to their setup. Different Foundry versions or game systems require changes to the compatibility checks and system-specific skill fields and calculations. Review and test those changes in the target world. Someone using the same supported Foundry/Carbon versions can use the existing functionality, but the campaign branding and defaults remain specific to this project.

The uploader creates or updates human NPC actors from a small JSON file or the on-screen form. It verifies their skill ranks and roll bonuses using Carbon, uploads portrait and token files separately, and assigns the resulting image paths. It preserves unrelated data on existing actors and imports no narrative lore or journals. No campaign NPC records or approved character artwork are distributed with the module.

## Install

**The Forge:** Open the Bazaar → Install From Manifest and paste:

```text
https://raw.githubusercontent.com/MrMints/ripple-npc-upload-public/main/module.json
```

Disable **Install from Bazaar if available** if offered, then install. Enable **A Ripple in Time — NPC Upload** in your world's Manage Modules and reload. You can also download the release ZIP and use My Foundry / Games Configuration → Summon Import Wizard. [Forge custom-module instructions](https://forums.forge-vtt.com/t/how-to-upload-a-modified-version-of-a-module-system/10510).

**Local Foundry:** Extract the ZIP into your Foundry User Data `Data/modules` directory. The resulting path must be `Data/modules/ripple-npc-upload/module.json`. Restart Foundry, enable the module in Manage Modules, and reload the world.

## Upload an NPC

1. Click **NPC Upload** in the Actors sidebar. You can also open it through Configure Settings → Module Settings → NPC Upload.
2. Choose the NPC JSON file. Alternatively, enter a name and choose the skills directly in the form.
3. Choose a **Portrait** image and a separate **Token** image from your computer. PNG, JPG, WebP and GIF are accepted, up to 20 MB each.
4. Review the ranks and roll bonuses. Click **Preview skills**, then **Create NPC**.

Portrait and token uploads use the configured Foundry file picker, including Forge's hosted file paths. No Forge API key is needed. The GM needs image upload and folder creation access. The default image folder is `ripple-npc-images`; its name can be changed in Module Settings.

The tool verifies all 17 displayed skill ranks and bonuses with Carbon before saving, then checks the saved actor again. Rank controls the number of d6; bonus is the flat number added to that roll. New actors are ordinary Carbon human actors with the system's default level and stats; this tool does not create a complete combat build or check player advancement budgets. Virtuoso (8d6) is available because Carbon supports it; use it only when appropriate to your campaign.

## Update an NPC

Select its name under **Create or update** before loading the revised NPC file. Unlisted skills remain as they are. Choose new images only when replacing artwork. Preview, then click **Update NPC**. Actor changes after preview require another preview.

Updates change the name, skill ranks/bonuses, and only the images you select. They preserve HP, level, stats, inventory, Features, Edges, permissions, folders, existing notes, and scene tokens. The new token image is set on the actor's prototype and is used for newly placed tokens; existing scene tokens keep their current images. New actors use linked prototype tokens.

The tool does not automatically match uploaded names to existing actors. Choose the existing actor explicitly. Creating another human actor with the same name is blocked to prevent accidental duplicates.

## NPC file format

Use `npc-template.json`, or click **Download NPC file** after entering the name and skills. This produces a reusable file that can be kept in Drive and loaded again later. Download it from Drive to your computer before choosing it in the uploader. Images stay separate from the JSON. No Google account setup or direct Drive connection is needed in Foundry.

```json
{
  "format": "ripple-npc-v1",
  "name": "NPC name",
  "skills": {
    "athletics": { "rank": 3, "bonus": 0 },
    "Technology Education": { "rank": "Expert", "bonus": 2 }
  }
}
```

For new NPCs, unlisted skills start at Untrained (2d6, +0). For updates, unlisted skills retain their current values. Rank names and numeric ranks are accepted: Pathetic 1, Untrained 2, Novice 3, Adept 4, Expert 5, Master 6, Virtuoso 8. Rank 7 is invalid. Education labels are mapped to Carbon's keys `generalEd`, `medicineEd`, `occultEd`, `pokemonEd`, `techEd`; Intimidation maps to `intimidate`.

A native Carbon human Actor JSON export is also accepted as a **source of name and base skills only**. The uploader adds its background rank adjustments once, ignores derived totals and transient modifiers, and does not import its other actor data. Feature/item/global bonuses from the source export are not included; review the ranks and bonuses in the form. For exact reuse, prefer this tool's **Download NPC file** format, which records the requested effective ranks and bonuses.

When updating an actor with background/Feature/effect contributions, the uploader adjusts the saved base fields to reach the requested effective ranks and bonuses. It rejects combinations Carbon cannot reproduce rather than silently changing them. It does not add or remove Features or Edges. Carbon's live roll-option modifiers can still apply conditionally during a particular roll.

## Validation

Automated tests cover all supported ranks, all 17 skills, aliases, separate bonuses, background/effect compensation, persistence after reconstruction, partial updates, duplicate/deleted targets, image upload failures, returned hosted paths, and preservation of unrelated actor data. The local test harness also executes the skill-calculation loop from the available Carbon 4.4.3 source. JavaScript syntax checks and a browser UI harness are run separately.

No licensed running Foundry/Forge world is available here. These are source and harness checks; live world testing remains to be done. The manifest's verified field names the targeted Foundry version, not a completed live test.

First-world check: import a test NPC, reload, confirm every displayed rank/bonus, roll one skill, place a token, then update one skill and image. Confirm the other fields remain intact. Deleting the test actor uses Foundry's usual controls. A failed save after successful image uploads can leave unused uniquely named image files; existing artwork is never overwritten.

## Development

Run `node upload.test.js` from this directory. The native-source test is skipped when the separate local Carbon reference checkout is absent. Run `node --check core.js` and `node --check main.js` for syntax. Package on Windows with `./package.ps1`.

Script macro to open the installed tool:

```js
game.modules.get("ripple-npc-upload").api.open();
```
