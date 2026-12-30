const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { createFixture } = require('./helpers/apps_script_fixture');
const src = name => fs.readFileSync(path.join(__dirname, '..', name),'utf8');
const copy = x => JSON.parse(JSON.stringify(x));
const floss = {metricID:'floss', dataType:'timestamp', recordType:'keep_first',
  streaks:{streaksID:'streak'},points:{value:10,pointsID:'points',maxMultiplier:1.2,multiplierDays:5}};
const work = {metricID:'work',dataType:'duration',recordType:'add',points:{value:1,pointsID:'work_points'}};
const request = {day:'2026-10-06',time:'21:42',operation:'log',entries:[['floss']]};
function sheet(opts={}) {
  const f = createFixture({days:2,now:'2026-10-07T12:00Z',history:()=>'',metrics:[floss,work],...opts});
  const c = f.context;
  const data = new Map();
  c.CacheService = {getScriptCache:()=>({get:k=>data.get(k),put:(k,v)=>data.set(k,v),remove:k=>data.delete(k)})};
  let locked=false;
  c.LockService = {getScriptLock:()=>({waitLock:()=>{assert(!locked);locked=true;},releaseLock:()=>locked=false})};
  c.SpreadsheetApp.flush=()=>{};
  Object.assign(c.Utilities,{getUuid:randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
    computeDigest:(alg,s)=>createHash(alg).update(s).digest(),base64Encode:b=>b.toString('base64')});
  const range=f.sheet.getRange;
  f.sheet.getRange=(r,col,h=1,w=1)=>({...range(r,col,h,w),getFormulas:()=>[Array.from({length:w},(_,i)=>f.formulas.get(r+':'+(col+i))||'')]});
  f.sheet.getMaxColumns=()=>f.grid[0].length+10;
  f.sheet.insertColumnBefore=col=>f.grid.forEach(row=>row.splice(col-1,0,''));
  f.sheet.deleteColumn=col=>f.grid.forEach(row=>row.splice(col-1,1));
  vm.runInContext(src('RecordingCorrections.gs'),c);
  f.preview=(over={})=>f.post({request:{...request,...over}},'correction_preview');
  f.apply=(token,over={})=>f.post({token,request:{...request,...over}},'correction_apply');
  return f;
}
function missed() {
  const f=sheet();
  for(const col of [3,5]) {
    f.set('floss',new Date('2026-10-0'+(col+2)+'T10:00Z'),col);
    f.set('points',10,col);f.set('streak',1,col);f.set('daily',11,col);
  }
  f.set('daily',1,4);
  [11,12,23].forEach((v,i)=>f.set('cumulative',v,i+3));
  return f;
}
test('preview leaves all cells alone, then awards the missing day and later bonus exactly once',()=>{
  const f=missed();
  const before=copy(f.grid);
  const {preview,token,errors}=f.preview();
  assert.ok(preview,JSON.stringify(errors));
  assert.deepEqual(copy(f.grid),before);
  assert.equal(f.counts.writes.length,0);
  assert.equal(preview.changes[0].streakAfter,3);
  assert.ok(Math.abs(preview.pointsDelta-11.2)<1e-7);
  assert.equal(f.apply(token).applied,true);
  assert.deepEqual(f.grid[f.row('streak')-1].slice(2),[1,2,3]);
  assert.deepEqual(f.grid[f.row('daily')-1].slice(2),[11,11.4,11.8]);
  assert.deepEqual(f.grid[f.row('cumulative')-1].slice(2),[11,22.4,34.2]);
  assert.equal(f.get('floss',4).toISOString(),'2026-10-06T21:42:00.000Z');
  assert.equal(f.apply(token).ok,false);
  const remove={operation:'remove'};
  assert.equal(f.apply(f.preview(remove).token,remove).ok,true);
  assert.equal(f.get('floss',4),'');
  assert.equal(f.get('streak'),1);
  assert.equal(f.get('cumulative'),23);
});
test('current rules, drift, duplicate inputs, formulas and authentication are checked before writing',()=>{
  const f=missed();
  const p=f.preview();
  f.set('daily',21);
  assert.match(f.apply(p.token).errors[0],/changed/);
  const token=f.preview().token;
  f.config.metricSettings[0]={...floss,points:{...floss.points,value:5}};
  assert.equal(f.apply(token).ok,false);
  assert.equal(f.preview({day:'2026-10-08'}).ok,false);
  assert.equal(f.preview({day:'2026-10-04'}).ok,false);
  assert.equal(f.preview({entries:[['floss'],['floss']]}).ok,false);
  assert.equal(f.post({request},'correction_preview',{secret:'wrong'}).ok,false);
  f.formulas.set(f.row('daily')+':4','=1');
  assert.match(f.preview().errors[0],/formula/);
  assert.equal(f.counts.writes.length,0);
});
test('group edits add a duration without operating a timer and Correct replaces the daily value',()=>{
  const f=sheet();f.set('work','00:05:00',4);f.set('work_points',5,4);
  f.set('daily',5,4);f.set('cumulative',5,4);
  const group={entries:[['floss'],['work','00:10:00']]};
  const p=f.preview(group);
  assert.equal(p.preview.pointsDelta,20);
  assert.equal(f.apply(p.token,group).ok,true);
  assert.equal(f.get('work',4),'00:15:00');
  assert.equal(f.get('cumulative'),25);
  assert.match(f.preview(group).errors[0],/first value/);
  const replace={operation:'correct',entries:[['work','00:02:00']]};
  assert.equal(f.apply(f.preview(replace).token,replace).ok,true);
  assert.equal(f.get('work',4),'00:02:00');
  assert.equal(f.get('cumulative'),12);
});
test('a numeric Sheet duration previews as elapsed time and is unchanged until confirmation',()=>{
  const f=sheet();
  const numeric=(60*60+15*60)/86400;
  f.set('work',numeric,4);
  const addition={entries:[['work','00:20:00']],time:undefined};
  const p=f.preview(addition);
  assert.equal(p.preview.changes[0].previous,'01:15:00');
  assert.equal(p.preview.changes[0].value,'01:35:00');
  assert.equal(f.get('work',4),numeric);
  assert.equal(f.counts.writes.length,0);
  assert.equal(f.apply(p.token,addition).ok,true);
  assert.equal(f.get('work',4),'01:35:00');
});
test('supports missing columns and more than a week of history without individual cell reads',()=>{
  const f=sheet({days:40});
  const old=f.grid[0].slice(2);
  f.set('unrelated','keep',5);
  f.sheet.deleteColumn(4);
  const change={day:old[1].toISOString().slice(0,10)};
  const p=f.preview(change);
  assert.equal(p.preview.inserted,true);
  assert.equal(p.preview.trackingDays,40);
  assert.equal(f.get('unrelated',4),'keep');
  assert.equal(f.apply(p.token,change).ok,true);
  assert.equal(f.get('unrelated',5),'keep');
  assert.equal(f.grid[0][3].toISOString().slice(0,10),change.day);
  assert.ok(f.counts.reads.length<35);
});
test('deadline uses the actual time, including timezone, late extension and future guards',()=>{
  const f=sheet({metrics:[{...floss,dates:[['tuesday','21:00']],timestampSettings:{writeMode:'due_by'}}],
    timezone:'America/New_York',config:{lateExtensionHours:5}});
  assert.match(f.preview().errors[0],/deadline/);
  assert.match(f.preview({time:'01:00'}).errors[0],/deadline/);
  assert.match(f.preview({calendarDate:'2026-10-07',time:'01:00'}).errors[0],/deadline.*2026-10-06.*Nothing was saved/);
  assert.equal(f.counts.writes.length,0);
  assert.equal(f.preview({time:'20:59'}).ok,true);
  assert.equal(f.preview({day:'2026-10-07',time:'10:01'}).ok,false);
  const g=sheet({timezone:'America/New_York',config:{lateExtensionHours:5}});
  const late={time:'01:30'};
  assert.equal(g.apply(g.preview(late).token,late).ok,true);
  assert.equal(g.get('floss',4).toISOString(),'2026-10-07T05:30:00.000Z');
});
test('an interrupted range write rolls the preceding changes back',()=>{
  const f=missed(),before=copy(f.grid),p=f.preview();
  const range=f.sheet.getRange;
  let count=0;
  f.sheet.getRange=(...a)=>{
    const api=range(...a),set=api.setValues;
    api.setValues=values=>{if (++count===3) throw Error('Interrupted');set(values);};
    return api;
  };
  assert.equal(f.apply(p.token).ok,false);
  assert.deepEqual(copy(f.grid),before);
});
test('phone preview and confirmation use native POST and request a fresh snapshot with no live effects',async()=>{
  const f=missed(), runtime=vm.createContext({Date,JSON}), logger=vm.createContext({Date,JSON});
  vm.runInContext(src('OpenHabits Runtime.js').replace(/await main\(\);\s*$/,''),runtime);
  vm.runInContext(src('OpenHabits Logger.js').split("if (typeof Script !==")[0],logger);
  const files={'settings.json':{openHabitsSecret:'test-secret',webAppId:'example'},
    'lockoutCache.json':{loggerMenu:{version:1,metrics:[floss,work],items:[
      {id:'job',action:'timer',metricID:'work'},{id:'evening',action:'log',fields:[{metricID:'floss'}]}]},
      correctionClock:{timezone:'UTC',extension:0}}};
  let confirmed=false;
  const now=new Date('2026-10-07T12:00:00Z');
  const env={now:()=>now,store:{configured:()=>true,read:k=>files[k]},
    choose:async model=>{assert.equal(model.history.length,4);return {action:'correction',request};},
    review:async p=>{assert.equal(p.changes[0].streakAfter,3);return confirmed;},
    run:async (name,input)=>{
      assert.equal(name,'OpenHabits');
      const run=req=>copy(runtime.openHabitsRequest(req,env.store,now));
      const plan=run({op:'begin',input});
      const body=JSON.parse(plan.recordBody);
      const response=f.post(body.data,body.key);
      const reply=run({op:'record_response',response,context:plan.context});
      assert.equal(reply.needsSnapshot,body.key==='correction_apply');
      assert(!reply.runCalendarCleanup && !reply.timerHook && !reply.updateNotion);
      return JSON.stringify(reply.result);
    }};
  await logger.dispatch('',env);
  assert.equal(f.counts.writes.length,0);
  confirmed=true;
  await logger.dispatch('',env);
  assert.equal(f.get('streak'),3);
});

