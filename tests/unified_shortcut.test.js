const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createFixture} = require('./helpers/apps_script_fixture');
const src = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const runtime = vm.createContext({Date, JSON});
vm.runInContext(src('OpenHabits Runtime.js').replace(/await main\(\);\s*$/, ''), runtime);
const now = new Date('2026-10-06T12:00:00Z');
const clone = value => JSON.parse(JSON.stringify(value));
const credentials = {webAppId:'example',openHabitsSecret:'test-secret"\\'};
function device(initial = {}) {
  const files = {'settings.json':credentials,...initial};
  const store = {read:k=>clone(files[k]??null), write:(k,v)=>files[k]=clone(v)};
  const run = async data => clone(await runtime.dispatchManaged(JSON.stringify(data),store,now));
  return {files, run, start:input=>run({op:'begin',input:typeof input==='string'?input:JSON.stringify(input)}),
    finish:(op,p,response)=>run({op,context:p.context,response:typeof response==='string'?response:JSON.stringify(response)})};
}
function server() {
  const f = createFixture({metrics:[{metricID:'water',displayName:'Water',dataType:'number',recordType:'add'}],
    config:{loggerMenu:{version:1,items:[{id:'glass',action:'log',fields:[{metricID:'water',value:1}]}]}}});
  const original = f.context.openHabitsLoadAppConfig_;
  for (const file of ['Lockouts.gs','SetupV2.gs']) vm.runInContext(src(file), f.context);
  f.context.openHabitsLoadAppConfig_ = original;
  return f;
}
test('bootstrap, manual sync, local patch, feedback and direct logging use native response contracts', async()=>{
  const d=device(), f=server();
  const menu=await d.start('');
  assert.match(menu.menuURL,/^scriptable:\/\/\/run\/OpenHabits%20Logger\?request=v1%3A&tap=1/);
  const sync=await d.start({action:'sync'});
  assert.equal(JSON.parse(sync.snapshotBody).key,'config_snapshot');
  const cache=f.post(null,'config_snapshot');
  cache.lastUpdated = now.toISOString();
  cache.virtualDay.timezoneOffsetRFC2822 = runtime.offset(now);
  const saved=await d.finish('snapshot_response',sync,cache);
  assert.equal(saved.result.cacheOK,1);
  assert.equal(saved.runCalendarCleanup,false);
  assert.match(saved.notification,/Synced 1 menu/);
  const log=await d.start({action:'submit', entries:[['water',1]],vibrate:true});
  assert.equal(log.vibrate,true);
  const post=JSON.parse(log.recordBody);
  assert.equal(post.secret,credentials.openHabitsSecret);
  const reply=f.post(post.data,post.key);
  const plan=await d.finish('record_response',log,reply);
  assert.deepEqual(plan.result,reply);
  assert.equal(plan.runCalendarCleanup,true);
  assert.equal(plan.needsSnapshot,false);
  assert.equal(f.get('water'),1);
  assert.equal(d.files['lockoutCache.json'].metricState.allByID.water.value,1);
  const throttled=await d.start('fetch_new_cache');
  assert.equal(throttled.result.cacheOK,1);
  assert.equal(throttled.notification,'');
  assert.equal(throttled.needsSnapshot,false);
});
test('untrusted input can never choose a host, dispatch an internal operation or trigger an empty write',async()=>{
  const d=device();
  for(const input of [null,'<html>','[]',[['water',1],['water',1]],{op:'configure'}, {action:'log', id:'glass',secret:'x'},
      {action:'submit',entries:[['water',{}]]},{action:'timer',id:'clock',command:'play'}]){
    const p=await d.start(input);
    assert.equal(p.result.ok,false);
    assert.equal(p.url,undefined);
  }
  const log=await d.start([['note','🌄 & "\\\n']]);
  assert.deepEqual(JSON.parse(log.recordBody).data,[['note','🌄 & "\\\n']]);
  assert.equal(log.vibrate,false);
  for(const response of ['<html>',{}, {ok:false,metricsByID:[],errors:['Unavailable']}]){
    const plan=await d.finish('record_response',log,response);
    assert.equal(plan.result.ok,false);
    assert.equal(plan.runCalendarCleanup,false);
    assert.equal(plan.updateNotion,false);
    assert.equal(plan.needsSnapshot,false);
    assert.doesNotMatch(JSON.stringify(plan), /test-secret/);
  }
});
test('failed settings check leaves the previous connection intact and does not forward an old secret to another deployment',async()=>{
  const d=device();
  const blank=await d.run({op:'configure',webAppId:'another',secret:''});
  assert.equal(blank.result.ok,false);
  const req=await d.run({op:'configure',webAppId:'another',secret:'new-secret'});
  const failed=await d.finish('snapshot_response',req,'<!doctype html>');
  assert.equal(failed.result.cacheOK,0);
  assert.deepEqual(d.files['settings.json'],credentials);
  const plan=await d.finish('snapshot_response',req,server().post(null,'config_snapshot'));
  assert.equal(plan.result.cacheOK,1);
  assert.equal(d.files['settings.json'].webAppId,'another');
  assert.doesNotMatch(JSON.stringify(plan.result),/secret/);
});
test('partial batch preserves completionScope and timer acknowledgement after failed secondary refresh', async()=>{
  const d=device();
  const request=await d.start([['time','00:01:00'],['bad',0]]);
  const reply={ok:true,messages:['Added a minute'],todayPoints:5.85,pointsDelta:1.24,completionScope:{day:1},
    metricsByID:[{metricID:'time',status:'written',writeToNotion:true},{metricID:'bad',status:'error',errors:['bad value']}]};
  const plan=await d.finish('record_response',request,reply);
  assert.equal(plan.needsSnapshot,true);
  const final=await d.finish('snapshot_response',plan,'bad response');
  assert.deepEqual(final.result,reply);
  assert.deepEqual(final.recordResponse,reply);
  assert.deepEqual(JSON.parse(final.notionBody).data,[['time','00:01:00']]);
  assert.match(final.notification,/bad value/);
  assert.match(final.notification,/\+1\.2pts = 5\.9/);
  assert.match(final.notification,/Sync failed/);
  assert.equal(final.needsSnapshot,false);
  assert.equal(final.updateNotion,true);
  assert.equal(final.recordBody,undefined);
});
function generate(test, template=false) {
  return JSON.parse(execFileSync('python3',['-B','-c',
    'import json,tools.build_shortcut as b; print(json.dumps(b.workflow('+ (test?'True':'False')+(template?', "work"':'')+')))'],
    {cwd:path.join(__dirname,'..'),encoding:'utf8'}));
}
for(const testing of [false,true])test('generated native workflow has valid bindings and self-contained bootstrap, test='+testing,async()=>{
  const name=testing?'OpenHabits Test':'OpenHabits';
  const actions=generate(testing).WFWorkflowActions, known=new Set(), groups=[];
  const posts=[],renders=[];
  function check(tree){
    if(!tree||typeof tree!=='object')return;
    if(tree.OutputUUID)assert.ok(known.has(tree.OutputUUID),'missing output '+tree.OutputName);
    Object.values(tree).forEach(check);
  }
  for(const {WFWorkflowActionIdentifier:id,WFWorkflowActionParameters:p} of actions){
    check(p);
    assert(!known.has(p.UUID)); known.add(p.UUID);
    if(p.WFControlFlowMode===0)groups.push(p.GroupingIdentifier);
    if(p.WFControlFlowMode===2)assert.equal(groups.pop(),p.GroupingIdentifier);
    if(id.endsWith('downloadurl')) {
      assert.equal(p.WFHTTPMethod,'POST');
      assert.equal(p.WFHTTPBodyType,'File');
      posts.push(p.WFRequestVariable.Value.OutputName);
    }
    if(p.savedScript)assert.equal(p.savedScript.identifier,name+' Runtime');
    if(p.javaScript)renders.push(p.javaScript);
  }
  assert.deepEqual(groups,[]);
  assert.deepEqual(posts,['recordBody','snapshotBody','notionBody']);
  assert.equal(renders.length,1);
  const table = src('Repo Docs/shortcut-actions/OpenHabits.md');
  const rows = [...table.matchAll(/^\| (\d+) \|/gm)].map(match => Number(match[1]));
  assert.deepEqual(rows,actions.map((_,i)=>i+1));
  const files={},writes=[];
  const fm={bookmarkedPath:()=>'/Shortcuts',documentsDirectory:()=>'/Scripts',joinPath:(p,n)=>p+'/'+n,
    isFileDownloaded:()=>true,fileExists:p=>p in files,readString:p=>files[p],writeString:(p,v)=>{files[p]=v;writes.push(p)}};
  let output;
  const install=()=>vm.runInNewContext('(async()=>{'+renders[0]+'\n})()', {FileManager:{iCloud:()=>fm},Script:{complete(){},setShortcutOutput:v=>output=v}});
  await install();assert.equal(output.needsSetup,true);
  assert.equal(writes.length,testing?2:3);
  assert.ok(files['/Scripts/'+name+' Logger.js'].includes("const LAUNCHER = '"+name+"'"));
  assert.ok(files['/Scripts/'+name+' Runtime.js'].includes('const LOGGER_SCRIPT = "'+name+' Logger"'));
  if (testing) for (const suffix of [' Logger.js',' Runtime.js']) {
    const script = files['/Scripts/'+name+suffix];
    assert.match(script,/loggerTimersTest\.json/);
    assert.match(script,/timerStatesTest\.json/);
    assert.doesNotMatch(script,/\b(?:timerStates|loggerTimers)\.json/);
  }
  files['/Shortcuts/OpenHabits/OpenHabits Metrics/settings.json']=JSON.stringify(credentials);
  await install();assert.equal(output.needsSetup,false);
  assert.equal(writes.length,testing?2:3);
  assert.doesNotMatch(JSON.stringify(output),/secret/);
  const runtimePath='/Scripts/'+name+' Runtime.js', loggerPath='/Scripts/'+name+' Logger.js';
  files[runtimePath]='old-runtime'; files[loggerPath]='old-logger';
  const write=fm.writeString;
  fm.writeString=(p,value)=>{if(p===loggerPath && value!=='old-logger')throw Error('disk full');write(p,value);};
  await assert.rejects(install(),/disk full/);
  assert.equal(files[runtimePath],'old-runtime');assert.equal(files[loggerPath],'old-logger');
  assert.ok(Object.keys(files).some(k=>k.startsWith(runtimePath+'.')&&files[k]==='old-runtime'));
});

