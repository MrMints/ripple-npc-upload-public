import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSources, parseBatch, paragraph } from "./batch.js";
import { previewBatch, importBatch } from "./import.js";
import { checkPack } from "./notes.js";
import { MODULE_ID, SKILLS } from "./core.js";

const parse = (row, files) => parseBatch([{row,label:"Fixture"}],files).people[0];
const file = name => new File(["fixture"],name,{type:"image/png"});
const batch = JSON.parse(readFileSync(new URL("./batch-template.json", import.meta.url),"utf8"));
const legacy = {format:"ripple-npc-v1",name:"Sample",skills:{command:4}};
test("the template maps all 17 sheet labels, party slots and reserves", async()=>{
  const {people} = parseBatch(await readSources([],JSON.stringify(batch)));
  assert.equal(people.length,2);
  assert.equal(Object.keys(people[0].profile.skills).length,17);
  assert.equal(people[0].warnings.length,2);
  assert.equal(people[0].profile.skills.command.bonus,1);
  assert.equal(people[1].members[1].boxed,true);
  assert.equal(people[1].profile.skills.pokemonEd.rank,3);
});
test("accepts several v1 profiles, a BOM, empty starter skills and pasted arrays", async()=>{
  const files=[legacy,{name:"Starter",skills:{}}].map(row=>new File(["\uFEFF"+JSON.stringify(row)],row.name+".json"));
  const rows=await readSources(files,'[{"name":"Third"}]');
  assert.deepEqual(parseBatch(rows).people.map(p=>p.profile.skills.command.rank),[4,2,2]);
});
test("invalid JSON never repeats the secret text",async()=>{
  await assert.rejects(readSources([],'{"gmInfo":privateString}'),e=>e.message.includes("Invalid JSON")&&!e.message.includes("privateString"));
});
test("reject duplicate aliases, malformed values and unexpected fields",()=>{
  for (const extra of [{skills:{Willpower:2,focus:3}},{skills:{charm:7}},{skills:{guile:true}},{skills:{unknown:2}},
    {skills:{charm:{rank:2,mod:3}}},{flags:{}},{items:[]},{ownership:{default:3}},{level:0},{party:{}},{party:[{species:"Sample"}]},
    {party:[{species:"Sample",level:100,shiny:"false"}]},{party:[{species:"Sample",level:101}]},
    {party:Array(7).fill({species:"Sample",level:5})}]) assert.throws(()=>parse({...legacy,...extra}));
});
test("biography uses literal text, with a separate optional GM field",()=>{
  const p=parse({...legacy,background:"A <b> & B\nC",gmInfo:"private"});
  assert.equal(p.biography.background,"<p>A &lt;b&gt; &amp; B<br>C</p>");
  assert.equal(p.gmInfo,"private");
  assert.ok(!JSON.stringify(p.biography).includes(p.gmInfo));
  assert.equal(paragraph(""),"");
});
test("resolve portrait, token and party files separately",()=>{
  const files=["Sample - Portrait.png","Sample_TOKEN.png","custom.png","Sample - Party 1 - Token.png","unused.png"].map(file);
  const row={...legacy,party:[{species:"Sample",level:6,portrait:"custom.png"}]};
  const {people:[p],unused}=parseBatch([{row}],files);
  assert.equal(p.images.portrait.file,files[0]);
  assert.equal(p.images.token.file,files[1]);
  assert.equal(p.members[0].images.portrait.file,files[2]);
  assert.equal(p.members[0].images.token.file,files[3]);
  assert.deepEqual(unused,["unused.png"]);
});
test("reject ambiguous, missing and invalid artwork",()=>{
  assert.throws(()=>parse(legacy,[file("Sample Token.png"),file("Sample - Token.png")]),/Ambiguous/);
  assert.throws(()=>parse({...legacy,token:"absent.png"}),/Missing/);
  assert.throws(()=>parse({...legacy,token:"a.png",portrait:"a.png"},[file("a.png")]),/distinct/);
  for(const token of ["../x.png","//example.org/x.png","http://example.org/x.jpg","x/%2e%2e/a.png","x/y.svg","x\\y.png"])
    assert.throws(()=>parse({...legacy,token}));
  for(const token of ["art/my-token.webp","https://assets.forge-vtt.com/abc/NPC%20Token.png"]) assert.equal(parse({...legacy,token}).images.token.path,token);
});
test("duplicate names are rejected across files",async()=>{
  const rows=await readSources([],'[{"name":"Test  NPC"},{"name":"test npc"}]');
  assert.throws(()=>parseBatch(rows),/Duplicate/);
});
test("refuse a writable GM pack with broader readership or a locked pack",()=>{
  const good={documentName:"JournalEntry",collection:"world.ripple-npc-gm-notes",ownership:{GAMEMASTER:"OWNER",ASSISTANT:"NONE",TRUSTED:"NONE",PLAYER:"NONE"}};
  assert.equal(checkPack(good),good);
  for(const role of ["ASSISTANT","TRUSTED","PLAYER"])
    assert.throws(()=>checkPack({...good,ownership:{...good.ownership,[role]:"OBSERVER"}}));
  assert.throws(()=>checkPack({...good,locked:true}),/Unlock/);
});

