const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'Examples/starter-config.json'), 'utf8'));

function load() {
  const context = vm.createContext({ console, Date, JSON, Math, Number, Object, String, Array, RegExp, isFinite, isNaN });
  for (const file of ['Main.gs', 'SetupV2.gs']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  context.getAppConfig = () => config;
  return context;
}

test('starter imports without warnings and supplies every documented row', () => {
  const c = load();
  const validation = c.openHabitsValidateConfig_(config);
  assert.equal(validation.ok, true, validation.errors.join('\n'));
  assert.deepEqual(Array.from(validation.warnings), []);
  const rows = Array.from(c.openHabitsCollectRequiredRows_(config), row => row.id);
  assert.deepEqual(rows.sort(), [
    'glass_of_water', 'glass_of_water_points', 'last_drank', 'last_drank_points',
    'last_drank_streak', 'point_total_alltime', 'point_total_today', 'time_working', 'time_working_points'
  ]);
  const preparation = fs.readFileSync(path.join(root, 'Examples/starter-template.md'), 'utf8');
  for (const id of rows) assert.ok(preparation.includes('`' + id + '`'), id);
  assert.equal(config.writeToNotion, false);
  assert.deepEqual(config.lockouts.blocks, []);
});

test('starter logger inputs and point units agree with the server', () => {
  const c = load();
  for (const id of ['last_drank', 'glass_of_water', 'time_working']) {
    const metric = c.getMetricSettingById(id).setting;
    assert.ok(metric, id);
    assert.equal(c.getMultiplier_(id, 10), 1);
  }
  assert.equal(c.getMetricSettingById('last_drank').setting.recordType, 'overwrite');
  assert.equal(c.validateMetricValueForRecord_('timestamp', null).ok, true);
  assert.equal(c.getMetricSettingById('glass_of_water').setting.recordType, 'add');
  assert.equal(c.validateMetricValueForRecord_('number', 1).value, 1);
  assert.equal(c.validateMetricValueForRecord_('number', null).ok, false);
  assert.equal(c.calculatePointsDelta_('glass_of_water', 'number', 2, null, 1), 2);
  assert.equal(c.getMetricSettingById('time_working').setting.recordType, 'add');
  assert.equal(c.validateMetricValueForRecord_('duration', '00:30:00').ok, true);
  assert.equal(c.calculatePointsDelta_('time_working', 'duration', '00:30:00', null, 1), 3);
});

test('fresh starter connects a headless web app and records both demos with no manual ID', () => {
  const {createFixture}=require('./helpers/apps_script_fixture');
  const f=createFixture({metrics:config.metricSettings,days:0,config,bound:true,timezone:'America/New_York'});
  const c=f.context;
  for (const name of ['SetupV2.gs','Lockouts.gs','RecordingCorrections.gs'])
    vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),c,{filename:name});
  const rows=Array.from(c.openHabitsCollectRequiredRows_(config),r=>[r.id,r.name||r.id]);
  f.grid.splice(0,f.grid.length,['Metric ID','Metric'],...rows);
  const props=new Map([['OPENHABITS_SECRET','test-secret']]);
  const configSheet={getLastRow:()=>7,getRange:k=>({getValue:()=>({
    B2:2,B3:2,B4:'2026-10-01T12:00:00Z',B5:JSON.stringify(config)
  })[k]})};
  const container={getId:()=>'my-copy',getSheetByName:n=>n==='_OpenHabits Config'?configSheet:f.sheet};
  c.PropertiesService={getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})};
  c.CacheService={getScriptCache:()=>({get:()=>null,put(){},remove(){}})};
  c.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){}})};
  c.SpreadsheetApp.flush=()=>{};
  c.SpreadsheetApp.openById=id=>{assert.equal(id,'my-copy');return container;};
  c.SpreadsheetApp.getActiveSpreadsheet=()=>container;
  c.openHabitsRegisterBoundSheet_();
  c.SpreadsheetApp.getActiveSpreadsheet=()=>null;
  const snapshot=f.post(undefined,'config_snapshot',{clientNow:'Tue, 06 Oct 2026 08:00:00 -0400'});
  assert.equal(snapshot.ok,true);
  assert.deepEqual(snapshot.loggerMenu.items.map(x=>x.id),['water','work']);
  // First sync creates the date header on a blank copy, but no metric entries.
  assert.deepEqual(f.counts.writes.map(({row,col,nr,nc})=>[row,col,nr,nc]),[[1,3,1,1]]);
  assert.equal(f.counts.writes[0].values[0][0].toISOString(),'2026-10-06T12:00:00.000Z');
  const water=[['glass_of_water',1],['last_drank']];
  assert.equal(f.post(water).todayPoints,2);
  assert.equal(f.post(water).todayPoints,3);
  assert.equal(f.post([['time_working','00:10:00']]).todayPoints,4);
  assert.equal(f.post([['time_working','00:20:00']]).todayPoints,6);
  assert.equal(f.grid.find(r=>r[0]==='time_working').at(-1),'00:30:00');
});