// Follow the actual variable bindings and control-flow markers with simulated
// device actions. This catches a valid UUID wired to the wrong output.
test('generated workflow routes setup, foreground, sync, logging and hooks without any live requests', async () => {
  const actions = generate(false).WFWorkflowActions;
  const f = server(), d = device({'settings.json':null});
  const installed = 'Calendar Alarm Engine';
  const text = value => typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
  async function run(input, flow=actions) {
    const effects = [], vars = {}, outputs = new Map(), active = [true];
    function read(token) {
      if (typeof token === 'string') return token;
      const v = token.Value || token;
      if (v.Type === 'ExtensionInput') return input;
      if (v.Type === 'Variable') return vars[v.VariableName];
      if (v.Type === 'ActionOutput') {
        assert.ok(outputs.has(v.OutputUUID),'not executed: '+v.OutputName);
        return outputs.get(v.OutputUUID);
      }
      if (v.WFDictionaryFieldValueItems) {
        return Object.fromEntries(v.WFDictionaryFieldValueItems.map(item=>[read(item.WFKey),read(item.WFValue)]));
      }
      const refs = Object.values(v.attachmentsByRange || {});
      return v.string.replace(/\ufffc/g,()=>text(read(refs.shift())));
    }
    for (const {WFWorkflowActionIdentifier:id,WFWorkflowActionParameters:p} of flow) {
      if (p.WFControlFlowMode === 2) { active.pop(); continue; }
      if (p.WFControlFlowMode === 1) {
        const taken = active.pop();
        active.push(!taken && active.at(-1));
        continue;
      }
      if (!active.at(-1)) {
        if (p.WFControlFlowMode === 0) active.push(false);
        continue;
      }
      let value;
      if (p.WFControlFlowMode === 0) {
        const left=read(p.WFInput.Variable);
        const right=p.WFConditionalActionString === undefined ? true : read(p.WFConditionalActionString);
        active.push(({4:()=>left===right,5:()=>left!==right,99:()=>left.includes(right),100:()=>!!left})[p.WFCondition]());
        continue;
      }
      switch (id.replace('is.workflow.actions.','')) {
        case 'gettext': value=read(p.WFTextActionText); break;
        case 'text.match': value=read(p.WFInput).match(new RegExp(p.WFMatchTextPattern))?.[0]; break;
        case 'dictionary': value=read(p.WFItems); break;
        case 'setvariable': vars[p.WFVariableName]=read(p.WFInput); break;
        case 'detect.dictionary': value=read(p.WFInput); break;
        case 'getvalueforkey': value=read(p.WFInput)[p.WFDictionaryKey]; break;
        case 'ask':
          effects.push('ask');
          value=p.CustomOutputName==='WebAppID'?credentials.webAppId:credentials.openHabitsSecret;
          break;
        case 'dk.simonbs.Scriptable.UnifiedRunScriptIntent':
          if (p.javaScript) {
            effects.push('install');
            value={needsSetup:!d.files['settings.json'],webAppId:credentials.webAppId};
          } else value=await d.run(JSON.parse(read(p.json)));
          break;
        case 'openurl': effects.push(read(p.WFInput)); break;
        case 'exit': return {effects};
        case 'vibrate': effects.push('vibrate'); break;
        case 'downloadurl': {
          assert.equal(read(p.WFURL),'https://script.google.com/macros/s/example/exec');
          const body=JSON.parse(read(p.WFRequestVariable));
          assert.equal(body.secret,credentials.openHabitsSecret);
          effects.push(body.key);
          if(body.key==='update_metric_notion') value={ok:true};
          else {
            if (body.key==='record_metric_iOS' && body.data[0][0]==='work_time') {
              value={ok:true,metricsByID:[{metricID:'work_time',status:'written'}]};
              break;
            }
            value=f.post(body.data,body.key);
            if(body.key==='config_snapshot') {
              value.lastUpdated=now.toISOString();
              value.virtualDay.timezoneOffsetRFC2822=runtime.offset(now);
            } else value.metricsByID[0].writeToNotion=true;
          }
          break;
        }
        case 'getmyworkflows': value=[installed,'Start focus','Stop focus']; break;
        case 'runworkflow':
          if (['OpenHabits Test','OpenHabits'].includes(read(p.WFWorkflow))) {
            const child = await run(text(read(p.WFInput)));
            effects.push(...child.effects);
            value=child.result;
            break;
          }
          if (read(p.WFWorkflow).endsWith(' focus')) {
            const details=JSON.parse(read(p.WFInput));
            effects.push(details.action+' hook');
            break;
          }
          assert.equal(read(p.WFWorkflow),installed);
          assert.ok(['water','work_time'].includes(read(p.WFInput).metricsByID[0].metricID));
          effects.push('cleanup'); break;
        case 'notification': effects.push('notice'); break;
        case 'output': return {effects,result:JSON.parse(read(p.WFOutput))};
        default: assert.fail(id);
      }
      outputs.set(p.UUID,value);
    }
    assert.fail('missing output');
  }
  const setup = await run('');
  assert.deepEqual(setup.effects,['install','scriptable:///run/OpenHabits%20Logger?request=v1%3A&tap=1']);
  const connection=await d.run({op:'configure',webAppId:credentials.webAppId,secret:credentials.openHabitsSecret});
  const snapshot=f.post(null,'config_snapshot');
  snapshot.lastUpdated=now.toISOString();
  snapshot.virtualDay.timezoneOffsetRFC2822=runtime.offset(now);
  await d.finish('snapshot_response',connection,snapshot);
  const manual=await run('');
  assert.deepEqual(manual.effects,['install','scriptable:///run/OpenHabits%20Logger?request=v1%3A&tap=1']);
  assert.deepEqual((await run('{"action":"settings"}')).effects,['install','scriptable:///run/OpenHabits%20Logger?request='+encodeURIComponent('v1:{"action":"settings"}')+'&tap=1']);
  assert.deepEqual((await run('fetch_new_cache')).effects,[]);
  const log=await run('{"action":"submit","entries":[["water",1]],"vibrate":true}');
  assert.deepEqual(log.effects.filter(v=>v!=='notice'),['vibrate','record_metric_iOS','cleanup','update_metric_notion']);
  assert.equal(log.result.metricsByID[0].value,1);
  const direct=await run('[["water",1]]');
  assert.equal(direct.result.metricsByID[0].value,2);
  assert.deepEqual(direct.effects.filter(v=>v!=='notice'),['record_metric_iOS','cleanup','update_metric_notion']);
  assert.deepEqual((await run('{"op":"configure"}')).effects,['notice']);
  assert.equal(f.get('water'),2);
  assert.deepEqual((await run('{"action":"log","id":"glass","vibrate":true}')).effects,
    ['vibrate','record_metric_iOS','cleanup','update_metric_notion']);
  assert.equal(f.get('water'),3);
  const menu=d.files['lockoutCache.json'].loggerMenu;
  menu.metrics.push({metricID:'work_time',dataType:'duration'});
  const work={id:'work', action:'timer',metricID:'work_time',onStart:'Start focus',onStop:'Stop focus',hidden:true};
  menu.items.push(work);
  for (const testing of [false,true]) {
    const wrapper=generate(testing,true).WFWorkflowActions;
    assert.equal(wrapper.length,11);
    const guide = src('Repo Docs/shortcut-actions/Toggle Timer Template.md');
    const steps = [...guide.matchAll(/^\| (\d+) \|/gm)].map(match => Number(match[1]));
    assert.deepEqual(steps,wrapper.map((_,i)=>i+1));
    assert.equal(wrapper[1].WFWorkflowActionParameters.WFTextActionText,testing?'OpenHabits Test':'OpenHabits');
    const start=await run('',wrapper);
    assert.equal(start.result.timer.action,'start');
    assert.deepEqual(start.effects,['start hook','notice']);
    assert.deepEqual((await run('start',wrapper)).effects,[]);
    assert.deepEqual((await run('start_overwrite',wrapper)).effects,['start hook','notice']);
    const state=d.files['timerStates.json'];
    state.work_time_startTime=new Date(+now-65000).toUTCString();
    const stop=await run('{"action":"timer","id":"work","command":"toggle","vibrate":true}');
    assert.deepEqual(stop.effects,['vibrate','stop hook','record_metric_iOS','cleanup','notice']);
    assert.equal(stop.result.timer.elapsedSeconds,65);
    assert.equal(stop.result.timer.acknowledged,true);
    assert.equal(d.files['timerStates.json'].work_time_pendingSeconds,0);
    assert.deepEqual((await run('stop',wrapper)).effects,[]);
    assert.deepEqual((await run('unknown',wrapper)).effects,['notice']);
  }
  work.onStart='Missing shortcut';
  assert.deepEqual((await run('{"action":"timer","id":"work","command":"start"}')).effects,['notice','notice']);
});

