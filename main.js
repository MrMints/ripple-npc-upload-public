import { MODULE_ID, SKILLS, RANKS, defaultProfile, parseProfile, validateProfile, readActorProfile, assertEnvironment, prepareActor, saveActor, uploadImage } from "./core.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const picker = () => foundry.applications.apps.FilePicker.implementation ?? CONFIG.ux.FilePicker;
let app;

export class NpcUploadApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: MODULE_ID, tag: "form", classes: ["ripple-npc-upload"],
    window: { title: "A Ripple in Time — NPC Upload", resizable: true },
    position: { width: 660, height: 760 },
    form: { closeOnSubmit: false, handler: NpcUploadApp.preview },
    actions: { preview: NpcUploadApp.preview, save: NpcUploadApp.save, download: NpcUploadApp.download }
  };
  static PARTS = { main: { template: `modules/${MODULE_ID}/upload.hbs`, scrollable: [""] } };
  profile = defaultProfile();
  actorId = "";
  images = {};
  loaded = null;
  filename = "No file chosen";
  busy = false;
  previewed = false;
  message = "Choose an NPC file, or enter a name and skills below.";
  controller;
  previewFingerprint;

  async _prepareContext() {
    return {
      name: this.profile.name, busy: this.busy, canSave: this.previewed && !this.busy,
      message: this.message, filename: this.filename,
      portraitFile: this.images.portrait?.name ?? "Choose portrait image",
      tokenFile: this.images.token?.name ?? "Choose token image",
      targetLabel: this.actorId ? "Update NPC" : "Create NPC",
      actors: game.actors.filter(a => a.type === "character").sort((a,b) => a.name.localeCompare(b.name)).map(a => ({ id: a.id, name: a.name, selected: a.id === this.actorId })),
      skills: SKILLS.map(({key, label}) => ({ key, label,
        bonus: this.profile.skills[key].bonus,
        ranks: RANKS.map(r => ({ ...r, selected: r.value === this.profile.skills[key].rank })),
        roll: `${this.profile.skills[key].rank}d6${this.profile.skills[key].bonus < 0 ? " − " : " + "}${Math.abs(this.profile.skills[key].bonus)}`
      }))
    };
  }
  capture() {
    const form = this.element;
    if (!form?.elements?.npcName) return;
    this.profile.name = form.elements.npcName.value.trim();
    for (const {key} of SKILLS) this.profile.skills[key] = {
      rank: Number(form.elements[`rank-${key}`].value), bonus: form.elements[`bonus-${key}`].value
    };
  }
  invalidate() {
    this.previewed = false;
    const button = this.element.querySelector('[data-action="save"]');
    if (button) button.disabled = true;
  }
  report(error) {
    this.message = error.message;
    ui.notifications.error(error.message);
    console.error(`${MODULE_ID} |`, error);
  }
  _onRender(context, options) {
    super._onRender(context, options);
    this.controller?.abort();
    this.controller = new AbortController();
    for (const [name, key] of [["portraitFile", "portrait"], ["tokenFile", "token"]]) {
      if (!this.images[key]) continue;
      const transfer = new DataTransfer();
      transfer.items.add(this.images[key]);
      this.element.elements[name].files = transfer.files;
    }
    this.element.addEventListener("input", () => this.invalidate(), { signal: this.controller.signal });
    this.element.addEventListener("change", async event => {
      if (this.busy) return;
      const input = event.target;
      this.capture(); this.invalidate();
      try {
        if (input.name === "actorTarget") {
          this.actorId = input.value;
          const actor = this.actorId ? game.actors.get(this.actorId) : null;
          this.profile = actor ? readActorProfile(actor) : defaultProfile();
          if (this.loaded) this.profile = parseProfile(this.loaded, this.profile);
          this.images = {};
          this.message = actor ? `Review changes to ${actor.name}.` : "Review the NPC's name and skills.";
          await this.render();
        } else if (input.name === "npcFile") {
          const file = input.files[0];
          if (!file) return;
          if (file.size > 1024 * 1024) throw new Error("The NPC JSON file must be smaller than 1 MB.");
          const raw = JSON.parse(await file.text());
          const next = parseProfile(raw, this.profile);
          this.loaded = raw;
          this.profile = next;
          this.filename = file.name;
          this.message = "NPC file loaded. Review skills, then preview.";
          await this.render();
        } else if (input.name === "portraitFile" || input.name === "tokenFile") {
          this.images[input.name === "portraitFile" ? "portrait" : "token"] = input.files[0] ?? null;
        }
      } catch (error) { this.report(error); await this.render(); }
    }, { signal: this.controller.signal });
  }
  static async preview(event) {
    event?.preventDefault?.();
    if (this.busy) return;
    this.capture(); this.invalidate();
    try {
      assertEnvironment(game);
      const actor = this.actorId ? game.actors.get(this.actorId) : null;
      if (this.actorId && !actor) throw new Error("Selected actor no longer exists.");
      const result = prepareActor(this.profile, { actor, ActorClass: CONFIG.Actor.documentClass });
      this.profile = result.profile;
      this.previewFingerprint = actor ? JSON.stringify(actor.toObject()) : null;
      this.previewed = true;
      this.message = `All ${SKILLS.length} skill ranks and bonuses verified with Carbon. ${this.actorId ? "Update" : "Create"} NPC to save.`;
    } catch (error) { this.report(error); }
    await this.render();
  }
  static async save() {
    if (this.busy || !this.previewed) return;
    this.capture(); this.busy = true;
    await this.render();
    try {
      const actor = this.actorId ? game.actors.get(this.actorId) : null;
      if (this.actorId && (!actor || JSON.stringify(actor.toObject()) !== this.previewFingerprint)) throw new Error("This actor changed after preview. Preview again before updating.");
      const Picker = picker();
      const directory = game.settings.get(MODULE_ID, "imageDirectory");
      let directoryReady = false;
      const ensureDirectory = async () => {
        if (directoryReady) return;
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(directory)) throw new Error("Set an image folder name using letters, numbers, hyphens or underscores in Module Settings.");
        const root = await Picker.browse("data", "");
        const exists = root.dirs?.some(path => decodeURIComponent(path.split("?")[0]).replace(/\/$/, "").endsWith(`/${directory}`) || path === directory);
        if (!exists) {
          const created = await Picker.createDirectory("data", directory, { notify: false });
          if (created?.error || created?.status === "error") throw new Error(created.error ?? created.message ?? "Image folder creation failed.");
        }
        // Checks actual read permission before dispatching image uploads.
        await Picker.browse("data", directory);
        directoryReady = true;
      };
      const saved = await saveActor(this.profile, {
        game, ActorClass: CONFIG.Actor.documentClass, actorId: this.actorId,
        images: this.images, ensureDirectory,
        upload: (file, kind) => uploadImage(file, kind, { Picker, directory, randomID: foundry.utils.randomID })
      });
      this.actorId = saved.id;
      this.images = {};
      this.loaded = null;
      this.message = `${saved.name} saved. All skill ranks and bonuses verified.`;
      ui.notifications.info(this.message);
      saved.sheet.render(true);
    } catch (error) { this.report(error); }
    finally { this.busy = false; this.invalidate(); await this.render(); }
  }
  static download() {
    this.capture();
    try {
      const profile = validateProfile(this.profile);
      const name = profile.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-");
      const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `${name}-npc.json`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { this.report(error); }
  }
  _onClose(options) { this.controller?.abort(); super._onClose(options); }
}

