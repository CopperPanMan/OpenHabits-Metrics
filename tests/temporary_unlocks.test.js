const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {createFixture} = require('./helpers/apps_script_fixture');
const {loadEditor} = require('./helpers/config_editor_fixture');
const src = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const plain = x => x === undefined ? x : JSON.parse(JSON.stringify(x));
const runtime = vm.createContext({Date,JSON});
vm.runInContext(src('OpenHabits Runtime.js').replace(/await main\(\);\s*$/,''),runtime);
const now = Date.parse('2026-10-06T12:00:37.000Z');
const metrics = [
  {metricID:'counts',displayName:'Unlocks',dataType:'number',recordType:'add'},
  {metricID:'stamp',displayName:'Time',dataType:'timestamp'},
  {metricID:'why',displayName:'Reason',dataType:'text'},
  {metricID:'duration',displayName:'Duration',dataType:'duration'}
];
const quick = {id:'quick',name:'Quick Unlock',enabled:true,waitSeconds:0,accessMinutes:2,cooldownMinutes:10,
  onUnlock:{action:'log',metricID:'counts',value:1}};
const standard = {id:'standard',name:'Standard Unlock',enabled:true,waitSeconds:120,accessMinutes:10,cooldownMinutes:30,
  onUnlock:{action:'shortcut',shortcut:'Write a reason'}};
function fixture(items=[quick,standard]) {
  const f=createFixture({metrics,config:{lockouts:{blocks:[],globals:{},
    ...(items===null ? {} : {temporaryUnlocks:{version:1,items:plain(items)}})}}});
  const original=f.context.openHabitsLoadAppConfig_;
  for(const script of ['SetupV2.gs','Lockouts.gs']) vm.runInContext(src(script),f.context);
  f.context.openHabitsLoadAppConfig_=original;
  const cache=f.post(null,'config_snapshot');
  const files={'lockoutCache.json':cache};
  const store={read:key=>plain(files[key]??null),write:(key,value)=>{files[key]=plain(value);}};
  const run=(input,seconds=0)=>plain(runtime.dispatch(input,store,new Date(now+seconds*1000)));
  return {f,files,cache,run,store,menu:t=>run('unlock_menu',t),
    choose:(i=0,t=0)=>run(['begin_unlock',run('unlock_menu',t).choices[i]],t),
    open:(s=0,app='Instagram')=>run(['app_open',app],s)};
}

