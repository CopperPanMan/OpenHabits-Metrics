const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {loadEditor} = require('./helpers/config_editor_fixture');
const root = path.join(__dirname,'..');
const source = file => fs.readFileSync(path.join(root,file),'utf8');
const now = new Date(2026,9,6,12,0,37);
const at = seconds => new Date(+now + seconds * 1000);
const mode = {title:'Work Modes', allowsContentModifications:true};
const configured = {op:'app_open_v2',input:'',expiry:'1'};

function device({calendars=[mode], failSave=false, blocks=[{id:'plan'}]}={}) {
  const reads=[], events=[];
  class CalendarEvent {
    static async between(start,end,selected) {
      reads.push(selected.map(c=>c.title).join(','));
      return [{isAllDay:true,title:'workday',startDate:at(-100),endDate:at(100)}];
    }
    async save() {
      if (failSave) throw new Error('write denied');
      events.push(this);
    }
  }
  const api=vm.createContext({Date,CalendarEvent,Calendar:{forEvents:async()=>{
    reads.push('lookup');
    if (!calendars) throw new Error('denied');
    return calendars;
  }}});
  vm.runInContext(source('OpenHabits Runtime.js').replace(/await main\(\);\s*$/,''),api);
  const snapshot={ok:true,schemaVersion:'lockouts_cache_v1',generatedAtISO:now.toISOString(),
    lastUpdated:now.toISOString(),virtualDay:{timezoneOffsetRFC2822:api.offset(now)},
    metricState:{allByID:{}},config:{blocks,globals:{presetCalendarName:'Work Modes'},
      temporaryUnlocks:{version:1,items:[{id:'quick',enabled:true,name:'Quick',waitSeconds:0,
        accessMinutes:2,cooldownMinutes:10,onUnlock:{action:'shortcut',shortcut:'Reflect'}}]}}};
  const files={'lockoutCache.json':snapshot};
  const store={read:k=>structuredClone(files[k]??null),write:(k,v)=>files[k]=structuredClone(v)};
  const run=(r,s=0)=>api.dispatchManaged(r,store,at(s));
  const choose=async()=>run({op:'begin_unlock',choice:(await run('unlock_menu')).choices[0]});
  const sync=(background=false)=>run({op:'snapshot_response',context:JSON.stringify({background,
    state:{route:'sync',notification:''}}),response:snapshot});
  return {run,choose,sync,reads,events,files,snapshot};
}

test('portable evaluation uses the synced name, preserves task retry and ignores caller-supplied calendars',async()=>{
  const d=device();
  const result=await d.run({...configured,input:'fake',calendarName:'Other'});
  assert.equal(result.route,'evaluate');
  assert.equal(JSON.parse(result.evaluatorInput).presetOverride,'workday');
  assert.deepEqual(d.reads,['lookup','Work Modes','lookup','Work Modes']);
  await d.choose();
  assert.equal((await d.run({...configured,input:'task_block'})).route,'evaluate');
  assert.equal(d.files['lockouts.json'].unlockType,'configured_v1');
  assert.equal(d.events.length,0);
  const defaults=device({calendars:[{...mode,title:'App Lockout Settings'}]});
  delete defaults.snapshot.config.globals;
  assert.equal((await defaults.run(configured)).route,'evaluate');
  const blank=device({blocks:[],calendars:null});
  await blank.run(configured);
  await blank.sync();
  assert.deepEqual(blank.reads,[]);
});

