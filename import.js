import { MODULE_ID, assertEnvironment, prepareActor, checkSkills, uploadImage } from "./core.js";
import { key } from "./batch.js";
import { preflightNotes, noteStore, saveNote } from "./notes.js";

const clone = value => structuredClone(value);
const parentOf = doc => doc.folder?.id ?? doc._source?.folder ?? null;
const isActorFolder = f => f.type === "Actor" && !f.pack;
const packId = "ptu.species";

export function folderPath(folder, game) {
  const names = [], seen = new Set();
  while (folder) {
    if (!isActorFolder(folder) || seen.has(folder.id)) throw Error("Invalid Actor folder hierarchy.");
    seen.add(folder.id);
    names.unshift(folder.name);
    folder = game.folders.get(parentOf(folder));
  }
  return names;
}

function destination(game, parentId, maxDepth) {
  const parent = parentId ? game.folders.get(parentId) : null;
  if (parentId && !parent) throw Error("Parent folder disappeared. Choose a new destination.");
  const path = folderPath(parent, game);
  if (path.length + 2 > maxDepth) throw Error("Choose a shallower parent to leave room for the trainer and Party folders.");
  return path.join(" / ") || "Actors";
}
function conflict(game, name, parentId) {
  const existing = game.actors.filter(a => a.type === "character" && key(a.name) === key(name));
  if (existing.length === 1 && existing[0].flags?.[MODULE_ID]?.complete) return "Previously imported";
  if (existing.length) throw Error("A trainer with this name already exists. Use the single editor for skill changes or rename this entry.");
  if (game.folders.some(f => isActorFolder(f) && parentOf(f) === parentId && key(f.name) === key(name)))
    throw Error("A same-name folder already exists here. Choose another destination or review the folder.");
  return "";
}
export function imageStorage() {
  const Picker = foundry.applications.apps.FilePicker.implementation ?? CONFIG.ux.FilePicker;
  const directory = game.settings.get(MODULE_ID, "imageDirectory");
  let ready = false;
  async function ensureDirectory() {
    if (ready) return;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(directory)) throw Error("Set a simple image folder name in Module Settings.");
    const root = await Picker.browse("data", "");
    const found = root.dirs?.some(p => decodeURIComponent(p.split("?")[0]).replace(/\/$/, "").split("/").at(-1) === directory);
    if (!found) {
      const created = await Picker.createDirectory("data", directory, {notify:false});
      if (created?.error || created?.status === "error") throw Error(created.error ?? "Image folder creation failed.");
    }
    await Picker.browse("data", directory);
    ready = true;
  }
  return {ensureDirectory, upload: (file,kind) => uploadImage(file, kind, {Picker, directory, randomID: foundry.utils.randomID})};
}
export function liveContext() {
  return {
    game, ActorClass: CONFIG.Actor.documentClass, FolderClass: foundry.documents.Folder,
    maxDepth: CONST.FOLDER_MAX_DEPTH, natures: CONFIG.PTU.data.natureData,
    checkImage: async ref => {
      const img = new Image();
      const uri = ref.file ? URL.createObjectURL(ref.file) : ref.path;
      let timeout;
      try {
        img.referrerPolicy = "no-referrer";
        img.src = uri;
        await Promise.race([img.decode(), new Promise((_,reject) => {timeout = setTimeout(reject, 15000);})]);
      } catch { throw Error(`Image cannot be opened — ${ref.label}.`); }
      finally { clearTimeout(timeout); if (ref.file) URL.revokeObjectURL(uri); }
    },
    ...imageStorage(), noteStore, saveNote
  };
}

