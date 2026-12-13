import { MODULE_ID, SKILLS, assertEnvironment } from "./core.js";
import { readSources, parseBatch } from "./batch.js";
import { folderPath, previewBatch, importBatch, liveContext } from "./import.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const displayImage = (item, fallback) => item?.label || fallback;
const renderRow = p => ({
  name:p.profile.name, level:p.level, skip:p.skip, warnings:p.warnings,
  portrait:displayImage(p.images.portrait,"Default"), token:displayImage(p.images.token,"Default"),
  gm:!!p.gmInfo, party:p.members.filter(m => !m.boxed).length, box:p.members.filter(m => m.boxed).length,
  bio:["physicalDescription","background","personality"].filter(k => p.biography[k]).length,
  skills:SKILLS.map(({key,label}) => {
    const {rank,bonus} = p.profile.skills[key];
    return `${game.i18n.localize("SKILL."+key).startsWith("SKILL.") ? label : game.i18n.localize("SKILL."+key)} ${rank}d6${bonus ? (bonus>0 ? "+" : "") + bonus : ""}`;
  }).join(" · "),
  members:p.members.map(m => ({
    slot:m.slot, name:m.data?.name, species:m.expectedSpecies, level:m.level, shiny:m.shiny,
    build:[m.data?.system.nature.value,m.data?.system.gender,...(m.abilities??[]),...(m.moves??[])].filter(Boolean).join(" · "),
    portrait:displayImage(m.images.portrait,m.data?.img ? "System" : "Default"),
    token:displayImage(m.images.token,m.data?.prototypeToken.texture.src ? "System" : "Default")
  }))
});
export class BatchApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:"ripple-batch", tag:"form", classes:["ripple-npc-upload","ripple-batch"],
    window:{title:"NPC Batch Import", resizable:true}, position:{width:740,height:720},
    form:{closeOnSubmit:false, handler:BatchApp.preview},
    actions:{previewBatch:BatchApp.preview, importBatch:BatchApp.save, resetBatch:BatchApp.clear, openActor:BatchApp.openActor}
  };
  static PARTS = {main:{template:`modules/${MODULE_ID}/batch.hbs`}};
  files = [];
  images = [];
  pasted = "";
  parentId = "";
  message = "Choose one or more NPC files, or paste JSON below.";
  busy = false;
  plan;
  results;
  controller;
  async _prepareContext() {
    const options = game.folders.filter(f => f.type === "Actor" && !f.pack)
      .map(f => ({id:f.id, parts:folderPath(f,game)}))
      .filter(f => f.parts.length+2 <= CONST.FOLDER_MAX_DEPTH)
      .map(f => ({id:f.id, name:f.parts.join(" / "), selected:f.id===this.parentId}))
      .sort((a,b) => a.name.localeCompare(b.name));
    const pending = this.plan?.people.filter(p => !p.skip) ?? [];
    const created = this.results?.filter(r => r.id).length ?? 0;
    return { options, pasted:this.pasted, message:this.message, busy:this.busy, results:this.results, created,
      count:pending.length, total:pending.reduce((n,p)=>n+1+p.members.length,0),
      hasPreview:!!this.plan, canSave:pending.length>0 && !this.busy,
      rows:this.plan?.people.map(renderRow), unused:this.plan?.unused.join(", "),
      hasNotes:pending.some(p => p.gmInfo), path:this.plan?.path,
      sources:this.files.length, art:this.images.length,
      template:foundry.utils.getRoute(`modules/${MODULE_ID}/batch-template.json`) };
  }
  _onRender(context, options) {
    super._onRender(context, options);
    this.controller?.abort();
    this.controller = new AbortController();
    const form = this.element;
    for (const [field, files] of [["sources",this.files],["art",this.images]]) {
      if (!files.length || !form.elements[field]) continue;
      const dt = new DataTransfer();
      files.forEach(file => dt.items.add(file));
      form.elements[field].files = dt.files;
    }
    form.addEventListener("input", event => {
      if (this.busy) return;
      const el = event.target;
      if (el.name === "sources") this.files = [...el.files];
      if (el.name === "art") this.images = [...el.files];
      if (el.name === "pasted") this.pasted = el.value;
      if (el.name === "parentId") this.parentId = el.value;
      this.plan = null;
      this.results = null;
      form.querySelector("[data-action=importBatch]").disabled = true;
      form.querySelector(".rb-review")?.setAttribute("hidden","");
      this.status("Ready for preview. No changes have been made.");
    },{signal:this.controller.signal});
  }
  status(text) {
    this.message = text;
    const status = this.element?.querySelector("[role=status]");
    if (status) status.textContent = text;
  }
  async run(task) {
    if (this.busy) return;
    this.busy = true;
    this.element.querySelectorAll("button[data-action], input, select, textarea").forEach(el => {
      if (el.closest(".rb-content")) el.disabled = true;
    });
    try { assertEnvironment(game); await task(); }
    catch(e) { this.plan = null; this.status(e.message); }
    finally {
      this.busy = false;
      if (this.rendered) {
        await this.render();
        this.element.querySelector("[role=status]")?.scrollIntoView({block:"nearest"});
      }
    }
  }
  static async preview(event) {
    event?.preventDefault?.();
    await this.run(async () => {
      this.results = this.plan = null;
      this.status("Checking files…");
      const parsed = parseBatch(await readSources(this.files,this.pasted), this.images);
      this.plan = await previewBatch(parsed, this.parentId, liveContext(), name => this.status(`Preparing ${name}…`));
      this.status(this.plan.people.every(p=>p.skip) ? "All trainers already imported." : "Review the actors below. Nothing has been written yet.");
    });
  }
  static async save() {
    if (!this.plan) return;
    await this.run(async () => {
      const plan = this.plan;
      this.plan = null;
      this.results = await importBatch(plan, liveContext(), name => this.status(`Importing ${name}…`));
      const failed = this.results.filter(r => r.status === "Failed").length;
      const ok = this.results.filter(r => r.id).length;
      this.status(`${ok} imported · ${failed} failed · ${this.results.length-ok-failed} skipped.${failed ? " Review failures below. Unused uploads may remain." : ""}`);
      ui.notifications[failed ? "warn" : "info"](this.message);
      if (!failed) { this.files = []; this.images = []; this.pasted = ""; }
    });
  }
  static async clear() {
    if (this.busy) return;
    this.files = []; this.images = []; this.pasted = ""; this.results = this.plan = null;
    this.message = "Ready for another batch.";
    await this.render();
  }
  static openActor(event, target) { game.actors.get(target.dataset.id)?.sheet.render(true); }
  async close(options) {
    if (this.busy) { ui.notifications.warn("Wait for the current batch to finish."); return; }
    return super.close(options);
  }
  _onClose(options) {
    this.controller?.abort();
    this.files = []; this.images = []; this.plan = this.results = null; this.pasted = "";
    this.message = "Choose one or more NPC files, or paste JSON below.";
    super._onClose(options);
  }
}