test('a scheduled day with a zero value counts, skipped weekend keeps the streak and invalid groups write nothing',()=>{
  const settings={...floss,dataType:'number',dates:[['friday',''],['monday','']]};
  const f=sheet({days:4,now:'2026-10-06T12:00:00Z',metrics:[settings,{metricID:'notes',dataType:'text'}]});
  f.set('floss',1,3); f.set('streak',5,3);
  const change={day:'2026-10-05',time:undefined,entries:[['floss',0],['notes','text']]};
  for(const invalid of ['=NOW()',null,{}]) {
    const p=f.preview({...change,entries:[['floss',0],['notes',invalid]]});
    assert.equal(p.ok,false);
  }
  assert.equal(f.counts.writes.length,0);
  const {token}=f.preview(change);
  assert.equal(f.apply(token,change).ok,true);
  assert.equal(f.get('streak'),6);
  assert.equal(f.get('notes',6),'text');
  assert.equal(f.get('points',6),0);
});

test('never silently chooses one of two local times or invents a skipped daylight saving hour',()=>{
  for(const [day,time] of [['2026-11-01','01:30'],['2026-03-08','02:30']]){
    const f=sheet({timezone:'America/New_York',now:day+'T18:00:00Z'});
    assert.match(f.preview({day,time}).errors[0],/ambiguous/);
    assert.equal(f.counts.writes.length,0);
  }
});

