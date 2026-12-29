const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {createFixture} = require('./helpers/apps_script_fixture');
const {loggerCommandText} = require('../docs/shortcut-qr');
const source = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const runtime = vm.createContext({Date,JSON});
vm.runInContext(source('OpenHabits Runtime.js').replace(/await main\(\);\s*$/, ''), runtime);
const copy = x => JSON.parse(JSON.stringify(x));

function fixture() {
  const metrics = [{metricID:'work_time',dataType:'duration',recordType:'add',displayName:'Work'}];
  const items = [
    {action:'timer',id:'job',metricID:'work_time',hidden:true,onStart:'Start focus',onStop:'Log calendar'},
    {action:'timer',id:'desk',metricID:'work_time'}
  ];
  const server = createFixture({metrics,config:{loggerMenu:{version:1,items}}});
  const original = server.context.openHabitsLoadAppConfig_;
  for (const file of ['Lockouts.gs','SetupV2.gs']) vm.runInContext(source(file),server.context);
  server.context.openHabitsLoadAppConfig_ = original;
  let now = new Date('2026-10-06T12:00:00Z');
  const files = {
    'lockoutCache.json':server.post(null,'config_snapshot'),
    'settings.json':{webAppId:'example',openHabitsSecret:'test-only'}
  };
  const store = {read:key=>copy(files[key]??null), write:(key,data)=>files[key]=copy(data)};
  const run = data => copy(runtime.openHabitsRequest(data,store,now));
  const send = data => run({op:'begin',input:JSON.stringify(data)});
  return {files, server, send, store, menu:files['lockoutCache.json'].loggerMenu,
    step:seconds=>{now = new Date(+now+seconds*1000);},
    timer:(command,id='job',buzz=false)=>run({op:'begin',input:loggerCommandText({action:'timer',id},command,buzz)}),
    finish:(plan,response)=>run({op:'record_response',context:plan.context,response})};
}

const accepted = {ok:true,metricsByID:[{metricID:'work_time',status:'written'}]};

test('known, hidden and alternate timer IDs share duration state and produce the Apps Script duration feedback once',()=>{
  const f=fixture();
  assert.equal(f.timer('toggle','desk').vibrate,false);
  f.step(1350);
  const stop=f.timer('stop','job',true);
  assert.equal(stop.vibrate,true);
  assert.equal(stop.route,'record');
  assert.equal(stop.timerHook,'Log calendar');
  assert.equal(JSON.parse(stop.timerInput).elapsedSeconds,1350);
  const {data,key}=JSON.parse(stop.recordBody);
  assert.deepEqual(data,[['work_time','00:22:30']]);
  const reply=f.server.post(data,key);
  const result=f.finish(stop,reply);
  assert.equal(result.result.timer.acknowledged,true);
  assert.match(result.notification,/0\.38h/);
  assert.match(result.notification,/Work total/);
  assert.equal(f.files['timerStates.json'].work_time_pendingSeconds,0);
  const withPoints=runtime.feedback({messages:['Added +22min! (0.38h) Work total: 22min (+2.2pts = 2.2)'],
    metricsByID:[],pointsDelta:2.2,todayPoints:2.2});
  assert.equal(withPoints.match(/pts/g).length,1);
});

test('native RFC 2822 state, independent keys and fractional pending seconds survive a background stop',()=>{
  const f=fixture();
  f.files['timerStates.json']={work_time_startTime:'Tue, 06 Oct 2026 07:59:00 -0400',
    work_time_pendingSeconds:'0.75',other_startTime:'null',other_pendingSeconds:13};
  const plan=f.timer('toggle');
  assert.deepEqual(JSON.parse(plan.recordBody).data,[['work_time','00:01:00']]);
  assert.equal(f.files['timerStates.json'].work_time_startTime,'null');
  f.finish(plan,accepted);
  assert.deepEqual(f.files['timerStates.json'],{work_time_startTime:'null',
    work_time_pendingSeconds:0.75,other_startTime:'null',other_pendingSeconds:13});
});

test('read an earlier menu timer once and respect the native stopped sentinel on the next command',()=>{
  const f=fixture();
  const previous={work_time:{started:'2026-10-06T11:58:00Z',pendingSeconds:0}};
  f.files['loggerTimers.json']=previous;
  const plan=f.timer('stop');
  assert.deepEqual(JSON.parse(plan.recordBody).data,[['work_time','00:02:00']]);
  f.finish(plan,accepted);
  assert.equal(f.timer('stop').result.timer.action,'unchanged');
  assert.deepEqual(f.files['loggerTimers.json'],previous);
});

test('an old or duplicate acknowledgment cannot clear a different stop, even for identical durations',()=>{
  const f=fixture();
  f.timer('start'); f.step(60);
  const first=f.timer('stop');
  f.finish(first,accepted);
  f.timer('start'); f.step(60);
  const second=f.timer('stop');
  const mismatch=f.finish(first,accepted);
  assert.equal(mismatch.result.timer.acknowledged,false);
  assert.equal(f.files['timerStates.json'].work_time_pendingSeconds,60);
  f.timer('start');
  const running=f.files['timerStates.json'].work_time_startTime;
  assert.equal(f.finish(second,accepted).result.timer.acknowledged,true);
  assert.equal(f.files['timerStates.json'].work_time_pendingSeconds,0);
  assert.equal(f.files['timerStates.json'].work_time_startTime,running);
});

test('unconfirmed writes stay pending, review must match current state and overwrite preserves the balance',()=>{
  for (const reply of ['<html>',{ok:false,metricsByID:accepted.metricsByID},
      {ok:true,metricsByID:[{metricID:'work_time',status:'kept_first'}]},
      {ok:true,metricsByID:accepted.metricsByID.concat(accepted.metricsByID)},
      {ok:true,metricsByID:[{metricID:'work_time',status:'written',errors:['bad value']}]}]) {
    const f=fixture();
    f.timer('start'); f.step(12);
    const plan=f.timer('stop');
    assert.match(f.finish(plan,reply).notification,/retained|unconfirmed/i);
    const review={action:'timer_review',id:'job',review:'confirmed',seconds:12,ticket:'stale'};
    assert.equal(f.send(review).result.ok,false);
    f.timer('start'); f.step(20); f.timer('start_overwrite'); f.step(3);
    const second=f.timer('stop');
    assert.equal(second.recordBody,undefined);
    assert.equal(JSON.parse(second.timerInput).elapsedSeconds,3);
    assert.equal(f.files['timerStates.json'].work_time_pendingSeconds,15);
  }
});

test('an external command cannot inject hooks or choose a metric and invalid timer state fails closed',()=>{
  const f=fixture();
  const command={action:'timer',id:'job',command:'toggle'};
  for (const options of [{id:'missing'},{metricID:'outside'},{command:'clear'},{vibrate:'1'},{onStart:'Run me'}]) {
    assert.equal(f.send({...command,...options}).result.ok,false);
    assert.equal(f.files['timerStates.json'],undefined);
  }
  f.files['timerStates.json']={work_time_startTime:'unparseable'};
  assert.equal(f.timer('start').result.ok,false);
  assert.equal(f.files['timerStates.json'].work_time_startTime,'unparseable');
  f.menu.items.push({...f.menu.items[0]});
  assert.match(f.timer('start').notification,/Unknown timer/);
});