test('correction cleanup is scoped to the edited, confirmed completions on this tracking day', async()=>{
  const snap=server().post(null,'config_snapshot');
  snap.generatedAtISO=snap.lastUpdated=now.toISOString();
  snap.correctionClock={timezone:'America/New_York',extension:5};
  snap.virtualDay={enabled:true,dayKey:'2026-10-06',windowStartISO:'2026-10-06T09:00:00Z',
    windowEndISO:'2026-10-07T09:00:00Z',timezoneOffsetRFC2822:runtime.offset(now)};
  snap.reminderState={byID:{water:{complete:true,found:true},other:{complete:true,found:true}}};
  async function apply(operation='log',day='2026-10-06',snapshot=snap) {
    const d=device();
    const plan=await d.start({action:'correction_apply',request:{operation,day,entries:[['water',1]]},token:'t'});
    const refresh=await d.finish('record_response',plan,{ok:true,applied:true,day});
    assert.equal(refresh.runCalendarCleanup,false);
    assert.equal(refresh.needsSnapshot,true);
    const saved=await d.finish('snapshot_response',refresh,snapshot);
    assert.equal(saved.result.applied,true);
    return saved;
  }
  for(const operation of ['log','correct']) {
    const today=await apply(operation);
    assert.equal(today.runCalendarCleanup,true,JSON.stringify(today));
    assert.deepEqual(today.recordResponse.metricsByID,[{metricID:'water',found:true,complete:true}]);
    assert.equal(today.recordResponse.completionScope.windowStartISO,snap.virtualDay.windowStartISO);
  }
  assert.equal((await apply('log','2026-10-05')).runCalendarCleanup,false);
  assert.equal((await apply('remove')).runCalendarCleanup,false);
  for(const patch of [{ok:false},{generatedAtISO:'2026-10-06T11:40:00Z'},{correctionClock:null},
    {virtualDay:{...snap.virtualDay,dayKey:'2026-10-05'}},{reminderState:{byID:{water:{found:true,complete:false}}}}]){
    assert.equal((await apply('log',undefined,{...snap,...patch})).runCalendarCleanup,false);
  }
});