async function generate(mon, pack, index, ctx) {
  const {game, natures} = ctx;
  const matches = index.filter(s => key(s.name) === key(mon.species) || s._id === mon.species);
  if (matches.length !== 1) throw Error(`${matches.length ? "Ambiguous" : "Unknown"} species “${mon.species}”. Use an exact PTU species name or pack ID.`);
  const original = await pack.getDocument(matches[0]._id);
  if (original?.type !== "species") throw Error("The species entry is unavailable.");
  // Form selection can mutate a Species instance. Keep the cached compendium entry pristine.
  const species = original.clone({}, {keepId:true});
  const gen = new game.ptu.species.generator(species);
  gen.level = mon.level;
  gen.evolution = true;
  gen.shiny = mon.shiny;
  if (mon.nature) {
    gen.nature = Object.keys(natures).find(n => key(n) === mon.nature);
    if (!gen.nature) throw Error(`Unknown nature “${mon.nature}”.`);
  }
  if (mon.gender) {
    const ratio = species.system.breeding.genderRatio;
    if ((ratio === -1) !== (mon.gender === "genderless") || (ratio === 0 && mon.gender === "male") ||
        (ratio === 100 && mon.gender === "female")) throw Error("Gender conflicts with the selected species.");
    gen.gender = game.i18n.localize("PTU." + mon.gender[0].toUpperCase() + mon.gender.slice(1));
  }
  await gen.prepare({minLevel:mon.level, maxLevel:mon.level, shinyChance:0, preventEvolution:true,
    statRandomness:Number(game.settings.get("ptu","generation.defaultDexDragInStatRandomness")), saveDefault:false});
  const {actor,items} = await gen.create({folder:null, generate:false});
  const source = items.find(i => i.type === "species");
  if (!source || source.name !== original.name || actor.type !== "pokemon" || !Number.isFinite(actor.system.level?.exp))
    throw Error("PTU did not generate the requested species and experience.");
  source.flags ??= {};
  source.flags.core = {...source.flags.core, sourceId:original.uuid};
  actor.items = items;
  actor.name = mon.name === mon.species ? original.name : mon.name;
  actor.prototypeToken ??= {};
  const token = actor.prototypeToken;
  token.name = actor.name;
  token.actorLink = true;
  token.texture ??= {};
  token.texture.src = gen.tokenImg || token.texture.src || token["texture.src"] || actor.img;
  delete token["texture.src"];
  delete token.img;
  mon.expectedSpecies = original.name;
  mon.png = [gen.gender, game.i18n.localize("PTU.Male")].map(gender =>
    species.getImagePath({gender, shiny:mon.shiny, extension:"png"}));
  mon.data = actor;
  mon.moves = items.filter(i => i.type === "move").map(i => i.name);
  mon.abilities = items.filter(i => i.type === "ability").map(i => i.name);
  if ((gen.moves?.length ?? 0) > mon.moves.length || (gen.abilities?.length ?? 0) > mon.abilities.length)
    throw Error("PTU could not resolve all generated moves or abilities. Check the system packs.");
}

