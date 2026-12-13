import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { MODULE_ID, SKILLS, RANKS, defaultProfile, parseProfile, validateProfile, prepareActor, saveActor, uploadImage, readActorProfile } from "./core.js";

const nativePath = process.env.PTU_CHARACTER_SOURCE || new URL("../.reference/carbon-release/ptu/src/module/actor/character/document.js", import.meta.url);
let nativeSkills;
if (fs.existsSync(nativePath)) {
  const source = fs.readFileSync(nativePath, "utf8");
  const start = source.indexOf("for (let [key, skill] of Object.entries(system.skills))");
  const end = source.indexOf("// Prepare flat modifiers", start);
  assert.ok(start > 0 && end > start);
  const script = new vm.Script(`(function(system) { ${source.slice(start,end)} })`);
  nativeSkills = script.runInNewContext({ PTUSkills: { getRankSlug: n => RANKS.find(r => r.value === n)?.label.toLowerCase() } });
}
// Foundry document/API double. With the local Carbon source available, the
// skill calculation below executes Carbon's actual prepareDerivedData loop.
class CarbonActor {
  constructor(data) { this._source = structuredClone(data); this.id = data._id ?? "newactor"; this.type = data.type; this.prepareData(); }
  prepareSkill(key) { return this.system.skills[key]; }
  prepareData() {
    this.name = this._source.name;
    this.system = structuredClone(this._source.system ?? {});
    this.system.background ??= { adept: "blank", novice: "blank", pathetic: {} };
    this.system.modifiers ??= { skillBonus: { total: 0 } };
    this.system.skills ??= {};
    this.attributes = { skills: {} };
    for (const {key} of SKILLS) {
      const s = this.system.skills[key] ??= {value:{value:2,mod:0},modifier:{value:0,mod:0}};
      s.value.mod = Number(s.value.mod ?? 0);
      s.modifier.mod = Number(s.modifier.mod ?? 0);
      if (this.system.background.adept === key) s.value.mod += 2;
      if (this.system.background.novice === key) s.value.mod += 1;
      for (const p of Object.values(this.system.background.pathetic ?? {})) if (p === key) s.value.mod--;
      s.value.mod += this._source.testRankMods?.[key] ?? 0;
      s.modifier.mod += this._source.testBonusMods?.[key] ?? 0;
    }
    if (nativeSkills) nativeSkills.call(this, this.system);
    else for (const {key} of SKILLS) {
      const s=this.system.skills[key]; const total=s.value.value+s.value.mod;
      s.value.total=RANKS.reduce((best,r)=>Math.abs(r.value-total)<Math.abs(best-total)?r.value:best,1);
      s.modifier.total=s.modifier.value+s.modifier.mod+(this.system.modifiers.skillBonus.total??0);
    }
  }
  toObject() { return structuredClone(this._source); }
  async update(patch) {
    for (const [path,value] of Object.entries(patch)) {
      const keys=path.split("."); let target=this._source;
      for (const key of keys.slice(0,-1)) target=target[key]??={};
      target[keys.at(-1)]=structuredClone(value);
    }
    this.prepareData(); return this;
  }
  static async create(data) { const actor=new this(data); actors.push(actor); return actor; }
}
let actors=[];
const game=()=>({user:{isGM:true},system:{id:"ptu",version:"4.4.3"},release:{generation:13},actors:{get:id=>actors.find(a=>a.id===id),some:fn=>actors.some(fn)}});
const saving=(options={})=>({game:game(),ActorClass:CarbonActor,upload:async()=>null,ensureDirectory:async()=>{},...options});