test('bound Sheet preview and confirm use the same current configuration and single-use token',()=>{
  const f=missed();
  const p=f.context.openHabitsCorrectionPreview(request);
  assert.equal(p.ok,true);
  assert.equal(f.counts.writes.length,0);
  assert.equal(f.context.openHabitsCorrectionApply(request,p.token).applied,true);
  assert.equal(f.get('streak'),3);
  assert.equal(f.context.openHabitsCorrectionApply(request,p.token).ok,false);
});

test('actual 1 AM follows carryover for the entire group and can be confirmed with the resolved day',()=>{
  const f=sheet({config:{lateExtensionHours:5},timezone:'America/New_York'});
  const input={calendarDate:'2026-10-07',day:undefined,time:'01:00',entries:[['floss'],['work','00:12:00']]};
  const p=f.preview(input);
  assert.equal(p.preview?.day,'2026-10-06',JSON.stringify(p.errors));
  assert.equal(p.preview.actual,'2026-10-07 01:00');
  assert.equal(f.counts.writes.length,0);
  assert.equal(f.apply(p.token,{...input,day:p.preview.day}).applied,true);
  assert.equal(f.get('floss',4).toISOString(),'2026-10-07T05:00:00.000Z');
  assert.equal(f.get('work',4),'00:12:00');
  assert.equal(f.get('floss',5),'');
  assert.equal(f.preview({...input,time:'05:00'}).preview.day,'2026-10-07');
  assert.equal(f.preview({...input,operation:'remove'}).ok,false);
  assert.equal(f.preview({...input,entries:[['work','00:05:00']]}).ok,false);
  assert.equal(f.preview({...input,day:'2026-10-07',calendarDate:undefined,time:'01:00'}).ok,false);
});

