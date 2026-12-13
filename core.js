export const MODULE_ID = "ripple-npc-upload";
export const SKILLS = Object.freeze([
  ["acrobatics", "Acrobatics"], ["athletics", "Athletics"], ["charm", "Charm"],
  ["combat", "Combat"], ["command", "Command"], ["generalEd", "General Education"],
  ["medicineEd", "Medicine Education"], ["occultEd", "Occult Education"],
  ["pokemonEd", "Pokémon Education"], ["techEd", "Technology Education"],
  ["focus", "Focus"], ["guile", "Guile"], ["intimidate", "Intimidation"],
  ["intuition", "Intuition"], ["perception", "Perception"], ["stealth", "Stealth"], ["survival", "Survival"]
].map(([key, label]) => Object.freeze({ key, label })));
export const RANKS = Object.freeze([
  [1, "Pathetic"], [2, "Untrained"], [3, "Novice"], [4, "Adept"],
  [5, "Expert"], [6, "Master"], [8, "Virtuoso"]
].map(([value, label]) => Object.freeze({ value, label })));
const clone = value => structuredClone(value);
const simplify = value => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases = new Map(SKILLS.flatMap(({key, label}) => [[simplify(key), key], [simplify(label), key]]));
for (const [alias, key] of Object.entries({
  biochemistry: "medicineEd", charisma: "charm", education: "generalEd", engineering: "techEd",
  occultism: "occultEd", willpower: "focus", zoology: "pokemonEd"
})) aliases.set(alias, key);
for (const [alias, key] of [["general", "generalEd"], ["medicine", "medicineEd"], ["occult", "occultEd"], ["pokemon", "pokemonEd"], ["technology", "techEd"], ["tech", "techEd"], ["techeducation", "techEd"], ["intimidate", "intimidate"]]) aliases.set(alias, key);

export function integer(value, label, minimum, maximum) {
  if (!["string", "number"].includes(typeof value) || !String(value).trim()) throw new Error(`${label} must be a whole number.`);
  if (value === "" || value === null || typeof value === "boolean" || !Number.isInteger(Number(value)) || Number(value) < minimum || Number(value) > maximum) throw new Error(`${label} must be a whole number from ${minimum} to ${maximum}.`);
  return Number(value);
}
export function rankValue(value) {
  if (!["string", "number"].includes(typeof value)) throw new Error("Invalid skill rank.");
  const match = RANKS.find(rank => simplify(rank.label) === simplify(value));
  const number = match?.value ?? Number(value);
  if (!RANKS.some(rank => rank.value === number)) throw new Error(`Invalid skill rank: ${String(value)}. Use 1, 2, 3, 4, 5, 6, or 8.`);
  return number;
}
export function defaultProfile() {
  return { format: "ripple-npc-v1", name: "", skills: Object.fromEntries(SKILLS.map(({key}) => [key, { rank: 2, bonus: 0 }])) };
}