test('new and imported configurations default to editable unlocks and preserve existing lists',()=>{
  const ui=loadEditor();
  const defaults = [quick,standard].map(({onUnlock,...option})=>option);
  assert.deepEqual(plain(ui.getState().lockouts.temporaryUnlocks),{version:1,items:defaults});
  for (const items of [[], [{...standard,enabled:false}], [standard,quick]]) {
    const config = {lockouts:{temporaryUnlocks:{version:1,items:plain(items)}}};
    ui.setState(config);
    ui.setState(plain(ui.getState()));
    assert.deepEqual(plain(ui.getState().lockouts.temporaryUnlocks.items),items);
  }
  ui.setState({metricSettings:plain(metrics)});
  assert.deepEqual(plain(ui.getState().lockouts.temporaryUnlocks.items),defaults);
  assert.doesNotMatch(src('docs/app.js'), /Use original unlocks|Customize unlocks|delete state\.lockouts\.temporaryUnlocks/);
  const getItems=()=>ui.getState().lockouts.temporaryUnlocks.items;
  assert.deepEqual(plain(getItems().map(x=>[x.waitSeconds,x.accessMinutes,x.cooldownMinutes])),[[0,2,10],[120,10,30]]);
  getItems()[0].onUnlock=ui.unlockMetric('counts');
  assert.deepEqual(plain(getItems()[0].onUnlock),quick.onUnlock);
  ui.withHistory(()=>ui.setMetricId(ui.getState().metricSettings[0],'daily_count'));
  assert.equal(getItems()[0].onUnlock.metricID,'daily_count');
  ui.undo();
  assert.equal(getItems()[0].onUnlock.metricID,'counts');
  ui.redo();
  assert.equal(getItems()[0].onUnlock.metricID,'daily_count');
  const saved=plain(ui.getState());
  ui.setState(saved);
  assert.deepEqual(plain(getItems()),saved.lockouts.temporaryUnlocks.items);
});
test('both validators reject invalid timing, duplicate IDs, ambiguous names, missing metrics and recursive hooks',()=>{
  const ui=loadEditor();
  const {f}=fixture();
  const server=f.context.openHabitsValidateConfig_;
  assert.equal(server(f.config).ok,true);
  for (const edit of [{waitSeconds:0.5},{waitSeconds:-1},{cooldownMinutes:-1},{accessMinutes:1},
    {accessMinutes:1441},{name:' standard unlock '},{id:'standard'},{enabled:'true'},
    {onUnlock:{action:'log',metricID:'missing',value:1}},{onUnlock:{action:'log',metricID:'counts',value:'1'}},
    {onUnlock:{action:'log',metricID:'stamp',value:1}},{onUnlock:{action:'log',metricID:'duration',value:'1h'}},
    {onUnlock:{action:'log',metricID:'why',value:'=NOW()'}},{onUnlock:{action:'shortcut',shortcut:'Locked'}},
    {onUnlock:{action:'shortcut',shortcut:'   '}},{onUnlock:{action:'other'}}]) {
    const cfg=plain(f.config);
    Object.assign(cfg.lockouts.temporaryUnlocks.items[0],edit);
    ui.setState(plain(cfg));
    assert.ok(ui.validateState().some(s=>s.includes('Unlock option ')),JSON.stringify(edit));
    assert.equal(server(cfg).ok,false);
  }
});
test('instant grant, end, and per-option cooldown follow the same whole-minute boundary across apps',()=>{
  const d=fixture();
  assert.deepEqual(d.cache.config.temporaryUnlocks.items,[quick,standard]);
  assert.equal(d.f.counts.writes.length,0);
  const labels=d.menu().choices;
  assert.match(labels[0],/^Quick Unlock · Instant/);
  assert.match(d.choose().notification,/Open a protected app/);
  assert.equal(d.files['lockouts.json'].cooldowns,undefined);
  assert.equal(d.run(['app_open','task_block']).route,'evaluate');
  const granted=d.open();
  assert.equal(granted.route,'allow');
  assert.equal(granted.calendarEnd,'2026-10-06T12:02:00.000Z');
  assert.equal(granted.penalty,false);
  assert.equal(granted.unlockShortcut,'OpenHabits');
  assert.deepEqual(JSON.parse(granted.unlockInput),[['counts',1]]);
  const stored=plain(d.files['lockouts.json']);
  assert.equal(stored.unlockedUntil,granted.calendarEnd);
  assert.equal(stored.cooldowns.quick,'2026-10-06T12:12:00.000Z');
  assert.equal(d.menu(1).choices.length,0);
  d.run(['begin_unlock',labels[1]],1);
  assert.deepEqual(d.files['lockouts.json'],stored);
  const repeat=d.open(82,'YouTube');
  assert.equal(repeat.route,'allow');
  assert.equal(repeat.calendarEnd,undefined);
  assert.equal(repeat.unlockShortcut,undefined);
  assert.equal(d.open(83).route,'evaluate');
  assert.deepEqual(d.menu(83).choices,[labels[1]]);
  assert.match(d.menu(83).prompt,/Quick Unlock available/);
  d.run(['begin_unlock',labels[0]],84);
  assert.equal(d.open(85,'Safari').route,'evaluate');
  assert.deepEqual(d.menu(682).choices,[labels[1]]);
  assert.deepEqual(d.menu(683).choices,labels);
});
test('early reentry restarts a wait, a long wait has a five minute claim window, hooks run once',()=>{
  const d=fixture([{...standard,waitSeconds:600}]);
  d.choose();
  assert.equal(d.open(599).route,'block');
  assert.equal(d.files['lockouts.json'].cooldowns,undefined);
  const grant=d.open(1499);
  assert.equal(grant.unlockShortcut,'Write a reason');
  assert.equal(grant.unlockInput,'');
  assert.equal(d.open(1500).unlockShortcut,undefined);
  const expired=fixture([{...standard,waitSeconds:600}]);
  expired.choose();
  assert.equal(expired.open(901).route,'evaluate');
  assert.equal(expired.files['lockouts.json'].unlockType,'');
});
test('disabled, deleted or changed options, arbitrary labels and legacy inputs cannot claim a custom grant',()=>{
  for (const mutate of [o=>o.enabled=false,o=>o.waitSeconds=900,o=>o.onUnlock.shortcut='Different',
    (o,items)=>items.splice(0,1)]) {
    const d=fixture([standard]);
    d.choose();
    const items=d.cache.config.temporaryUnlocks.items;
    mutate(items[0],items);
    assert.equal(d.open(120).route,'evaluate');
  }
  const d=fixture([]);
  assert.equal(d.menu().choices.length,0);
  for(const cmd of [['begin_unlock','Quick Unlock'],'begin_legitimate','begin_penalty']) d.run(cmd);
  assert.equal(d.open(120).route,'evaluate');
  assert.equal(d.files['lockouts.json'],undefined);
});
test('native menu preserves configured order and all fixed metric types including timestamp-only inputs',()=>{
  for(const entry of [['stamp'],['counts',0],['duration','00:02:00'],['why','A "quote" and a newline\n']]) {
    const d=fixture([standard,{...quick,onUnlock:{action:'log',metricID:entry[0],...(entry.length===1?{}:{value:entry[1]})}}]);
    assert.match(d.menu().choices[0],/^Standard Unlock/);
    d.choose(1);
    assert.deepEqual(JSON.parse(d.open().unlockInput),[entry]);
  }
});
test('new chooser works with the original options until customization, and empty custom lists disable exceptions',()=>{
  const d=fixture(null);
  assert.equal(d.menu().choices.length,2);
  d.choose(1);
  assert.equal(d.open(30).penalty,true);
  const empty=fixture([{...quick,enabled:false}]);
  assert.deepEqual(empty.menu().choices,[]);
  assert.match(empty.menu().notification,/No temporary/);
});