test('only the first grant saves an expiry, using the actual minute and existing alarm contract', async()=>{
  const d=device();
  await d.choose();
  const grant=await d.run(configured);
  assert.equal(grant.runEngine,true);
  assert.equal(grant.unlockShortcut,'Reflect');
  assert.equal(grant.runUnlockShortcut,true);
  assert.equal(grant.hasUnlockInput,false);
  const event=d.events[0];
  assert.equal(event.calendar.title,mode.title);
  assert.equal(event.isAllDay,false);
  assert.equal(event.title,'Apps Unlocked');
  assert.equal(+event.startDate,+now);
  assert.equal(event.endDate.toISOString(),d.files['lockouts.json'].unlockedUntil);
  assert.equal(+event.endDate,+at(83));
  assert.deepEqual(JSON.parse(event.notes),[{alarmName:'Apps Unlocked Ends',status:'ON',
    reference:'end',offsetMin:0,silenceAlarm:true,shortcutsOnTrigger:[{name:'Calendar Alarms Actions',
      input:[JSON.stringify({action:'open',operation:'home_screen'})]}]}]);
  const again=await d.run(configured,2);
  assert.equal(again.route,'allow');
  assert.equal(again.calendarEnd,undefined);
  assert.equal(again.runEngine,false);
  assert.equal(d.events.length,1);
  for(const input of [{...configured,expiry:'0'},'app_open']){
    const local=device({calendars:null});
    await local.choose();
    assert.ok((await local.run(input)).calendarEnd);
    assert.deepEqual(local.reads,[]);
  }
});

test('foreground setup warnings preserve sync and background refresh stays free of calendar access',async()=>{
  for(const [calendars,reason] of [[[],/No calendar named/],[[mode,mode],/More than one/],
    [[{...mode,allowsContentModifications:false}],/writable calendar/],[null,/calendar access/]]){
    const d=device({calendars});
    const bg=await d.sync(true);
    assert.equal(bg.result.cacheOK,1);
    assert.deepEqual(d.reads,[]);
    const fg=await d.sync();
    assert.equal(fg.result.cacheOK,1);
    assert.match(fg.notification,reason);
    assert.match((await d.run({op:'begin',input:'{"action":"sync"}'})).notification,reason);
    await d.choose();
    const grant=await d.run(configured);
    assert.equal(grant.route,'allow');
    assert.equal(grant.runEngine,false);
    assert.match(grant.notification,reason);
    assert.equal(d.events.length,0);
  }
  const d=device({failSave:true});
  await d.choose();
  const failed=await d.run(configured);
  assert.equal(failed.runEngine,false);
  assert.match(failed.notification,/No automatic exit/);
  assert.equal(failed.unlockShortcut,'Reflect');
  assert.equal((await d.run(configured,2)).calendarEnd,undefined);
});

