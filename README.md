# A Ripple in Time — NPC Upload

**Version 0.2.0** · Foundry VTT 13.345–13.351 · Pokémon Carbon / PTU 1.05, system `ptu` 4.4.3

Import a roster in one pass. Each trainer gets a human character sheet with 17 skills, separate portrait and prototype token, three biography fields and optional GM Info. Each Pokémon has its own usable actor sheet and a link to its trainer. The original single-NPC editor remains available.

## Install on The Forge

In [The Bazaar](https://forge-vtt.com/bazaar), choose **Install from Manifest** and paste this URL. Turn off **Install from the Bazaar** if offered, then install the custom module.

```text
https://raw.githubusercontent.com/MrMints/ripple-npc-upload-public/main/module.json
```

Enable **A Ripple in Time — NPC Upload** in the world's **Manage Modules** and reload. If you already use 0.1.0, update the same module and check for version 0.2.0. Existing actors stay unchanged.

[Download the packaged ZIP](https://raw.githubusercontent.com/MrMints/ripple-npc-upload-public/main/dist/ripple-npc-upload-v0.2.0.zip) for [The Forge's Import Wizard](https://forums.forge-vtt.com/t/how-to-upload-a-modified-version-of-a-module-system/10510) or local installation. Locally, extract into `Data/modules` so the path is `Data/modules/ripple-npc-upload/module.json`. Restart Foundry and enable the module.

## Import your first roster

1. Download the [two-trainer example](https://raw.githubusercontent.com/MrMints/ripple-npc-upload-public/main/batch-template.json) or click **Batch template** in the importer. Replace the sample records with your own. Keep the JSON and images on your computer until ready to import.
2. As GM, open **Actors → Batch NPCs**. Choose multiple individual JSON files, one roster or paste JSON. File and paste inputs are combined. Use **Clear files** before changing batches.
3. Select all artwork together in **Portraits and tokens**. For a trainer named Sample Ranger, `Sample Ranger - Portrait.png` and `Sample Ranger - Token.png` match automatically. Leave the matching JSON fields blank for automatic matching. Use a separate overhead token file for your trainer.
4. Choose an existing parent folder, such as the trainer's faction, or leave it at the top level. **Preview batch** validates the roster, checks artwork and builds the Pokémon in memory. Review warnings, skill rolls, party members, moves and abilities. A fresh preview can reroll generated details.
5. Click **Import** once. The button shows the total number of actors. Check each result with **View trainer**, open the trainer's **Party** window and place a fresh token to confirm the artwork.

```text
Selected parent
├── Sample Ranger
│   ├── Box
│   ├── Party
│   │   ├── Scout (Eevee)
│   │   └── Pikachu
│   └── Sample Ranger (trainer)
└── Sample Gardener
    ├── Box
    │   └── Caterpie
    ├── Party
    │   └── Bulbasaur
    └── Sample Gardener (trainer)
```

You can also open the importer from **Configure Settings → Module Settings → NPC Batch Import** or a script macro with `game.modules.get("ripple-npc-upload").api.openBatch()`.

## Prepare the data

For each trainer, gather a unique name, verified skill ranks and bonuses, approved art, the public sheet text and a list of exact species and levels. Confirm which Pokémon are active and which belong in the box. Keep secret material in `gmInfo` only, in a private working copy. Use only trusted files and image sources. The example contains fictional test data.

```json
{
  "format": "ripple-npc-batch-v2",
  "npcs": [
    {
      "name": "Sample Ranger",
      "level": 4,
      "portrait": "ranger.png",
      "token": "ranger-overhead.webp",
      "skills": { "Command": { "rank": "Adept", "bonus": 1 }, "Zoology": 3 },
      "physicalDescription": "Wears a green coat with a patched sleeve.",
      "background": "Maintains a trail through the hills.",
      "personality": "Offers tea before asking questions.",
      "gmInfo": "",
      "party": [{ "species": "Eevee", "name": "Scout", "level": 12 }],
      "box": []
    }
  ]
}
```

| Input | Rules and defaults |
| --- | --- |
| JSON | A roster as above, an array of trainer records or one trainer per file. A single record can use `ripple-npc-v2`, the earlier `ripple-npc-v1` or omit `format`. Up to 100 trainers per batch and 4 MiB per JSON file. |
| Trainer | `name` is required. Level defaults to 1 and must fit the world's advancement rules. Optional `height` and `weight` are text with units. Trainer stats use system defaults. Assign any additional combat stats, Features, Edges, equipment and training separately. |
| Skills | Supply numeric ranks or names, optionally with a flat `bonus`. Pathetic 1, Untrained 2, Novice 3, Adept 4, Expert 5, Master 6 and Virtuoso 8 are valid. Unlisted skills default to 2d6 + 0. Unknown and duplicate keys are rejected. No ranks are inferred from descriptions. |
| Public biography | `physicalDescription`, `background` and `personality` are plain text. Use `\n` for line breaks. The narrative background is separate from the system's mechanical background bonuses. Missing fields stay blank. |
| Private biography | `gmInfo` is optional. See the privacy section before using real notes. |
| Pokémon | `party` accepts up to six entries. `box` accepts up to 100 reserves. Each needs an exact `ptu.species` pack name or entry ID and an integer `level` from 1 to 100. Use the exact form in the pack. `name` is a nickname. Optional `shiny` defaults to false. `gender` accepts male, female or genderless. `nature` accepts a PTU nature. |
| Images | Both trainers and Pokémon support independent `portrait` and `token` fields. Enter a selected filename, Foundry data path with a folder, or HTTPS asset URL. Preview loads those URLs. Use durable paths accessible to your game. Local PNG, JPEG, WebP and GIF uploads can be up to 20 MiB each. |

The skill parser accepts both PTU and Carbon labels. Biochemistry maps to Medicine Education, Charisma to Charm, Education to General Education, Engineering to Technology Education, Occultism to Occult Education, Willpower to Focus, Zoology to Pokémon Education and Intimidation to Intimidate. The template shows all 17 skills.

### Artwork and generated Pokémon

For a Pokémon use its trainer, group and one-based position, such as `Sample Ranger - Party 1 - Portrait.png` or `Sample Ranger - Box 1 - Token.png`. Matching ignores case and separators. Explicit filenames take precedence. Ambiguous matches and missing explicit files block preview. Unused files are listed and stay local. Blank trainer images produce warnings and leave Foundry defaults. Pokémon use the system's sprite paths when available, including a PNG fallback. Supply your own token for custom overhead artwork.

The GM needs upload and folder permissions. The module uses Foundry's file picker, stores the returned hosted paths and creates unique filenames in `ripple-npc-images`, configurable in Module Settings. No Google Drive connection or API key is required. Download files from Drive first.

PTU's installed generator determines stats, moves, abilities, capabilities and unspecified gender or nature. The requested species is held fixed during generation. Review any campaign-specific move choices or forms. The importer sets linked prototype tokens and initializes HP. It never creates scene tokens. Both Party and Box contain separate Pokémon actors with the trainer ID and boxed status set.

### GM Info and backups

Only a full Gamemaster can import private notes. The module creates a world Journal compendium named **Ripple NPC GM Notes** on first use. Only the Gamemaster role has access. An existing pack with broader readership or a locked pack blocks new private imports. Each trainer stores a reference in the native GM Info field. The module shows the note there for GMs. Use **Open GM note** to edit, then reopen the sheet to refresh.

Keep the pack private and back it up with your world. An actor export alone carries only the reference. Deleting a trainer does not delete its private journal entry. The original input JSON can contain plaintext secrets. Never publish that file or put private details into image paths, actor names or public fields.

### Conflicts and recovery

Back up the world before a large import. Run one import at a time. Batch mode creates new actors only. An exact trainer name from a completed batch is skipped, even if the new JSON differs. Another existing human actor of that name, a same-name destination folder or duplicate names in the input block preview. Renaming an imported trainer changes name matching.

Each trainer is verified independently. A failed group triggers an attempt to remove only its newly created documents. Successful groups remain. Check any reported leftovers before retrying, especially after a disconnect. Uploaded files and a newly created empty GM pack may remain after a failure. No existing artwork is overwritten.

## Single NPC editor

**Actors → NPC Upload** still supports manual entry, [v1 skill files](npc-template.json) and the base skills from a native human actor export. Select an existing actor explicitly before an update. Preview skill values, then save. Only name, supplied skills and chosen images change. Existing HP, inventory, notes, party, permissions and placed scene tokens are preserved. Use the normal sheets to edit already imported biographies and party members.

## Validation and development

The local test used Foundry 13.351 and Pokémon Tabletop United 1.05 system 4.4.3. It covered real batch imports through the sidebar, a full party, a reserve, custom uploads, sprite fallback, reload, GM and player visibility, duplicate prevention, invalid species and rollback after a simulated creation failure. Live Forge hosting remains untested.

Use Node 22+ and run `node --test upload.test.js batch.test.js`. Set `PTU_CHARACTER_SOURCE` to the installed `src/module/actor/character/document.js` to include the native skill calculation check. Run `./package.ps1` from PowerShell to rebuild the versioned ZIP under `dist/` using an explicit file list.

## Reuse

Created for MrMints's A Ripple in Time campaign and released under the [MIT License](LICENSE). You may use, copy or modify this module. Adapt the branding and image directory to your campaign. Other systems and versions need changes to the compatibility gate, sheet bindings, skills and Pokémon generator. The package includes no campaign roster, proprietary game system, artwork or private notes.