test('native JSON requests lead to a single normal recording and public launcher input cannot start an unlock',async()=>{
  const d=fixture();
  const send = async raw => plain(await runtime.dispatchManaged(raw,d.store,new Date(now)));
  const menu = await send({op:'unlock_menu'});
  const command = JSON.stringify({op:'begin_unlock',choice:menu.choices[0]});
  assert.equal(menu.notification,'');
  assert.equal((await send({op:'begin',input:command})).result.ok,false);
  assert.equal(d.files['lockouts.json'],undefined);
  assert.match((await send(command)).notification,/Open a protected app/);
  const grant = await send(['app_open','Safari']);
  assert.equal(grant.unlockShortcut,'OpenHabits');
  d.files['settings.json']={webAppId:'example',openHabitsSecret:'unit-test-only'};
  const request=await send({op:'begin',input:grant.unlockInput});
  assert.equal(request.route,'record');
  assert.deepEqual(JSON.parse(request.recordBody),{
    key:'record_metric_iOS',secret:'unit-test-only',data:[['counts',1]]
  });
  assert.equal((await send(['app_open','Safari'])).unlockShortcut,undefined);
});

test('Dismiss is first only on the new chooser and can never request access or alter a pending wait',async()=>{
  const menu=(d,seconds=0)=>runtime.dispatchManaged({op:'unlock_menu',includeDismiss:'1'},d.store,new Date(now+seconds*1000));
  for(const items of [null,[quick,standard]]){
    const d=fixture(items);
    const grantable=d.menu().choices;
    assert.deepEqual(plain((await menu(d)).choices),['Dismiss',...grantable]);
    assert.equal(d.files['lockouts.json'],undefined);
    d.choose(1);
    const before=plain(d.files);
    await menu(d,3);
    await runtime.dispatchManaged({op:'begin_unlock',choice:'Dismiss'},d.store,new Date(now+4000));
    assert.deepEqual(d.files,before);
  }
  for(const d of [fixture([]),fixture([{...quick,enabled:false}])]){
    assert.deepEqual(plain((await menu(d)).choices),[]);
    assert.match((await menu(d)).notification,/No temporary/);
  }
  const d=fixture([quick]);
  d.choose(); d.open();
  assert.deepEqual(plain((await menu(d,10)).choices),[]);
  assert.deepEqual(plain((await menu(d,100)).choices),[]);
  assert.deepEqual(plain((await menu(d,683)).choices),['Dismiss',d.menu(683).choices[0]]);
});