// Deliberate allowlist: no biography, notes, flags, items, permissions or journals
// are copied from an uploaded file. A native export's base skills are accepted.
export function parseProfile(input, base = defaultProfile()) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Choose a single NPC JSON file.");
  if (input.type && input.type !== "character") throw new Error("This uploader accepts Carbon human NPC actors (type character).");
  if (input.format && input.format !== "ripple-npc-v1") throw new Error("Unsupported NPC file format.");
  const profile = clone(base);
  if (input.name !== undefined) profile.name = String(input.name).trim();
  const values = input.skills ?? input.system?.skills;
  if (!values || typeof values !== "object" || Array.isArray(values) || !Object.keys(values).length) throw new Error("The NPC file needs a skills object. Use Download NPC file for a template.");
  const seen = new Set();
  for (const [label, value] of Object.entries(values)) {
    const key = aliases.get(simplify(label));
    if (!key) throw new Error(`Unknown skill: ${label}.`);
    if (seen.has(key)) throw new Error(`Skill appears twice: ${label}.`);
    seen.add(key);
    const native = value && typeof value === "object" && value.value && typeof value.value === "object";
    if (native) {
      // Native exports store raw ranks; background adds dice separately. Do not
      // trust exported derived totals or transient rule-element modifiers.
      const background = input.system?.background ?? {};
      const delta = (background.adept === key ? 2 : 0) + (background.novice === key ? 1 : 0)
        - Object.values(background.pathetic ?? {}).filter(skill => skill === key).length;
      profile.skills[key] = { rank: rankValue(Number(value.value.value) + delta), bonus: integer(value.modifier?.value ?? 0, `${label} bonus`, -99, 99) };
    } else {
      const entry = typeof value === "object" && value !== null ? value : { rank: value };
      profile.skills[key] = { rank: rankValue(entry.rank), bonus: integer(entry.bonus ?? 0, `${label} bonus`, -99, 99) };
    }
  }
  return profile;
}
export function validateProfile(profile) {
  if (typeof profile?.name !== "string" || !profile.name.trim() || profile.name.length > 120) throw new Error("Enter an NPC name (1–120 characters).");
  return parseProfile(profile);
}
export function readActorProfile(actor) {
  const profile = defaultProfile();
  profile.name = actor.name;
  for (const {key, label} of SKILLS) {
    const skill = actor.system.skills?.[key];
    if (!skill) throw new Error(`Carbon skill is missing: ${label}. Check your system version.`);
    profile.skills[key] = { rank: rankValue(skill.value.total), bonus: integer(skill.modifier.total, `${label} bonus`, -99, 99) };
  }
  return profile;
}
export function assertEnvironment(game) {
  if (!game.user?.isGM) throw new Error("NPC Upload is available to the GM.");
  if (game.system?.id !== "ptu" || game.system?.version !== "4.4.3" || Number(game.release?.generation ?? String(game.version).split(".")[0]) !== 13) throw new Error("NPC Upload targets Foundry 13 and Pokémon Carbon 4.4.3.");
}
function temporary(data, ActorClass) {
  const actor = new ActorClass(clone(data));
  // Foundry construction normally prepares automatically; an explicit fresh
  // preparation also allows model behavior to be checked before saving.
  if (actor.reset) actor.reset();
  else actor.prepareData();
  return actor;
}
export function checkSkills(actor, profile) {
  for (const {key, label} of SKILLS) {
    const actual = actor.system.skills?.[key];
    const wanted = profile.skills[key];
    if (actual?.value?.total !== wanted.rank || actual?.modifier?.total !== wanted.bonus) throw new Error(`${label} would become ${actual?.value?.total ?? "?"}d6 + ${actual?.modifier?.total ?? "?"}; requested ${wanted.rank}d6 + ${wanted.bonus}. Check the actor's background, Features and effects.`);
  }
}
export function prepareActor(profileInput, { actor = null, ActorClass }) {
  const profile = validateProfile(profileInput);
  if (actor && actor.type !== "character") throw new Error("Choose a Carbon human NPC actor.");
  const data = actor ? actor.toObject() : {
    name: profile.name.trim(), type: "character", ownership: { default: 0 },
    system: { skills: {} },
    prototypeToken: { name: profile.name.trim(), actorLink: true, width: 1, height: 1, disposition: 0 }
  };
  data.name = profile.name.trim();
  data.system.skills ??= {};
  for (const {key} of SKILLS) {
    data.system.skills[key] ??= { slug: key, value: { value: 2, mod: 0 }, modifier: { value: 0, mod: 0 } };
    data.system.skills[key].value.value = profile.skills[key].rank;
    data.system.skills[key].modifier.value = profile.skills[key].bonus;
  }
  // Invert Carbon's additive background and effect contributions, using the
  // unrounded mod fields (the final total may be clamped by Carbon).
  for (let attempt = 0; attempt < 4; attempt++) {
    const prepared = temporary(data, ActorClass);
    let complete = true;
    for (const {key, label} of SKILLS) {
      const actual = prepared.system.skills?.[key];
      if (!actual) throw new Error(`Carbon skill is missing: ${label}.`);
      const wanted = profile.skills[key];
      if (actual.value.total === wanted.rank && actual.modifier.total === wanted.bonus) continue;
      complete = false;
      const rankMod = Number(actual.value.mod ?? 0);
      const bonusMod = Number(actual.modifier.mod ?? 0) + Number(prepared.system.modifiers?.skillBonus?.total ?? 0);
      if (!Number.isFinite(rankMod) || !Number.isFinite(bonusMod)) throw new Error(`Unsupported modifiers on ${label}.`);
      const rawRank = wanted.rank - rankMod;
      if (!Number.isInteger(rawRank) || rawRank < 0 || rawRank > 8) throw new Error(`${label} cannot reach that rank with its current background/effects. Adjust those on the actor first.`);
      data.system.skills[key].value.value = rawRank;
      data.system.skills[key].modifier.value = wanted.bonus - bonusMod;
    }
    if (complete) break;
  }
  const prepared = temporary(data, ActorClass);
  checkSkills(prepared, profile);
  const patch = { name: data.name };
  for (const {key} of SKILLS) {
    patch[`system.skills.${key}.value.value`] = data.system.skills[key].value.value;
    patch[`system.skills.${key}.modifier.value`] = data.system.skills[key].modifier.value;
  }
  // Persist source fields only; derived rank/total/mod values are recalculated.
  if (!actor) for (const {key} of SKILLS) data.system.skills[key] = {
    slug: key, value: { value: data.system.skills[key].value.value, mod: 0 },
    modifier: { value: data.system.skills[key].modifier.value, mod: 0 }
  };
  return { profile, data, patch };
}
export function validateImage(file) {
  if (!file) return;
  if (!/\.(png|jpe?g|webp|gif)$/i.test(file.name) || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Choose a PNG, JPG, WebP or GIF image.");
  if (file.size > 20 * 1024 * 1024 || file.size === 0) throw new Error("Each image must be between 1 byte and 20 MB.");
}
export async function uploadImage(file, kind, { Picker, directory, randomID, FileClass = File }) {
  if (!file) return null;
  validateImage(file);
  const extension = file.name.split(".").at(-1).toLowerCase();
  const upload = new FileClass([file], `${kind}-${randomID()}.${extension}`, { type: file.type });
  const response = await Picker.upload("data", directory, upload, {}, { notify: false });
  if (!response || response.error || response.status === "error" || !response.path) throw new Error(`Could not upload ${kind}: ${response?.error ?? response?.message ?? "No image path returned"}.`);
  return response.path;
}
export async function saveActor(profile, { game, ActorClass, actorId = "", images = {}, upload, ensureDirectory }) {
  assertEnvironment(game);
  const actor = actorId ? game.actors.get(actorId) : null;
  if (actorId && !actor) throw new Error("The selected actor was removed. Choose the target again.");
  const normalized = validateProfile(profile);
  if (!actor && game.actors.some(a => a.type === "character" && a.name.trim().toLowerCase() === normalized.name.trim().toLowerCase())) throw new Error("An actor with that name exists. Select it under Update existing NPC.");
  const prepared = prepareActor(normalized, { actor, ActorClass });
  validateImage(images.portrait); validateImage(images.token);
  // Prepare and validate before uploads or world changes.
  if (images.portrait || images.token) await ensureDirectory();
  const portrait = await upload(images.portrait, "portrait");
  const token = await upload(images.token, "token");
  if (portrait) { prepared.data.img = portrait; prepared.patch.img = portrait; }
  if (token) {
    prepared.data.prototypeToken ??= {};
    prepared.data.prototypeToken.texture ??= {};
    prepared.data.prototypeToken.texture.src = token;
    prepared.patch["prototypeToken.texture.src"] = token;
  }
  // Uploaded names are unique. A failed actor save can leave unused images,
  // but never replaces an existing image or deletes any world document.
  const saved = actor ? await actor.update(prepared.patch) : await ActorClass.create(prepared.data);
  if (!saved) throw new Error("Foundry did not save the NPC.");
  if (saved.reset) saved.reset();
  else saved.prepareData();
  try { checkSkills(saved, normalized); }
  catch (error) { throw new Error(`NPC saved, but skill verification failed: ${error.message}`); }
  return saved;
}