export async function previewBatch(parsed, parentId, ctx, onProgress = () => {}) {
  const {game, ActorClass, maxDepth} = ctx;
  assertEnvironment(game);
  parentId ||= null;
  const path = destination(game, parentId, maxDepth);
  const errors = [], verified = new Set();
  let index;
  const pack = game.packs.get(packId);
  const check = async ref => {
    if (!ref || verified.has(ref.file ?? ref.path)) return;
    await ctx.checkImage(ref);
    verified.add(ref.file ?? ref.path);
  };
  for (const p of parsed.people) {
    try {
      const name = p.profile.name;
      onProgress(name);
      p.skip = conflict(game, name, parentId);
      if (p.skip) continue;
      if (p.gmInfo) preflightNotes(game);
      p.data = prepareActor(p.profile,{ActorClass}).data;
      Object.assign(p.data.system, p.details, {
        level:{milestones:p.level-1, dexexp:0, miscexp:0}, biography:p.biography
      });
      const probe = new ActorClass(clone(p.data));
      if (probe.system.level.current !== p.level) throw Error("Trainer level is outside this world's advancement range.");
      checkSkills(probe, p.profile);
      await check(p.images.portrait);
      await check(p.images.token);
      for (const mon of p.members) {
        try {
          onProgress(`${name} · ${mon.slot}`);
          if (!pack || !game.ptu?.species?.generator) throw Error("The PTU species pack and generator are required.");
          index ??= await pack.getIndex();
          await generate(mon, pack, index, ctx);
          for (const [kind, image] of Object.entries(mon.images)) {
            if (image) { await check(image); continue; }
            const candidates = kind === "token"
              ? [mon.data.prototypeToken.texture.src, ...mon.png, mon.data.img] : [mon.data.img, ...mon.png];
            let selected;
            for (const path of new Set(candidates.filter(Boolean))) {
              try { await check({path,label:path}); selected = path; break; }
              catch { /* Try the next PTU asset for this exact species and form. */ }
            }
            if (selected) {
              if (kind === "portrait") mon.data.img = selected;
              else mon.data.prototypeToken.texture.src = selected;
            } else {
              p.warnings.push(`${mon.slot} — no usable system ${kind}. Supply an image to replace the default icon.`);
              if (kind === "portrait") delete mon.data.img;
              else delete mon.data.prototypeToken.texture.src;
            }
          }
        } catch(e) { throw Error(`${mon.slot} — ${e.message}`); }
      }
    } catch(e) { errors.push(`${p.profile.name} — ${e.message}`); }
  }
  if (errors.length) throw Error(errors.join("\n"));
  return {...parsed, parentId, path};
}

async function assignImages(target, images, ctx, uploads) {
  for (const [kind, ref] of Object.entries(images)) {
    if (!ref) continue;
    let path = ref.path;
    if (ref.file) {
      await ctx.ensureDirectory();
      if (!uploads.has(ref.file)) uploads.set(ref.file, await ctx.upload(ref.file, kind));
      path = uploads.get(ref.file);
      if (!path) throw Error("Missing image upload path.");
    }
    if (kind === "portrait") target.img = path;
    else (target.prototypeToken.texture ??= {}).src = path;
  }
}
function verify(actor, data, level) {
  if (actor.type !== data.type || actor.name !== data.name || parentOf(actor) !== data.folder ||
      actor.system.level.current !== level || !actor.prototypeToken.actorLink ||
      actor.ownership.default !== 0) throw Error(`${data.name} — actor, level, ownership or folder mismatch.`);
  const path = v => { try { return decodeURI(v); } catch { return v; } };
  const token = data.prototypeToken.texture?.src;
  if ((data.img && path(actor.img) !== path(data.img)) || (token && path(actor.prototypeToken.texture.src) !== path(token)))
    throw Error(`${data.name} — portrait or token path mismatch.`);
}
async function fillHealth(actor) {
  const max = actor.system.health.max;
  if (Number.isFinite(max) && max > 0 && actor.system.health.value !== max) await actor.update({"system.health.value":max});
  if (actor.system.health.value !== max) throw Error(`${actor.name} — HP could not be initialized.`);
}