test('cutoff overlaps before the edit are read once per day. Ambiguous writes stay blocked',()=>{
  const f=sheet({days:4});
  f.grid[0][3]=f.grid[0][2];
  f.set('floss',new Date('2026-10-03T09:00Z'),3);
  f.set('floss',new Date('2026-10-03T10:00Z'),4);
  f.set('streak',2,3);
  f.set('floss',new Date('2026-10-05T10:00Z'),5);
  assert.equal(f.preview().ok,true);
  const p=f.preview({day:'2026-10-03',operation:'correct'});
  assert.equal(p.ok,false);
  assert.match(p.errors[0],/Two columns/);
  assert.equal(f.counts.writes.length,0);
});

test('a missing day restores the active streak through yesterday without crediting or zeroing today',()=>{
  const f=sheet({days:4,now:'2026-12-30T15:45Z',timezone:'America/New_York',config:{lateExtensionHours:5},
    metrics:[{...floss,points:{...floss.points,value:2}}]});
  for(const [col,count,points] of [[3,28,2.4],[5,1,2],[6,2,2.08]]) {
    f.set('floss',new Date('2026-12-'+(col+23)+'T20:00Z'),col);
    f.set('streak',count,col); f.set('points',points,col);
  }
  const input={day:'2026-12-27',time:'22:43'};
  const p=f.preview(input);
  assert.equal(p.ok,true,JSON.stringify(p.errors));
  const change=p.preview.changes[0];
  assert.deepEqual([change.streakBefore,change.streakAfter],[2,31]);
  assert.ok(Math.abs(p.preview.pointsDelta-3.12)<1e-8);
  assert.equal(f.counts.writes.length,0);
  assert.equal(f.apply(p.token,input).ok,true);
  assert.deepEqual(f.grid[f.row('streak')-1].slice(2),[28,29,30,31,'']);
  const erase={...input,operation:'remove'};
  const restored=f.preview(erase).preview.changes[0];
  assert.deepEqual([restored.streakBefore,restored.streakAfter],[31,2]);
});

test('pending becomes missed at carryover, even without a column for the new day',()=>{
  const f=missed();
  for (const id of ['floss','streak','points']) f.set(id,'',5);
  f.config.lateExtensionHours=5;
  f.setNow('2026-10-08T04:59:00Z');
  const before=f.preview();
  assert.equal(before.preview.changes[0].streakAfter,2);
  f.setNow('2026-10-08T05:00:00Z');
  assert.equal(f.apply(before.token).ok,false);
  assert.equal(f.preview().preview.changes[0].streakAfter,0);
  assert.equal(f.counts.writes.length,0);
});

test('erasing today returns the streak to yesterday and clears the daily streak cell',()=>{
  const f=missed();
  assert.equal(f.apply(f.preview().token).ok,true);
  const erase={day:'2026-10-07',operation:'remove',time:''};
  const p=f.preview(erase), c=p.preview.changes[0];
  assert.deepEqual([c.streakBefore,c.streakAfter],[3,2]);
  assert.equal(f.apply(p.token,erase).ok,true);
  assert.equal(f.get('streak'),'');
});

test('elapsed displays handle Date cells on the selected and later days without rewriting later durations',()=>{
  const f=sheet();
  const d=new Date('1899-12-30T01:15:00Z'), later=new Date('1899-12-31T02:30:00Z');
  f.set('work',d,4); f.set('work',later,5);
  const get=f.sheet.getRange;
  f.sheet.getRange=(...p)=>({...get(...p),getDisplayValues:()=>[['','1:15:00','26:30:00']]});
  const addition={entries:[['work','00:20:00']],time:undefined};
  const r=f.preview(addition);
  assert.equal(r.preview.changes[0].previous,'01:15:00');
  assert.equal(r.preview.changes[0].value,'01:35:00');
  assert.equal(f.get('work',4),d);
  assert.equal(f.apply(r.token,addition).applied,true);
  assert.equal(f.get('work',4),'01:35:00');
  assert.equal(f.get('work',5),later);
  assert.equal(f.get('work_points',5),1590);
});
