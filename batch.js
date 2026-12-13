import { SKILLS, validateImage, parseProfile, defaultProfile, integer } from "./core.js";

export const key = s => s.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase();
const stem = s => key(s).replace(/[^\p{L}\p{N}]+/gu, "");
const record = value => value && typeof value === "object" && !Array.isArray(value);
const list = (value, label, limit) => {
  if (!Array.isArray(value) || value.length > limit) throw Error(`${label} must be a list of at most ${limit}.`);
  return value;
};
function fields(value, allowed) {
  if (!record(value)) throw Error("Expected a JSON object.");
  for (const k of Object.keys(value)) if (!allowed.includes(k)) throw Error(`Unknown field “${k}”. Check the template.`);
}
function plain(value, label, length = 120) {
  if (typeof value !== "string" || value.length > length || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
    throw Error(`${label} must be text up to ${length} characters.`);
  return value.trim();
}
function title(value, label) {
  const text = plain(value, label);
  if (!text || /[<>\r\n]/.test(text)) throw Error(`Provide ${label} without line breaks or angle brackets.`);
  return text;
}
export function paragraph(text) {
  const entities = {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"};
  return text ? `<p>${text.replace(/[&<>"']/g, c => entities[c]).replace(/\r\n?|\n/g, "<br>")}</p>` : "";
}

export async function readSources(json, pasted = "") {
  const sources = Array.from(json, file => ({ name: file.name, file }));
  if (pasted.trim()) sources.push({ name: "Pasted JSON", pasted });
  if (!sources.length) throw Error("Choose JSON files or paste a batch.");
  const records = [];
  for (const source of sources) {
    try {
      if ((source.file?.size ?? source.pasted.length) > 4 * 1024 * 1024) throw Error("The JSON limit is 4 MB per file.");
      const text = source.file ? await source.file.text() : source.pasted;
      let value;
      try { value = JSON.parse(text.replace(/^\uFEFF/, "")); }
      catch (error) {
        const at = error.message.match(/position \d+|line \d+ column \d+/)?.[0];
        throw Error(`Invalid JSON${at ? " at " + at : ""}. Check commas and quotes.`);
      }
      if (record(value) && "npcs" in value) {
        fields(value, ["format","npcs"]);
        if (value.format && value.format !== "ripple-npc-batch-v2") throw Error("Unknown batch format.");
        value = list(value.npcs, "npcs", 100);
      }
      const rows = Array.isArray(value) ? value : [value];
      if (!rows.length || records.length + rows.length > 100) throw Error("Use 1–100 trainers per batch.");
      rows.forEach((row,i) => records.push({row, label: `${source.name} #${i+1}`}));
    } catch (e) { throw Error(`${source.name} — ${e.message}`); }
  }
  return records;
}

// A local reference must match a file. Paths are opt-in and never cause a local upload.
function imageRef(ref, auto, files, used) {
  ref = plain(ref ?? "", "Image reference", 2048);
  if (ref && (/^https:\/\//i.test(ref) || ref.includes("/"))) {
    let path;
    try { path = decodeURIComponent(ref); } catch { throw Error("Invalid encoded image path."); }
    if (/^(?!https:\/\/)(?:[a-z]+:|\/\/)/i.test(path) || /[\\<>"\u0000-\u001f]/.test(path) ||
        /(?:^|\/)\.\.?(?:\/|$)/.test(path) || !/\.(?:png|jpe?g|webp|gif)(?:\?[^#]*)?$/i.test(path))
      throw Error("Use a Foundry image path or an HTTPS image URL.");
    if (/^https:\/\//i.test(ref)) {
      const u = new URL(ref);
      if (u.username || u.password) throw Error("Image URLs cannot include credentials.");
    }
    return { path: ref, label: ref.split("?")[0] };
  }
  if (!auto && !ref) return null;
  const matches = files.filter(f => ref ? key(f.name) === key(ref) : stem(f.name.replace(/\.[^.]+$/, "")) === stem(auto));
  if (matches.length > 1) throw Error(`Ambiguous artwork for ${ref || auto}. Choose one file or give its exact filename.`);
  if (!matches.length && ref) throw Error(`Missing image “${ref}”. Select it with the artwork files.`);
  if (!matches.length) return null;
  if (!ref && used.has(matches[0])) throw Error(`An image matches more than one slot. Specify the intended filename instead of auto-matching ${auto}.`);
  validateImage(matches[0]);
  used.add(matches[0]);
  return {file: matches[0], label: matches[0].name};
}
function artwork(row, auto, files, used) {
  const portrait = imageRef(row.portrait, auto && auto + " Portrait", files, used);
  const token = imageRef(row.token, auto && auto + " Token", files, used);
  if (portrait && token && (portrait.file ?? portrait.path) === (token.file ?? token.path))
    throw Error("Choose distinct portrait and token images.");
  return {portrait, token};
}

export function parseBatch(records, files = []) {
  const seen = new Set(), used = new Set(), errors = [], people = [];
  files = Array.from(files);
  for (const { row, label } of records) {
    try {
      fields(row, ["format","name","skills","level","portrait","token","height","weight",
        "physicalDescription","background","personality","gmInfo","party","box"]);
      if ("format" in row && !["ripple-npc-v1","ripple-npc-v2"].includes(row.format)) throw Error("Unsupported NPC format.");
      const name = title(row.name, "trainer name");
      if (seen.has(key(name))) throw Error(`Duplicate trainer “${name}” in this batch.`);
      seen.add(key(name));
      const skills = row.skills === undefined ? {} : row.skills;
      if (!record(skills)) throw Error("Skills must be an object.");
      for (const [skill, value] of Object.entries(skills)) {
        if (record(value)) fields(value, ["rank","bonus"]);
        if (Array.isArray(value) || value === null) throw Error(`Invalid rank for ${skill}.`);
      }
      const profile = Object.keys(skills).length ? parseProfile({name, skills}) : {...defaultProfile(), name};
      const person = {
        profile, level: integer(row.level ?? 1, "Trainer level", 1, 100),
        images: artwork(row, name, files, used), biography: {}, details: {}, members: [],
        gmInfo: plain(row.gmInfo ?? "", "GM Info", 50000), warnings: []
      };
      for (const k of ["height","weight"]) if (row[k]) person.details[k] = title(row[k], k);
      for (const k of ["physicalDescription","background","personality"])
        person.biography[k] = paragraph(plain(row[k] ?? "", k, 50000));
      const defaults = SKILLS.length - Object.keys(skills).length;
      if (defaults) person.warnings.push(`${defaults} unlisted skill(s) default to Untrained (+0).`);
      for (const k of ["portrait","token"]) if (!person.images[k]) person.warnings.push(`No trainer ${k} supplied.`);
      const missing = Object.keys(person.biography).filter(k => !person.biography[k]);
      if (missing.length) person.warnings.push(`Blank fields — ${missing.join(", ")}.`);
      for (const group of ["party","box"]) {
        const mons = list(row[group] === undefined ? [] : row[group], group, group === "party" ? 6 : 100);
        for (const [i, mon] of mons.entries()) {
          const slot = `${group} ${i+1}`;
          fields(mon, ["species","name","level","shiny","gender","nature","portrait","token"]);
          if ("shiny" in mon && typeof mon.shiny !== "boolean") throw Error(`${slot} shiny must be true or false.`);
          const species = title(mon.species, `${slot} species`);
          const gender = mon.gender ? key(title(mon.gender, "Gender")) : "";
          if (gender && !["male","female","genderless"].includes(gender)) throw Error("Use male, female or genderless.");
          person.members.push({
            slot, boxed: group === "box", species, name: mon.name ? title(mon.name, "Nickname") : species,
            level: integer(mon.level, `${slot} level`, 1, 100), shiny: mon.shiny ?? false,
            gender, nature: mon.nature ? key(title(mon.nature, "Nature")) : "",
            images: artwork(mon, name + " " + slot, files, used)
          });
        }
      }
      people.push(person);
    } catch (e) { errors.push(`${label} — ${e.message}`); }
  }
  if (errors.length) throw Error(errors.join("\n"));
  if (!people.length) throw Error("There are no trainers to import.");
  return {people, unused: files.filter(file => !used.has(file)).map(f => f.name)};
}