test('the 31 Allowed actions match the readout, resolve variables in order and only offer single selection',()=>{
  const {execFileSync}=require('node:child_process');
  const actions=JSON.parse(execFileSync('python3',['-B','-c',
    'import json; from tools.build_shortcut import workflow; print(json.dumps(workflow(allowed=True)["WFWorkflowActions"]))'],
    {cwd:path.join(__dirname,'..'),encoding:'utf8'}));
  const ids = new Set(), groups = [];
  const rows = file => Array.from(src('Repo Docs/shortcut-actions/'+file+'.md').matchAll(/^\| (\d+) \| ([^|]+) \|/gm),m=>[Number(m[1]),m[2]]);
  const names = {gettext:'Text',comment:'Comment',notification:'Show Notification',getmyworkflows:'Get My Shortcuts',
    runworkflow:'Run Shortcut',exit:'Stop This Shortcut',dictionary:'Dictionary',UnifiedRunScriptIntent:'Run Script',
    'detect.dictionary':'Get Dictionary from Input',getvalueforkey:'Get Dictionary Value',choosefromlist:'Choose from List'};
  assert.equal(actions.length,31);
  const steps = actions.map(({WFWorkflowActionIdentifier:a,WFWorkflowActionParameters:p},i)=>{
    const kind = a.replace(/^is\.workflow\.actions\.|^dk\.simonbs\.Scriptable\./,'');
    for (const match of JSON.stringify(p).matchAll(/"OutputUUID":"([^"]+)"/g)) assert.ok(ids.has(match[1]));
    assert.ok(!ids.has(p.UUID));
    ids.add(p.UUID);
    if(kind==='conditional'){
      if(p.WFControlFlowMode===0) {groups.push(p.GroupingIdentifier);return [i+1,'If'];}
      assert.equal(p.WFControlFlowMode,2);
      assert.equal(groups.pop(),p.GroupingIdentifier);
      return [i+1,'End If'];
    }
    if(kind==='UnifiedRunScriptIntent'){
      assert.equal(p.savedScript.identifier,'OpenHabits Runtime');
      assert.equal(p.OpenWhenRun,false);
      assert.equal(p.ShowWhenRun,false);
      assert.equal(p.inputType,'json');
    }
    return [i+1,names[kind]];
  });
  assert.equal(groups.length,0);
  assert.deepEqual(rows('Allowed'),steps);
  const at=i=>actions[i-1].WFWorkflowActionParameters;
  assert.match(JSON.stringify(at(12)),/unlock_menu/);
  assert.equal(at(21).WFDictionaryKey,'choices');
  assert.equal(at(22).WFInput.Value.OutputUUID,at(21).UUID);
  assert.equal(at(22).WFChooseFromListActionSelectMultiple,false);
  assert.match(JSON.stringify(at(12)),/includeDismiss/);
  assert.equal(at(24).WFInput.Variable.Value.OutputUUID,at(22).UUID);
  assert.equal(at(24).WFCondition,5);
  assert.equal(at(24).WFConditionalActionString,'Dismiss');
  assert.equal(at(30).GroupingIdentifier,at(24).GroupingIdentifier);
  assert.match(JSON.stringify(at(25)),/begin_unlock/);
  assert.ok(JSON.stringify(at(25)).includes(at(22).UUID));
  // Walk the guard for each selection. The ordinary access branch is unreachable here.
  const effects = choice => {
    const effects = [], open = [true];
    for (const {WFWorkflowActionIdentifier:id,WFWorkflowActionParameters:p} of actions.slice(22)) {
      if (p.WFControlFlowMode === 0) {
        assert.equal(p.WFCondition,5);
        open.push(open.at(-1) && choice !== p.WFConditionalActionString);
      } else if (p.WFControlFlowMode === 2) open.pop();
      else if (open.at(-1)) effects.push(id.split('.').at(-1));
    }
    return effects;
  };
  assert.deepEqual(effects('Dismiss'),[]);
  assert.deepEqual(effects(''),[]);
  assert.deepEqual(effects('Quick Unlock · Instant · Up to 2 min'),
    ['dictionary','UnifiedRunScriptIntent','dictionary','getvalueforkey','notification']);
  assert.equal(rows('Locked').length,13);
  const edit=src('Repo Docs/shortcut-actions/Locked.md').split('## Full action flow')[1];
  assert.match(edit,/IF CalendarEnd has any value[\s\S]+RUN SHORTCUT: Calendar Alarm Engine\s+Input: None\s+END IF\s+GET DICTIONARY VALUE: unlockShortcut[\s\S]+RUN SHORTCUT: UnlockShortcut\s+Input: UnlockInput \(Text\)[\s\S]+RUN SHORTCUT: UnlockShortcut\s+Input: None/);
});

test('cooldown keys never use inherited properties and disabling the feature cancels pending requests',()=>{
  const d=fixture([{...quick,id:'constructor'}]);
  d.choose();
  assert.equal(d.open().route,'allow');
  assert.equal(d.menu(84).choices.length,0);
  assert.equal(d.menu(683).choices.length,1);
  const pending=fixture();
  pending.choose();
  delete pending.cache.config.temporaryUnlocks;
  assert.equal(pending.open().route,'evaluate');
  assert.equal(pending.files['lockouts.json'].unlockType,'');
  assert.equal(pending.menu().choices.length,2);
});