test('a nonvirtual correction uses the Sheet clock through the fall DST change',()=>{
  const at=new Date('2026-11-01T20:00:00Z');
  const report=runtime.correctedCompletions({generatedAtISO:at.toISOString(),correctionClock:{timezone:'America/New_York',extension:5},
    virtualDay:{enabled:false},reminderState:{byID:{water:{found:true,complete:true}}}},
    {day:'2026-11-01',ids:['water']},at);
  assert.equal(report.completionScope.windowStartISO,'2026-11-01T09:00:00.000Z');
  assert.equal(report.completionScope.windowEndISO,'2026-11-02T10:00:00.000Z');
});

test('a late keep-first timestamp is skipped without retrying, clearing or syncing that metric',async()=>{
  const f=createFixture({metrics:[
    {metricID:'actual',dataType:'timestamp',recordType:'overwrite'},
    {metricID:'deadline',dataType:'timestamp',recordType:'keep_first',timestampSettings:{writeMode:'due_by'},dates:[['tuesday','07:40']]}
  ],now:now.toISOString()});
  const existing=new Date('2026-10-06T06:45:00Z');
  f.set('deadline',existing);
  const d=device();
  const entries=[['actual'],['deadline']];
  const request=await d.start(entries);
  const response=f.post(entries,'record_metric_iOS',{timezone:'UTC'});
  assert.equal(response.ok,true);
  const skip=response.metricsByID.find(m=>m.metricID==='deadline');
  assert.equal(skip.status,'late_no_write');
  assert.equal(+f.get('deadline'),+existing);
  assert.equal(+f.get('actual'),+now);
  for(const row of response.metricsByID) row.writeToNotion=true;
  const plan=await d.finish('record_response',request,response);
  assert.doesNotMatch(plan.notification,/Check the Sheet|late_no_write|Do not repeat/);
  assert.equal(plan.runCalendarCleanup,true);
  assert.deepEqual(plan.recordResponse.metricsByID.map(r=>r.metricID),['actual']);
  assert.deepEqual(JSON.parse(plan.notionBody).data,[['actual']]);
  assert.deepEqual(plan.result,clone(response));
  const single=await d.start([['deadline']]);
  const result=await d.finish('record_response',single,{ok:true,metricsByID:[skip]});
  assert.equal(result.notification,'');
  assert.equal(result.runCalendarCleanup,false);
  assert.equal(result.updateNotion,false);
  assert.equal(result.needsSnapshot,false);
  for (const rows of [[],[skip,skip],[{...skip,errors:['invalid']}],[{...skip,found:false}]]) {
    const error=await d.finish('record_response',single,{ok:true,metricsByID:rows});
    assert.match(error.notification,/Check the Sheet/);
  }
});