async function createGroup(p, plan, ctx, uploads) {
  const {game, ActorClass, FolderClass} = ctx;
  const created = [];
  const remember = doc => {
    if (!doc?.id) throw Error("Foundry declined to create a document.");
    created.push(doc);
    return doc;
  };
  const folder = async (name, parent) => {
    const f = remember(await FolderClass.create({type:"Actor", name, folder:parent, sorting:"m"}));
    if (f.name !== name || parentOf(f) !== parent) throw Error(`Could not verify folder ${name}.`);
    return f.id;
  };
  try {
    const trainer = clone(p.data);
    const mons = p.members.map(m => clone(m.data));
    await assignImages(trainer, p.images, ctx, uploads);
    for (const [i,mon] of mons.entries()) await assignImages(mon, p.members[i].images, ctx, uploads);
    if (conflict(game, trainer.name, plan.parentId)) throw Error("Trainer changed after preview.");
    const root = await folder(trainer.name, plan.parentId);
    const party = await folder("Party", root);
    const box = await folder("Box", root);
    trainer.folder = root;
    trainer.flags = {[MODULE_ID]:{batch:true, complete:false}};
    if (p.gmInfo) {
      const note = await ctx.saveNote(await ctx.noteStore(game), p, remember);
      trainer.flags[MODULE_ID].note = note.id;
      trainer.system.biography.gminfo = `<p>@UUID[${note.uuid}]{Open private GM note}</p>`;
    }
    const create = async data => {
      data.ownership = { default:0 };
      const doc = remember(await ActorClass.create(clone(data), {renderSheet:false, keepEmbeddedIds:true}));
      await fillHealth(doc);
      return doc;
    };
    const saved = await create(trainer);
    verify(saved, trainer, p.level);
    checkSkills(saved, p.profile);
    for (const [k,v] of Object.entries(trainer.system.biography)) {
      if (v && !saved.system.biography[k]) throw Error(`Missing biography field ${k}.`);
    }
    if (p.gmInfo && saved.flags[MODULE_ID]?.note !== trainer.flags[MODULE_ID].note)
      throw Error("The GM note link was not saved.");
    for (const [i,data] of mons.entries()) {
      const member = p.members[i];
      data.folder = member.boxed ? box : party;
      data.sort = (i+1)*100000;
      data.flags ??= {};
      data.flags.ptu ??= {};
      data.flags.ptu.party = {trainer:saved.id, boxed:member.boxed};
      const mon = await create(data);
      verify(mon, data, member.level);
      const link = mon.flags.ptu?.party;
      if (link?.trainer !== saved.id || link.boxed !== member.boxed || mon.species?.name !== member.expectedSpecies ||
          mon.system.shiny !== member.shiny || mon.system.gender !== data.system.gender ||
          mon.system.nature.value !== data.system.nature.value ||
          !data.items.every(item => mon.items.some(i => i.type === item.type && i.name === item.name)))
        throw Error(`${data.name} — Pokémon data or trainer link mismatch.`);
    }
    await saved.update({[`flags.${MODULE_ID}.complete`]:true});
    if (!saved.flags[MODULE_ID]?.complete) throw Error("Could not finalize the trainer.");
    return saved;
  } catch (e) {
    const leftovers = [];
    for (const doc of created.reverse()) {
      try {
        if (doc.documentName === "Folder" &&
            (game.actors.some(a => parentOf(a) === doc.id) || game.folders.some(f => parentOf(f) === doc.id)))
          throw Error("Not empty");
        if (!await doc.delete()) throw Error("Deletion declined");
      } catch { leftovers.push(`${doc.name} (${doc.id})`); }
    }
    throw Error(e.message + (leftovers.length ? " Review remaining documents — " + leftovers.join(", ") : " Created documents rolled back."));
  }
}

let running = false;
export async function importBatch(plan, ctx, onProgress = () => {}) {
  const {game} = ctx;
  assertEnvironment(game);
  if (running || plan.consumed) throw Error("Already submitted. Preview again.");
  if (destination(game,plan.parentId,ctx.maxDepth) !== plan.path) throw Error("Destination changed. Preview again.");
  for (const p of plan.people) {
    if (conflict(game, p.profile.name, plan.parentId) !== p.skip) throw Error("World changed. Preview again.");
    if (!p.skip && p.gmInfo) preflightNotes(game);
  }
  const results = [], uploads = new Map();
  plan.consumed = running = true;
  try {
    for (const p of plan.people) {
      const name = p.profile.name;
      if (p.skip) { results.push({name,status:"Skipped",detail:p.skip}); continue; }
      try {
        assertEnvironment(game);
        onProgress(name);
        const actor = await createGroup(p, plan, ctx, uploads);
        results.push({name,status:"Imported",detail:`${p.members.length} Pokémon`, id:actor.id});
      } catch (e) { results.push({name,status:"Failed",detail:e.message}); }
    }
    return results;
  } finally { running = false; }
}
