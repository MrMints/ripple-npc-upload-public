import { MODULE_ID } from "./core.js";
import { paragraph } from "./batch.js";

const NAME = "ripple-npc-gm-notes";
const PACK = "world." + NAME;
const roles = {GAMEMASTER:"OWNER", ASSISTANT:"NONE", TRUSTED:"NONE", PLAYER:"NONE"};

export function checkPack(pack, write = true) {
  if (pack?.collection !== PACK || pack.documentName !== "JournalEntry" ||
      Object.entries(roles).some(([role,level]) => pack.ownership?.[role] !== level))
    throw Error("GM notes require the Ripple NPC GM Notes world compendium with only Gamemaster access. Check its ownership.");
  if (write && pack.locked) throw Error("Unlock the Ripple NPC GM Notes compendium before importing GM Info.");
  return pack;
}
export function preflightNotes(game) {
  if (!game.user.hasRole("GAMEMASTER")) throw Error("Only a full Gamemaster can import private GM Info.");
  const pack = game.packs.get(PACK);
  if (pack) checkPack(pack);
}
export async function noteStore(game) {
  preflightNotes(game);
  let pack = game.packs.get(PACK);
  if (!pack) {
    pack = await foundry.documents.collections.CompendiumCollection.createCompendium({
      name: NAME, label: "Ripple NPC GM Notes", type: "JournalEntry", ownership: roles
    });
    if (pack?.collection !== PACK) throw Error("Could not establish the GM-only world compendium.");
    await pack.configure({ownership: roles});
  }
  return checkPack(pack);
}
export async function saveNote(pack, person, remember) {
  checkPack(pack);
  const content = paragraph(person.gmInfo);
  const note = remember(await foundry.documents.JournalEntry.create({
    name: person.profile.name, ownership: { default: 0 },
    pages: [{name: "GM Info", type: "text", text: { format: 1, content }}]
  }, {pack: pack.collection, renderSheet: false}));
  if (!note.pages.contents[0]?.text?.content) throw Error("GM note did not persist.");
  return note;
}

// A sheet conditional alone cannot keep secrets out of an Actor export. Store
// only a pointer on the Actor. Read text from the restricted pack on GM clients.
export function gmSheet(app, html) {
  if (!game.user.hasRole("GAMEMASTER")) return;
  const actor = app.actor ?? app.object;
  const id = actor?.flags?.[MODULE_ID]?.note;
  if (!id || actor.type !== "character") return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const label = root?.querySelector('label[for="system.biography.gminfo"]');
  const area = label?.parentElement?.nextElementSibling;
  if (!area || area.querySelector(".ripple-private")) return;
  const pane = document.createElement("div");
  pane.className = "ripple-private";
  const text = document.createElement("div");
  text.className = "ripple-private-text";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.innerText = "Open GM note";
  pane.append(text, edit);
  const refresh = async () => {
    try {
      const pack = checkPack(game.packs.get(PACK), false);
      const note = await pack.getDocument(id);
      if (!note) throw Error("Missing note");
      const content = note.pages.contents[0]?.text?.content ?? "";
      const doc = new DOMParser().parseFromString(content, "text/html");
      doc.querySelectorAll("br").forEach(e => e.replaceWith("\n"));
      doc.querySelectorAll("p").forEach(e => e.append("\n"));
      text.textContent = doc.body.textContent.trim();
      edit.onclick = event => { event.preventDefault(); note.sheet.render(true); };
      edit.disabled = false;
    } catch {
      text.textContent = "GM note unavailable. Check the private compendium and its permissions.";
      edit.disabled = true;
    }
  };
  // Preserve the host editor in the DOM. The module-controlled field holds a reference only.
  for (const child of area.children) child.hidden = true;
  area.append(pane);
  edit.disabled = true;
  void refresh();
}