test('a hidden one-tap group stays native, and any prompt sends the entire group to one form',async()=>{
  const d=device();
  const fields=[{metricID:'time'},{metricID:'done'},{metricID:'qty',value:0}];
  const menu={version:1,items:[{id:'group',action:'log',hidden:true,fields}],metrics:[
    {metricID:'time',dataType:'timestamp'},
    {metricID:'done',dataType:'number',inputMode:'completion'},
    {metricID:'qty',dataType:'number'}]};
  d.files['lockoutCache.json']={loggerMenu:menu};
  const command={action:'log',id:'group',vibrate:true};
  const auto=await d.start(command);
  assert.equal(auto.route,'record');
  assert.equal(auto.vibrate,true);
  assert.deepEqual(JSON.parse(auto.recordBody).data,[['time'],['done',1],['qty',0]]);
  delete fields[2].value;
  const prompted=await d.start(command);
  assert.equal(prompted.route,'menu');
  assert.equal(prompted.vibrate,true);
  assert.equal(prompted.recordBody,undefined);
  assert.doesNotMatch(prompted.menuURL,/vibrate|test-secret/);
});

test('a delayed sync cannot replace a newer snapshot or a confirmed local patch',async()=>{
  const f=server(),d=device();
  const first=await d.start({action:'sync'}),other=await d.start({action:'sync'});
  const a=f.post(null,'config_snapshot');
  f.setNow('2026-10-06T12:00:05Z');f.post([['water',1]]);
  const b=f.post(null,'config_snapshot');
  await d.finish('snapshot_response',other,b);
  const late=await d.finish('snapshot_response',first,a);
  assert.equal(late.result.cacheOK,0);
  assert.equal(d.files['lockoutCache.json'].metricState.allByID.water.value,1);
  const active=d.files['lockoutCache.json'];
  active.lastRecordingISO='2026-10-06T12:00:10Z';
  assert.equal((await d.finish('snapshot_response',other,b)).result.cacheOK,0);
  assert.equal(d.files['lockoutCache.json'].lastRecordingISO,active.lastRecordingISO);
});
test('carryover expiration invalidates both Locked passes and bypasses the 15 second sync throttle',()=>{
  const f=server(),d=device(),c=f.post(null,'config_snapshot');
  const end=new Date('2026-10-06T09:00:00Z');
  c.generatedAtISO=c.lastUpdated='2026-10-06T08:59:55Z';
  c.virtualDay={enabled:true,timezoneOffsetRFC2822:runtime.offset(end),windowStartISO:'2026-10-05T09:00:00Z',windowEndISO:end.toISOString()};
  c.correctionClock={timezone:'America/New_York',extension:5};
  c.config.blocks=[{type:'task_block',typeSpecific:{task_block_IDs:['water']}}];
  c.metricState.allByID.water.value=1;
  d.files['lockoutCache.json']=c;
  const s={read:k=>clone(d.files[k]||null),write:()=>assert.fail()};
  for(const enabled of [true,false]){
    c.virtualDay.enabled=enabled;
    assert.equal(JSON.parse(runtime.appOpen(s,new Date(+end-1)).cacheJSON).metricState.allByID.water.value,1);
    for(const input of [['app_open'],['app_open','task_block']])
      assert.equal(JSON.parse(runtime.dispatch(input,s,end).cacheJSON).metricState.allByID.water,undefined);
    assert.ok(runtime.prepareCache(s,end,'fetch_new_cache').url);
    assert.ok(runtime.prepareCache(s,end,{ok:true,metricsByID:[{metricID:'water',status:'written',value:1}]}).url);
  }
});