function open() {
  try { assertEnvironment(game); app ??= new NpcUploadApp(); return app.render(true); }
  catch (error) { ui.notifications.error(error.message); }
}
Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "imageDirectory", { name: "NPC image folder", hint: "Uploaded portraits and tokens are stored here. Use one folder name.", scope: "world", config: true, type: String, default: "ripple-npc-images" });
  game.settings.registerMenu(MODULE_ID, "upload", { name: "NPC Upload", label: "Open NPC Upload", hint: "Upload names and skills, with separate portrait and token images.", icon: "fas fa-user-plus", type: NpcUploadApp, restricted: true });
});
Hooks.once("ready", () => {
  game.modules.get(MODULE_ID).api = { open };
});
Hooks.on("renderActorDirectory", (application, html) => addButton(html));
Hooks.on("renderAbstractSidebarTab", (application, html) => addButton(html));
function addButton(html) {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const actors = root?.id === "actors" ? root : root?.querySelector("#actors");
  if (!actors || actors.querySelector(".ripple-npc-upload-button")) return;
  const header = actors.querySelector(".directory-header");
  if (!header) return;
  const button = document.createElement("button");
  button.type = "button"; button.className = "ripple-npc-upload-button";
  button.innerHTML = '<i class="fas fa-user-plus"></i> NPC Upload';
  button.addEventListener("click", open);
  header.append(button);
}