test('Lockout Calendar Name round trips the existing global key',()=>{
  const editor=loadEditor();
  editor.setState({lockouts:{globals:{presetCalendarName:'Work Modes'}}});
  editor.setState(JSON.parse(JSON.stringify(editor.getState())));
  assert.equal(editor.getState().lockouts.globals.presetCalendarName,'Work Modes');
  assert.match(source('docs/app.js'),/field\(lockGrid, 'Lockout Calendar Name'/);
});

const actions = name => JSON.parse(execFileSync('python3',['-B','-c',
  'import json; from tools.build_shortcut import workflow; print(json.dumps(workflow('+
    name.toLowerCase()+'=True)["WFWorkflowActions"]))'],{cwd:root,encoding:'utf8'}));
const locked=actions('Locked'), allowed=actions('Allowed');

// Follow the actual variable links and branch boundaries of both generated
// shortcuts. Native actions and Scriptable results are isolated test doubles.
function walk(flow,{input='',installed=[],opened={},evaluation={},choice='Dismiss'}={}){
  const outputs=new Map(), stack=[],calls=[],effects=[],requests=[];
  const ref=t=>t.Type==='ExtensionInput'?input:outputs.get(t.OutputUUID);
  function read(v) {
    if (v?.WFSerializationType==='WFTextTokenAttachment') return ref(v.Value);
    if (v?.WFSerializationType==='WFTextTokenString') {
      const t=v.Value;
      return t.string.replace('\uFFFC',()=>ref(Object.values(t.attachmentsByRange)[0])??'');
    }
    return v;
  }
  let active=true, last;
  for(const {WFWorkflowActionIdentifier:key,WFWorkflowActionParameters:p} of flow){
    const id=key.replace('is.workflow.actions.','').replace('dk.simonbs.Scriptable.','');
    if(id==='conditional'){
      if(p.WFControlFlowMode===0){
        const v=read(p.WFInput.Variable),test=read(p.WFConditionalActionString);
        const passed={4:test===undefined?v===true:v===test,5:v!==test,
          99:String(v).includes(test),100:Boolean(v)}[p.WFCondition];
        stack.push({parent:active,passed});
        active=active&&passed;
      }else if(p.WFControlFlowMode===1) active=stack.at(-1).parent&&!stack.at(-1).passed;
      else {active=stack.pop().parent;outputs.set(p.UUID,last);}
      continue;
    }
    if(!active)continue;
    if(id==='exit') break;
    if(id==='gettext') last=read(p.WFTextActionText);
    else if(id==='getmyworkflows') last=installed.join('\n');
    else if(id==='text.match') last=String(read(p.text)).match(new RegExp(p.WFMatchTextPattern.slice(4),'m'))?.[0];
    else if(id==='nothing') last=undefined;
    else if(id==='dictionary') last=Object.fromEntries(p.WFItems.Value.WFDictionaryFieldValueItems.map(f=>[read(f.WFKey),read(f.WFValue)]));
    else if(id==='UnifiedRunScriptIntent'){
      requests.push(read(p.text));
      last=p.savedScript.identifier==='lockouts'?evaluation:({app_open_v2:opened,unlock_menu:{
        choices:['Dismiss','Quick'],notification:''},begin_unlock:{notification:'Ready'}})[requests.at(-1).op];
    }else if(id==='detect.dictionary')last=read(p.WFInput);
    else if(id==='getvalueforkey')last=read(p.WFInput)?.[p.WFDictionaryKey]??'';
    else if(id==='choosefromlist')last=choice;
    else if(id==='runworkflow')calls.push([read(p.WFWorkflowName),read(p.WFInput)]);
    else effects.push(id);
    outputs.set(p.UUID,last);
  }
  return {calls,effects,requests};
}

const helper='OpenHabits Blocker', engine='Calendar Alarm Engine';
const installed=[helper,engine,'Start Screen Time Timer','Reflect'];
test('Mac auto-fill cannot chain the two searches or send the shortcut name as input',()=>{
  for(const flow of [locked,allowed]){
    const params=id=>flow.filter(a=>a.WFWorkflowActionIdentifier==='is.workflow.actions.'+id)
      .map(a=>a.WFWorkflowActionParameters);
    const [list]=params('getmyworkflows');
    for(const p of params('text.match')){
      assert.equal(p.text.Value.string,'\uFFFC');
      assert.deepEqual(p.text.Value.attachmentsByRange['{0, 1}'],p.WFInput.Value);
      assert.equal(p.WFInput.Value.OutputUUID,list.UUID);
      assert.equal(p.WFInput.Value.Aggrandizements[0].PropertyName,'Name');
    }
    const nothing=params('nothing').map(p=>p.UUID);
    const runs=params('runworkflow');
    assert.ok(runs.every(p=>p.WFInput?.Value.OutputUUID));
    assert.equal(nothing.length,flow===locked?3:1);
    for(const id of nothing)assert.equal(runs.filter(p=>p.WFInput.Value.OutputUUID===id).length,1);
  }
  assert.equal(walk(locked,{installed:[engine]}).requests[0].expiry,'1');
  assert.equal(walk(locked,{installed:[helper]}).requests[0].expiry,'0');
});

test('optional helper gets only the final decision, and Dismiss never calls it',()=>{
  const opened={route:'evaluate',evaluatorInput:'{}'};
  const blocked={status:'blocked',block:{type:'duration',message:'Stop'}};
  const block=walk(locked,{opened,evaluation:blocked,installed});
  assert.deepEqual(block.calls,[[helper,'block']]);
  assert.deepEqual(block.effects,['pausemusic','returntohomescreen','notification']);
  assert.deepEqual(block.requests,[{op:'app_open_v2',input:'',expiry:'1',installedShortcutNames:installed.join('\n')},'{}']);
  const absent=walk(locked,{opened,evaluation:blocked,installed:[helper+' Test',engine+' Test']});
  assert.deepEqual(absent.calls,[]);
  assert.equal(absent.requests[0].expiry,'0');
  assert.deepEqual(absent.effects,block.effects);
  const redirect={...blocked,shortcut:{name:'Take a break',input:'Go'}};
  assert.deepEqual(walk(locked,{opened,evaluation:redirect,installed}).calls,[[helper,'block'],['Take a break','Go']]);
  const task={...blocked,block:{type:'task_block'}};
  assert.deepEqual(walk(locked,{opened,evaluation:task,installed}).calls,
    [[helper,'block'],['OpenHabits','fetch_new_cache'],['Locked','task_block']]);
  assert.deepEqual(walk(locked,{opened,evaluation:task,installed,input:'task_block'}).calls,[]);
  for(const r of [opened,{route:'block'}])assert.deepEqual(walk(locked,{opened:r,installed}).calls,[[helper,'block']]);
  const pass=walk(locked,{opened,installed,evaluation:{status:'allowed',ui:{message:'Ready'}}});
  assert.deepEqual(pass.calls,[['Allowed','Ready']]);
  assert.deepEqual(walk(allowed,{installed,input:'Ready'}).calls,[[helper,'allow'],['Start Screen Time Timer',undefined]]);
  assert.deepEqual(walk(allowed,{input:'Ready'}).calls,[]);
  const cancel=walk(allowed,{installed});
  assert.deepEqual(cancel.calls,[]);
  assert.deepEqual(cancel.effects,[]);
  assert.deepEqual(cancel.requests,[{op:'unlock_menu',includeDismiss:'1'}]);
  assert.deepEqual(walk(allowed,{installed,choice:'Quick'}).calls,[]);
});

test('temporary grants call the optional helper, Engine and configured hook on their own conditions',()=>{
  const opened={route:'allow',calendarEnd:'date',runEngine:true,unlockAction:'run_with_input',unlockShortcut:'Reflect',unlockInput:'new'};
  assert.deepEqual(walk(locked,{installed,opened}).calls,[[helper,'allow'],[engine,undefined],['Reflect','new']]);
  assert.deepEqual(walk(locked,{installed,opened:{...opened,runEngine:false,unlockAction:'run',unlockInput:''}}).calls,
    [[helper,'allow'],['Reflect',undefined]]);
  assert.deepEqual(walk(locked,{installed,opened:{route:'allow'}}).calls,[[helper,'allow']]);
  assert.deepEqual(walk(locked,{opened:{route:'allow'}}).calls,[]);
});

test('portable builds have complete readouts, resolvable variables and no device-bound actions',()=>{
  for(const [name,flow] of [['Allowed',allowed],['Locked',locked]]){
    const rows=[...source('Repo Docs/shortcut-actions/'+name+'.md').matchAll(/^\| (\d+) \| ([^|]+) \|/gm)];
    assert.equal(rows.length,flow.length);
    const ids=new Set(),groups=[];
    for(const [i,step] of flow.entries()){
      const p=step.WFWorkflowActionParameters;
      assert.equal(Number(rows[i][1]),i+1);
      assert.doesNotMatch(JSON.stringify(step),/com\.jomo|ruleTemplate|ruleTitle|WFCalendar|filter\.calendarevents|addnewevent|App Lockout Settings/i);
      for(const match of JSON.stringify(p).matchAll(/"OutputUUID":"([^"]+)"/g))assert.ok(ids.has(match[1]));
      assert.ok(!ids.has(p.UUID));
      ids.add(p.UUID);
      if(p.WFControlFlowMode===0)groups.push(p.GroupingIdentifier);
      if(p.WFControlFlowMode===1)assert.equal(groups.at(-1),p.GroupingIdentifier);
      if(p.WFControlFlowMode===2)assert.equal(groups.pop(),p.GroupingIdentifier);
    }
    assert.equal(groups.length,0);
  }
});

test('one-minute access with no hook never checks or warns about an empty shortcut', async()=>{
  const d=device();
  const choice=d.snapshot.config.temporaryUnlocks.items[0];
  choice.name='1 Minute';
  choice.waitSeconds=10;
  choice.accessMinutes=2; // Whole-minute cutoff, as configured for this label.
  delete choice.onUnlock;
  await d.choose();
  const grant=await d.run(configured,11);
  assert.equal(grant.route,'allow');
  assert.equal(grant.runUnlockShortcut,false);
  assert.equal(grant.hasUnlockInput,false);
  assert.equal(grant.unlockAction,'none');
  const blank=walk(locked,{installed,opened:{...grant,runUnlockShortcut:'true',hasUnlockInput:'true',unlockShortcut:' ',unlockInput:' '}});
  assert.equal(blank.effects.filter(x=>x==='notification').length,1);
  assert.ok(blank.calls.every(([name])=>name===helper||name===engine));
  assert.equal((await d.run(configured,12)).runUnlockShortcut,false);
});

test('a named unlock requires an exact installed name, and only the first grant can warn or run',async()=>{
  for(const names of [installed,[helper,'Reflect Test'],[]]){
    const d=device();
    await d.choose();
    const action=walk(locked,{installed:names}).requests[0];
    const opened=await d.run(action,1);
    const found=names.includes('Reflect');
    assert.equal(opened.unlockAction,found?'run':'none');
    assert.equal(opened.notification.includes('Missing unlock shortcut: Reflect'),!found);
    assert.equal(walk(locked,{installed:names,opened}).calls.some(([name])=>name==='Reflect'),found);
    const reentry=await d.run(action,2);
    assert.equal(reentry.unlockAction,'none');
    assert.doesNotMatch(reentry.notification,/Missing unlock/);
    assert.ok(!JSON.stringify(d.files).includes('Reflect Test'));
  }
  const d=device();
  d.snapshot.config.temporaryUnlocks.items[0].onUnlock={action:'log',metricID:'water',value:1};
  d.snapshot.metricState.allByID.water={found:true};
  await d.choose();
  const opened=await d.run({...configured,installedShortcutNames:'Reflect\r\nOpenHabits'},1);
  assert.equal(opened.unlockAction,'run_with_input');
  assert.deepEqual(walk(locked,{installed:['OpenHabits'],opened}).calls.at(-1),['OpenHabits','[["water",1]]']);
  assert.doesNotMatch(JSON.stringify(locked),/Missing unlock shortcut|runUnlockShortcut|hasUnlockInput/);
});

test('expiry routes use the exact Calendar Alarms name and retain the existing Home Screen action',async()=>{
  for (const [installed,expected] of [
    ['Calendar Alarm Engine\nCalendar Alarms Actions\nCalendar Alarms','Calendar Alarms'],
    [['Calendar Alarms','Calendar Alarms QR Scanner'],'Calendar Alarms'],
    ['Calendar Alarms QR Scanner\r\nCalendar Alarms Actions','Calendar Alarms Actions'],
    [undefined,'Calendar Alarms Actions']
  ]) {
    const d=device();
    await d.choose();
    const result=await d.run({...configured,installedShortcutNames:installed});
    assert.equal(result.runEngine,true);
    const [action]=JSON.parse(d.events[0].notes)[0].shortcutsOnTrigger;
    assert.equal(action.name,expected);
    assert.deepEqual(JSON.parse(action.input[0]),{action:'open',operation:'home_screen'});
  }
});

test('a disabled lockout calendar warns instead of promising an automatic exit',async()=>{
  const api=vm.createContext({Date,FileManager:{iCloud:()=>({bookmarkedPath:()=>'/Shortcuts',
    joinPath:(root,path)=>root+'/'+path,fileExists:()=>true,readString:()=>JSON.stringify({disabledCalendars:[' Work Modes ']})})}});
  vm.runInContext(source('OpenHabits Runtime.js').replace(/await main\(\);\s*$/,''),api);
  assert.throws(()=>api.checkExitCalendar('Work Modes'),/Enable.*Work Modes.*automatic exits/);
  assert.doesNotThrow(()=>api.checkExitCalendar('Enabled'));
});