function world(){
  const collection=()=>Object.assign([], {get(id){return this.find(x=>x.id===id);}});
  const game={release:{generation:13},system:{id:"ptu",version:"4.4.3"},user:{isGM:true},actors:collection(),folders:collection(),packs:new Map()};
  let seq=0;
  function store(list,doc) {
    doc.id="id"+(++seq);
    doc.delete=async()=>list.splice(list.indexOf(doc),1)[0];
    list.push(doc);
    return doc;
  }
  class ActorClass {
    constructor(data){
      Object.assign(this,structuredClone(data));
      this._source=data;
      this.system.level={current:1+(data.system.level?.milestones||0)};
      this.system.health={max:20,value:0};
      this.prepareData();
    }
    prepareData(){
      for(const {key} of SKILLS){
        const s=this.system.skills[key];
        s.value.total=s.value.value;
        s.modifier.total=s.modifier.value;
      }
    }
    async update(data){
      if("system.health.value" in data) this.system.health.value=data["system.health.value"];
      else this.flags[MODULE_ID].complete=true;
      return this;
    }
    static async create(data){return store(game.actors,new ActorClass(data));}
  }
  const FolderClass={create:async data=>store(game.folders,{...data,documentName:"Folder",_source:data})};
  return {game,ActorClass,FolderClass,maxDepth:4,checkImage:async()=>{}};
}
const preview=(ctx,people=[parse(legacy)],parent="")=>previewBatch({people},parent,ctx);
test("preview and save check GM role, destination depth and target changes",async()=>{
  const ctx=world();
  ctx.game.user.isGM=false;
  await assert.rejects(preview(ctx),/GM/);
  ctx.game.user.isGM=true;
  const plan=await preview(ctx);
  assert.equal(ctx.game.actors.length+ctx.game.folders.length,0);
  ctx.game.actors.push({type:"character",name:legacy.name});
  await assert.rejects(importBatch(plan,ctx),/already exists/);
  assert.equal(ctx.game.folders.length,0);
  const create=ctx.FolderClass.create;
  let id=null;
  for (let i=0;i<3;i++) id=(await create({type:"Actor",name:"parent",folder:id})).id;
  await assert.rejects(preview(ctx,[],id),/shallower/);
});
test("save and retry are create-only and a consumed plan cannot run again",async()=>{
  const ctx=world();
  const plan=await preview(ctx);
  assert.equal((await importBatch(plan,ctx))[0].status,"Imported");
  assert.equal(ctx.game.actors[0].system.health.value,20);
  assert.deepEqual(ctx.game.folders.map(f=>f.name),["Sample","Party","Box"]);
  await assert.rejects(importBatch(plan,ctx),/Already submitted/);
  assert.equal((await importBatch(await preview(ctx),ctx))[0].status,"Skipped");
  assert.equal(ctx.game.actors.length,1);
});
test("a failed trainer rolls back only its group",async()=>{
  const ctx=world();
  const plan=await preview(ctx,[parse(legacy),parse({...legacy,name:"Second"})]);
  const create=ctx.ActorClass.create;
  ctx.ActorClass.create=async data=>{ if(data.name==="Second") throw Error("test failure"); return create(data); };
  const result=await importBatch(plan,ctx);
  assert.deepEqual(result.map(r=>r.status),["Imported","Failed"]);
  assert.deepEqual(ctx.game.actors.map(a=>a.name),["Sample"]);
  assert.deepEqual(ctx.game.folders.map(f=>f.name),["Sample","Party","Box"]);
});