test("all 17 skills use Carbon's keys, with separate rank and roll bonus",()=>{
  assert.equal(SKILLS.length,17);
  const profile=parseProfile({name:"Test NPC",skills:{"Technology Education":"Expert","Pokémon Education":{rank:"Adept",bonus:2},Intimidation:3}});
  assert.deepEqual(profile.skills.techEd,{rank:5,bonus:0});
  assert.deepEqual(profile.skills.pokemonEd,{rank:4,bonus:2});
  assert.equal(profile.skills.intimidate.rank,3);
  assert.equal(profile.skills.focus.rank,2);
});
test("invalid/missing skills, duplicate aliases, invalid rank 7 and empty bonus are rejected",()=>{
  for(const raw of [{name:"A"},{name:"A",skills:{}},{name:"A",skills:{swimming:2}},{name:"A",skills:{focus:7}},{name:"A",skills:{focus:{rank:2,bonus:""}}},{name:"A",skills:{techEd:2,"Technology Education":3}},{type:"pokemon",skills:{focus:2}}]) assert.throws(()=>parseProfile(raw));
  assert.throws(()=>validateProfile({...defaultProfile(),name:""}));
});
test("every rank survives native Carbon preparation and source round-trip",()=>{
  for(const rank of RANKS) {
    const profile=defaultProfile(); profile.name="Rank check";
    for(const {key} of SKILLS) profile.skills[key]={rank:rank.value,bonus:-2};
    const result=prepareActor(profile,{ActorClass:CarbonActor});
    const roundtrip=new CarbonActor(JSON.parse(JSON.stringify(result.data)));
    assert.deepEqual(readActorProfile(roundtrip),profile);
    assert.equal(result.data.system.skills.focus.value.mod,0);
    assert.equal(result.data.system.skills.focus.value.total,undefined);
  }
});
test("update compensates for backgrounds, effects and global bonus; preserves unrelated actor data",async()=>{
  actors=[];
  const target=new CarbonActor({_id:"existing",name:"Before",type:"character",ownership:{default:0,user:3},items:[{name:"Existing Feature"}],flags:{ptu:{notesId:"leave-alone"}},system:{notes:"Existing private notes",health:{value:17},background:{adept:"techEd",novice:"focus",pathetic:{one:"athletics"}},modifiers:{skillBonus:{total:2}}},testBonusMods:{techEd:1},prototypeToken:{texture:{src:"old-token.png"},sight:{enabled:true}}});
  actors.push(target);
  const before=target.toObject();
  const profile=parseProfile({name:"After",skills:{techEd:{rank:5,bonus:4},athletics:{rank:1,bonus:0}}},readActorProfile(target));
  await saveActor(profile,saving({actorId:target.id}));
  assert.equal(target.system.skills.techEd.value.total,5);
  assert.equal(target.system.skills.techEd.modifier.total,4);
  assert.equal(target.system.skills.athletics.value.total,1);
  assert.equal(target._source.system.skills.techEd.value.value,3);
  assert.deepEqual(target._source.items,before.items);
  assert.deepEqual(target._source.ownership,before.ownership);
  assert.deepEqual(target._source.flags,before.flags);
  assert.deepEqual(target._source.prototypeToken,before.prototypeToken);
  assert.equal(target.system.health.value,17);
  assert.equal(target.system.notes,before.system.notes);
  const reloaded=new CarbonActor(target.toObject());
  assert.deepEqual(readActorProfile(reloaded),profile);
});
test("uploaded extra content never reaches newly created actor data",async()=>{
  actors=[];
  const profile=parseProfile({name:"Clean NPC",skills:{focus:4},lore:"do not import",pages:[{name:"Lore"}],system:{notes:"do not import"},flags:{ptu:{notesId:"do-not-import"}},items:[{name:"do not import"}],ownership:{default:3}});
  const saved=await saveActor(profile,saving());
  assert.equal(saved._source.system.notes,undefined);
  assert.equal(saved._source.flags,undefined);
  assert.equal(saved._source.items,undefined);
  assert.equal(saved._source.pages,undefined);
  assert.deepEqual(saved._source.ownership,{default:0});
});
test("partial file updates preserve unlisted skills",()=>{
  const base=defaultProfile();base.name="Before";base.skills.focus={rank:6,bonus:2};
  const profile=parseProfile({name:"After",skills:{combat:4}},base);
  assert.deepEqual(profile.skills.focus,base.skills.focus);
  assert.equal(profile.skills.combat.rank,4);
});
test("native export ignores derived totals and applies its source background once",()=>{
  const profile=parseProfile({name:"Native",type:"character",system:{background:{adept:"techEd"},skills:{techEd:{value:{value:2,mod:99,total:8},modifier:{value:1,total:99}}},notes:"no"}});
  assert.deepEqual(profile.skills.techEd,{rank:4,bonus:1});
  const output=prepareActor(profile,{ActorClass:CarbonActor});
  assert.equal(new CarbonActor(output.data).system.skills.techEd.value.total,4);
});
test("a deleted update target or duplicate name cannot create another actor",async()=>{
  actors=[new CarbonActor({_id:"existing",name:"Same",type:"character",system:{}})];
  const profile=parseProfile({name:"Same",skills:{focus:2}});
  await assert.rejects(saveActor(profile,saving({actorId:"missing"})),/removed/);
  await assert.rejects(saveActor(profile,saving()),/exists/);
  assert.equal(actors.length,1);
});
test("validation and skill incompatibility fail before any image upload or actor mutation",async()=>{
  actors=[new CarbonActor({_id:"existing",name:"Modifier",type:"character",system:{},testRankMods:{focus:9}})];
  const profile=parseProfile({name:"Modified",skills:{focus:2}});
  let uploads=0;
  await assert.rejects(saveActor(profile,saving({actorId:"existing",upload:async()=>{uploads++;}})),/cannot reach/);
  assert.equal(uploads,0);assert.equal(actors[0].name,"Modifier");
  await assert.rejects(saveActor(profile,saving({game:{...game(),user:{isGM:false}}})),/GM/);
});
test("uploads use returned hosted paths and separate uniquely named files",async()=>{
  const calls=[];
  const file=new File(["png bytes"],"image.png",{type:"image/png"});
  const Picker={async upload(source,directory,file){calls.push({source,directory,name:file.name});return {path:"https://assets.example/"+file.name};}};
  let sequence=0;
  const args={Picker,directory:"ripple-npc-images",randomID:()=>String(++sequence)};
  assert.equal(await uploadImage(file,"portrait",args),"https://assets.example/portrait-1.png");
  assert.equal(await uploadImage(file,"token",args),"https://assets.example/token-2.png");
  assert.equal(calls.length,2);assert.ok(calls.every(c=>c.source==="data"));
  await assert.rejects(uploadImage(new File(["bad"],"x.svg",{type:"image/svg+xml"}),"token",args),/Choose a/);
  await assert.rejects(uploadImage(file,"token",{...args,Picker:{upload:async()=>({error:"Denied"})}}),/Denied/);
});
test("image upload failure leaves existing actor unchanged",async()=>{
  actors=[new CarbonActor({_id:"existing",name:"Original",type:"character",system:{},img:"old.png"})];
  const original=actors[0].toObject();const file=new File(["ok"],"new.png",{type:"image/png"});
  const profile=parseProfile({name:"Updated",skills:{focus:3}});
  await assert.rejects(saveActor(profile,saving({actorId:"existing",images:{portrait:file,token:file},upload:async(_,kind)=>{if(kind==="token")throw new Error("Upload failed");return "portrait.png";}})),/Upload failed/);
  assert.deepEqual(actors[0].toObject(),original);
});
test("portrait and token are assigned independently, never reused as each other",async()=>{
  actors=[];const file=new File(["ok"],"new.png",{type:"image/png"});
  const profile=parseProfile({name:"Separate",skills:{focus:3}});
  const saved=await saveActor(profile,saving({images:{portrait:file,token:file},upload:async(_,kind)=>`https://assets.example/${kind}.png`}));
  assert.equal(saved._source.img,"https://assets.example/portrait.png");
  assert.equal(saved._source.prototypeToken.texture.src,"https://assets.example/token.png");
});
test("the single editor has no journal creation or Drive network access",()=>{
  const main=fs.readFileSync(new URL("./main.js",import.meta.url),"utf8");
  assert.ok(!main.includes("JournalEntry"));assert.ok(!main.includes("fetch("));
  assert.equal(MODULE_ID,"ripple-npc-upload");
});
test("actual Carbon 4.4.3 derived skill calculation was exercised",{skip:!nativeSkills},()=>{assert.equal(typeof nativeSkills,"function");});
