const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { loadEditor } = require('./helpers/config_editor_fixture');
const { createFixture } = require('./helpers/apps_script_fixture');
const { loggerCommandText } = require('../docs/shortcut-qr');
const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const logger = source('OpenHabits Logger.js');
const api = vm.createContext({ Date, JSON });
const runtime = vm.createContext({ Date, JSON });
vm.runInContext(source('OpenHabits Runtime.js').replace(/await main\(\);\s*$/, ''),runtime);
vm.runInContext(logger.slice(0, logger.indexOf("if (typeof Script !==")), api);
const plain = value => JSON.parse(JSON.stringify(value));
const metrics = [
  { metricID: 'floss', displayName: 'Floss', dataType: 'timestamp' },
  { metricID: 'rating', displayName: 'Day', dataType: 'number', loggerPrompt: 'Day 1–10' },
  { metricID: 'note', displayName: 'Notes', dataType: 'text' },
  { metricID: 'water', displayName: 'Water', dataType: 'number', recordType: 'add' },
  { metricID: 'done', displayName: 'Task', dataType: 'number', inputMode: 'completion' },
  { metricID: 'work_time', displayName: 'Work', dataType: 'duration', recordType: 'add' },
  { metricID: 'reading', displayName: 'Read', dataType: 'duration', recordType: 'add' }
];
const items = [
  { id: 'night', name: 'Evening', action: 'log', fields: ['floss','rating','note'].map(metricID => ({metricID})) },
  { id: 'glass', action: 'log', fields: [{metricID: 'water', value: 1}] },
  { id: 'task', action: 'log', fields: [{metricID: 'done'}] },
  { id: 'work', action: 'timer', metricID: 'work_time', onStart: 'Start focus', onStop: 'Log interval' },
  { id: 'read', action: 'timer', metricID: 'reading' },
  { id: 'health', action: 'shortcut', shortcut: 'Log Weight', input: 'lb' }
];

function setup(menu, settings = metrics, options = {}) {
  const f = createFixture({...options, metrics:settings, config: menu ? {loggerMenu: menu} : {}});
  const original = f.context.openHabitsLoadAppConfig_;
  for (const file of ['Lockouts.gs','SetupV2.gs']) vm.runInContext(source(file), f.context);
  f.context.openHabitsLoadAppConfig_ = original;
  return f;
}

test('legacy config and snapshot unchanged, optional snapshot validated and stripped of unrelated fields', () => {
  const legacy = setup();
  const enhanced = setup({version: 1, items: plain(items), secret: 'omit'});
  enhanced.config.loggerMenu.items[1].extra = 'omit';
  const first = legacy.post(null, 'config_snapshot');
  const {loggerMenu, ...rest} = enhanced.post(null, 'config_snapshot');
  assert.deepEqual(first, rest);
  assert.deepEqual(loggerMenu.items, items);
  assert.equal(loggerMenu.completedLast, false);
  assert.equal(loggerMenu.metrics[1].prompt, 'Day 1–10');
  assert.doesNotMatch(JSON.stringify(loggerMenu), /omit|scriptProperties|notion/);
  assert.deepEqual(enhanced.counts.writes, []);
  assert.equal(enhanced.context.openHabitsValidateConfig_(enhanced.config).ok, true);
  for (const invalid of [
    { ...items[0], id: 'work' }, { ...items[0], fields: [{metricID:'floss', value:1}] },
    { ...items[0], fields: [{metricID:'missing'}] }, { ...items[0], fields: [{metricID:'note'}, {metricID:'note'}] },
    { ...items[0], fields: [{metricID:'water', value:'2'}] }, { ...items[3], metricID:'rating' },
    { ...items[3], onStop:'OpenHabits' }, { ...items[5], shortcut:'' }
  ]) {
    enhanced.config.loggerMenu.items = [invalid, items[3]];
    assert.equal(enhanced.context.openHabitsValidateConfig_(enhanced.config).ok, false);
    assert.deepEqual(enhanced.post(null, 'config_snapshot'), first);
  }
});

test('editor creates menu once, preserves independent references and stable IDs through moves, renames, undo and deletion', () => {
  const e = loadEditor();
  e.setState({metricSettings: plain(metrics)});
  const cfg = () => e.getState();
  assert.equal(cfg().loggerMenu, undefined);
  e.withHistory(e.enableLogger);
  const rows = () => cfg().loggerMenu.items;
  assert.deepEqual(Array.from(rows(), i => i.id), metrics.map(m => m.metricID));
  assert.equal(rows()[5].action, 'timer');
  e.withHistory(() => rows().push(plain(items[0])));
  const rating = cfg().metricSettings[1];
  for (const id of ['', 'water', 'score']) e.setMetricId(rating, id);
  assert.equal(rows()[1].id, 'rating');
  assert.equal(rows()[1].fields[0].metricID, 'score');
  assert.equal(rows()[3].fields[0].metricID, 'water');
  assert.equal(rows().at(-1).fields[1].metricID, 'score');
  e.withHistory(() => e.dropEntry('logger', {key:e.itemUiKey(rows().at(-1))},
    {kind:'item', key:e.itemUiKey(rows()[0]), after:false}));
  assert.equal(rows()[0].id, 'night');
  e.withHistory(() => rows().splice(0,1));
  assert.equal(cfg().metricSettings.length, metrics.length);
  e.undo();
  assert.equal(rows()[0].id, 'night');
  assert.deepEqual(Array.from(e.validateState()), []);
  rows()[0].fields[0].metricID = 'missing';
  assert.match(e.validateState().join(), /Logger item/);
  assert.throws(() => e.setState({loggerMenu:{version: 2}}), /Logger Menu/);
});

test('new default logger goes from editor to snapshot to a Sheet write, with no generated shortcut', async () => {
  const editor = loadEditor();
  editor.setState({metricSettings: []});
  editor.enableLogger();
  const cfg = editor.getState();
  const added = editor.metricFromRecipe('completion');
  cfg.metricSettings.push(added);
  editor.setMetricId(added, 'done');
  editor.loggerDefault(added);
  const f = setup(plain(cfg.loggerMenu));
  const cache = f.post(null, 'config_snapshot');
  const env = phone();
  env.files['lockoutCache.json'] = cache;
  env.run = async (name, input) => {
    assert.equal(name, 'OpenHabits');
    return JSON.stringify(f.post(JSON.parse(input)));
  };
  await api.dispatch({action:'log', id:'done'}, env);
  assert.equal(f.get('done'), 1);
  assert.equal(f.post(null, 'config_snapshot').reminderState.byID.done.complete, true);
});

function phone() {
  const calls = [], writes = [];
  let now = new Date('2026-12-02T16:00:00Z');
  const cache = setup({version: 1, items}).post(null, 'config_snapshot');
  cache.lastUpdated = cache.generatedAtISO = now.toISOString();
  cache.virtualDay.timezoneOffsetRFC2822 = '';
  const files = {'lockoutCache.json':cache, 'timerStates.json':{private:42}, 'settings.json':{webAppId:'test',openHabitsSecret:'fixture'}};
  const effects = [];
  const post = entries => ({ok:true,metricsByID:entries.map(([metricID])=>({metricID,status:'written'}))});
  return {
    calls, writes, files, cache, effects, post, now: () => now,
    advance(seconds) { now = new Date(+now + seconds * 1000); },
    store: {
      read: file => files[file] ? plain(files[file]) : null,
      write(file, value) { writes.push(file); files[file] = plain(value); },
      configured: () => true, preview: () => null
    },
    choose: () => { throw Error('Unexpected menu'); },
    async run(name, input) {
      calls.push([name,input]);
      if (name === 'OpenHabits' && input && input !== 'fetch_new_cache') {
        const data = JSON.parse(input);
        if (data.action === 'settings') return;
        if (['timer','timer_review'].includes(data.action)) {
          let plan = runtime.openHabitsRequest({op:'begin',input},this.store,now);
          if (plan.timerHook) effects.push([plan.timerHook,plan.timerInput]);
          if (plan.route === 'record') {
            const entries = JSON.parse(plan.recordBody).data;
            effects.push(['record',JSON.stringify(entries)]);
            plan = runtime.openHabitsRequest({op:'record_response', context:plan.context,response:this.post(entries)},this.store,now);
          }
          return JSON.stringify(plan.result);
        }
        return JSON.stringify({ok:true, metricsByID: (data.entries instanceof Array ? data.entries : data)
          .map(([metricID]) => ({metricID, status:'written'}))});
      }
    }
  };
}

test('editor commands still reach the synced item after it is renamed and moved', async () => {
  const p = phone();
  const editor = loadEditor();
  editor.setState({metricSettings: plain(metrics), loggerMenu: {version: 1, items: plain(items)}});
  const targets = editor.loggerMenuSummary();
  const input = (id, command) => loggerCommandText(targets.find(item => item.id === id), command);
  const night = input('night'), toggle = input('read', 'toggle'), weight = input('health');
  p.cache.loggerMenu.items[0].name = 'Renamed group';
  p.cache.loggerMenu.items.reverse();
  p.choose = (_, row) => {
    assert.equal(row.item.id, 'night');
    return {id: row.item.id, answers: {rating: '8', note: 'Good day'}};
  };
  await api.dispatch(night, p);
  await api.dispatch(toggle, p);
  p.advance(75);
  await api.dispatch(toggle, p);
  await api.dispatch(weight, p);
  assert.deepEqual(p.calls, [
    ['OpenHabits', '[["floss"],["rating",8],["note","Good day"]]'],
    ['OpenHabits', toggle], ['OpenHabits', toggle],
    ['Log Weight', 'lb']
  ]);
  assert.deepEqual(p.effects,[['record','[["reading","00:01:15"]]']]);
});

test('fresh completion requires every non-additive field, stable ordering, no ranking, no stale badges', () => {
  const p = phone();
  const byID = p.cache.reminderState.byID;
  for (const id of ['floss','done','work_time','water']) byID[id].complete = true;
  const list = () => Array.from(api.readModel(p).items, r => r.item.id + (r.complete ? '*' : ''));
  assert.deepEqual(list(), ['night','glass','task*','work','read','health']);
  byID.rating.complete = true;
  assert.equal(list()[0], 'night');
  byID.note.complete = true;
  assert.deepEqual(list(), ['night*','glass','task*','work','read','health']);
  p.cache.loggerMenu.completedLast = true;
  assert.deepEqual(list(), ['glass','work','read','health','night*','task*']);
  byID.floss.complete = false;
  byID.rating.complete = true;
  assert.deepEqual(list(), ['night','glass','work','read','health','task*']);
  p.advance(6*3600);
  assert.deepEqual(list(), items.map(i => i.id));
});

test('Floss check-in cancels cleanly and sends one escaped batch after a pause', async () => {
  const p = phone();
  p.choose = () => null;
  await api.dispatch('',p);
  assert.deepEqual(p.calls, []);
  const note = 'A "quote", \\ and\nanother line 🪥';
  p.choose = (_,row) => {
    assert.deepEqual(Array.from(row.prompts, x => x.name), ['Day 1–10','Notes']);
    p.advance(120);
    return {id:row.item.id, answers:{rating:'0',note}};
  };
  await api.dispatch('{"action":"log","id":"night"}', p);
  assert.deepEqual(p.calls, [['OpenHabits', JSON.stringify([['floss'],['rating',0],['note',note]])]]);
  assert.deepEqual(p.writes, []);
});

test('direct calls bypass menu, custom shortcut owns its recording, invalid inputs fail before side effects', async () => {
  const p = phone();
  for (const data of ['null','{}','[','[]','[["floss",1]]','[["note",3]]','[["water","1"]]',
    '[["reading","3m"]]','[["floss"],["absent"]]','[["rating",1],["rating",2]]',
    {action:'log',id:'work'}, {action:'timer',id:'work',command:'begin'}, {action:'settings',id:'extra'},
    {action:'shortcut',id:'Unknown'}]) await assert.rejects(api.dispatch(data,p));
  assert.deepEqual(p.calls, []);
  assert.deepEqual(p.writes, []);
  await api.dispatch([['rating',8.5]],p);
  await api.dispatch({action:'log',id:'glass'},p);
  await api.dispatch({action:'shortcut',id:'health'},p);
  await api.dispatch({action:'settings'},p);
  assert.deepEqual(p.calls, [
    ['OpenHabits','[["rating",8.5]]'], ['OpenHabits','[["water",1]]'], ['Log Weight','lb'], ['OpenHabits','{"action":"settings"}']
  ]);
});

test('missing or stale sync does not claim success and a published menu supersedes the preview', async () => {
  const p = phone();
  const menu = p.cache.loggerMenu;
  delete p.cache.loggerMenu;
  p.store.preview = () => menu;
  assert.equal(api.readModel(p).preview,true);
  await assert.rejects(api.dispatch({action:'sync'},p),/No new snapshot/);
  p.run = async (name, input) => {
    assert.equal(name,'OpenHabits');
    assert.equal(input,'fetch_new_cache');
    p.cache.generatedAtISO = new Date(+p.now()+1000).toISOString();
    p.cache.loggerMenu = {...menu, items:[]};
  };
  assert.equal(await api.dispatch({action:'sync'},p),'Synced 0 menu items.');
  assert.equal(api.readModel(p).preview,false);
});

test('partial success and missing replies never replay additive entries', async () => {
  const p = phone();
  let count = 0;
  p.run = () => {
    count++;
    return {ok:true, metricsByID:[{metricID:'water',status:'written'}, {metricID:'note',status:'error',errors:['invalid']}]};
  };
  await assert.rejects(api.dispatch([['water',1],['note','ok']],p),/note \(invalid\)/);
  assert.equal(count, 1);
  assert.deepEqual(plain(api.failures([['water',1]],{ok:true,metricsByID:[]})), ['water (unconfirmed)']);
});

const timer = (p, id, command) => api.dispatch({action:'timer', id, command}, p);
test('timer commands and menu share native state, hooks, overwrite and independent acknowledgements', async () => {
  const p = phone();
  await timer(p,'work','start');
  await timer(p,'work','start');
  await timer(p,'read','toggle');
  assert.deepEqual(p.effects.map(c=>c[0]),['Start focus']);
  p.advance(45);
  await timer(p,'work','start_overwrite');
  p.advance(60);
  p.choose = model => {
    assert.equal(model.items.find(r=>r.item.id==='work').running,true);
    return {id:'work'};
  };
  await api.dispatch('',p);
  await timer(p,'work','stop');
  assert.deepEqual(p.effects.map(c=>c[0]),['Start focus','Start focus','Log interval','record']);
  assert.equal(JSON.parse(p.effects[2][1]).elapsedSeconds,60);
  assert.equal(p.effects[3][1],'[["work_time","00:01:00"]]');
  assert.equal(p.files['timerStates.json'].work_time_pendingSeconds,0);
  await timer(p,'read','toggle');
  assert.equal(p.effects.at(-1)[1],'[["reading","00:01:45"]]');
  assert.equal(p.files['timerStates.json'].private,42);
  assert.deepEqual([...new Set(p.writes)],['timerStates.json']);
});

test('unconfirmed time survives another session, hooks exclude pending seconds and retry requires review', async () => {
  const p = phone();
  const original = p.post;
  p.post = () => ({ok:true, metricsByID:[{metricID:'reading',status:'written'}]});
  await timer(p,'work','start');
  p.advance(10);
  await timer(p,'work','stop');
  assert.equal(p.files['timerStates.json'].work_time_pendingSeconds,10);
  p.post = original;
  await timer(p,'work','start');
  p.advance(20);
  await timer(p,'work','stop');
  assert.equal(JSON.parse(p.effects.at(-1)[1]).elapsedSeconds,20);
  assert.equal(p.files['timerStates.json'].work_time_pendingSeconds,30);
  p.choose = () => ({id:'work',review:'confirmed',seconds:30});
  await api.dispatch('',p);
  assert.equal(p.files['timerStates.json'].work_time_pendingSeconds,20);
  p.choose = () => ({id:'work',review:'submit',seconds:20});
  await api.dispatch('',p);
  assert.equal(p.effects.at(-1)[1],'[["work_time","00:00:20"]]');
  assert.equal(p.files['timerStates.json'].work_time_pendingSeconds,0);
});

test('Scriptable entry point reads the URL envelope, delegates to native OpenHabits and sends no credentials', async () => {
  const p = phone(), params = {};
  const data = 'A + & ? " / ' + '\nÉ';
  const request = 'v1:' + JSON.stringify([['note',data]]);
  const url = new URL('scriptable:///run/OpenHabits%20Logger?request=' + encodeURIComponent(request));
  const fm = {
    bookmarkedPath: () => 'Shortcuts', joinPath: (a,b) => a+'/'+b, documentsDirectory: () => 'Scriptable',
    fileExists: file => file.endsWith('lockoutCache.json'), isFileDownloaded: () => true, fileName: p=>p,
    readString: () => JSON.stringify(p.cache)
  };
  let complete = false;
  class CallbackURL {
    constructor(url) { assert.equal(url,'shortcuts://x-callback-url/run-shortcut'); }
    addParameter(key,value) { params[key] = value; }
    open() { return {result:JSON.stringify({ok:true, metricsByID:[{metricID:'note', status:'written'}]})}; }
  }
  const c = vm.createContext({FileManager:{iCloud:()=>fm}, Script:{complete(){complete=true;}}, CallbackURL,
    args:{queryParameters:Object.fromEntries(url.searchParams)}});
  await vm.runInContext('(async()=>{'+logger+'})()', c);
  assert.equal(complete,true);
  assert.deepEqual(params,{name:'OpenHabits',input:'text',text:JSON.stringify([['note',data]])});
});

// Run the exact page function the Scriptable WebView receives. Only the
// handful of DOM operations used by this form are needed for this test.
function pageContext() {
  class Element {
    constructor(tag) { this.tag = tag; }
    setAttribute(name, value) { this[name] = value; }
    children = [];
    append(...elements) { this.children.push(...elements); }
    replaceChildren(...elements) { this.children = [...elements]; }
    classList = { add: cls => { this.className = [this.className,cls].filter(Boolean).join(' '); } };
    elements = { namedItem: id => this.inputs().find(i => i.name === id) };
    inputs() { return this.children.flatMap(el => el.children); }
    setCustomValidity(msg) { this.error = msg; }
    reportValidity() { this.invalid = true; }
  }
  const root = new Element(), results = [];
  const document = { getElementById: () => root, createElement: tag => new Element(tag) };
  const form = vm.createContext({ document, window:{scrollTo(){}}, completion:r=>results.push(JSON.parse(r)),
    FormData: class { constructor(f) { return f.inputs().map(input => [input.name, input.value]); } } });
  return {root, form, results};
}

test('phone form uses plain labels, validates before Save and submits only once', () => {
  const {root,form,results} = pageContext();
  const data = {ready:true,fresh:true,items:[{id:'night', action:'log', name:'<title>', prompts:[
    {name:'Score', id:'rating', type:'number'}, {name:'Notes', id:'note', type:'text'}
  ]}]};
  vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify(data)+')',form);
  const open = () => root.children[2].children[0].onclick();
  open();
  assert.equal(root.children[0].textContent,'<title>');
  root.children[1].children.at(-1).onclick();
  assert.deepEqual(results,[]);
  open();
  const f = root.children[1];
  const [score,note] = f.inputs();
  score.value = 'bad';
  note.value = 'Line "one"\nLine two';
  const save = () => f.onsubmit({preventDefault(){}});
  save();
  assert.equal(score.invalid,true);
  assert.deepEqual(results,[]);
  score.value = '7';
  score.oninput();
  save(); save();
  assert.deepEqual(results,[{id:'night',answers:{rating:'7',note:note.value}}]);
});

function rowAt(root,index) {
  return root.children.find(el => el.className === 'list').children[index];
}

function drag(row, cancel = false) {
  row.onpointerdown({clientX:21,clientY:50});
  row.onpointermove({clientX:22,clientY:100});
  if (cancel) row.onpointercancel();
  else row.onpointerup({clientX:21,clientY:51});
  row.onclick({detail:1}); // Some WebViews still emit a click after a pan.
}

function tap(row) {
  row.onpointerdown({clientX:23,clientY:60});
  row.onpointerup({clientX:24,clientY:61});
  row.onclick({detail:1});
}

test('drag, pointer cancellation and touch-down never activate a row, even with tap feedback enabled', () => {
  const {root,form,results} = pageContext();
  const rows = [
    {id:'night', name:'Evening', action:'log', prompts:[{id:'rating', name:'Rating', type:'number'}]},
    {id:'glass', name:'Water', action:'log', prompts:[]},
    {id:'work', name:'Work', action:'timer', prompts:[]},
    {id:'health', name:'Weight', action:'shortcut', prompts:[]}
  ];
  const model = {ready:true,fresh:true,items:rows,tap:true};
  vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify(model)+')',form);
  assert.equal(root.children[3].textContent,'Sync OpenHabits');
  for (const b of [...root.children[2].children,...root.children.slice(3)]) {
    assert.equal(b.tag,'button');
    assert.equal(b.children.some(c => c.tag==='input'),false);
    drag(b);
    drag(b,true);
    b.onpointerdown({clientX:15,clientY:10});
    b.onpointercancel();
    b.onclick();
    assert.deepEqual(results,[]);
  }
  const one = rowAt(root,1);
  tap(one);
  tap(one);
  assert.deepEqual(results,[{id:'glass'}]);
  assert.equal(root.children.length,0);
});

function tapWater(root) { tap(rowAt(root,1)); }

async function runSheet({request = 'v1:', finish, feedback, choose, reply,
    dismissFails = false, notifyFails = false}) {
  const p = phone(), {root,form} = pageContext();
  const events = [], notifications = [], calls = [];
  const fm = {
    bookmarkedPath: () => 'Shortcuts', joinPath: (a,b) => a+'/'+b, documentsDirectory: () => 'Scriptable',
    fileExists: file => /settings|lockoutCache/.test(file), isFileDownloaded: () => true, fileName: p=>p,
    readString: file => JSON.stringify(file.endsWith("settings.json") ? p.files["settings.json"] : p.cache),
    writeString: (file,value) => p.store.write(file.split('/').pop(),JSON.parse(value))
  };
  class CallbackURL {
    addParameter(key,value) { this[key] = value; }
    async open() {
      calls.push([this.name,this.text]);
      return {result:await (reply || p.run).call(p,this.name,this.text)};
    }
  }
  class WebView {
    loadHTML(html) {
      assert.doesNotMatch(html,/\.tap\{|\.metric\{/);
    }
    present() { return new Promise(() => {}); }
    evaluateJavaScript(code, callback) {
      assert.equal(callback,true);
      return new Promise(resolve => {
        form.completion = resolve;
        vm.runInContext(code,form);
        choose(root,calls);
      });
    }
  }
  class Notification {
    async schedule() {
      notifications.push([this.title,this.body]);
      if (notifyFails) throw Error('Notifications unavailable');
    }
  }
  const c = vm.createContext({WebView,CallbackURL,Notification,FileManager:{iCloud:()=>fm},
    args:{queryParameters:{request,finish,tap:feedback?'1':undefined}},
    Script:{name:()=>'OpenHabits Logger',complete:()=>events.push('complete')},
    Safari:{open(url) { events.push(url); if (dismissFails) throw Error('unavailable'); }}});
  await vm.runInContext('(async()=>{'+logger+'})()',c);
  return {events,calls,root,notifications};
}

const closed = ['scriptable:///run/OpenHabits%20Logger?finish=1','complete'];

test('no result screen or Done button, and the finish URL cannot replay logging input', async () => {
  for (const dismissFails of [false,true]) {
    const {calls,events,root,notifications} = await runSheet({dismissFails,choose:tapWater});
    assert.deepEqual(calls,[['OpenHabits','[["water",1]]']]);
    assert.equal(root.children.length,0);
    assert.deepEqual(notifications,[]);
    assert.deepEqual(events,closed);
    const finish = new URL(events[0]).searchParams.get('finish');
    const second = await runSheet({finish,request:'v1:[["water",1]]',feedback:true});
    assert.deepEqual(second.events,['complete']);
    assert.deepEqual(second.calls,[]);
  }
});

test('one-tap menu logging takes one Shortcuts round trip and adds one unit on the simulated Sheet', async () => {
  const f = setup({version:1,items});
  const result = await runSheet({feedback:true,choose:r=>{
    drag(rowAt(r,0));
    drag(rowAt(r,1),true);
    const water = rowAt(r,1);
    tap(water);
    tap(water);
  },reply:(_,data)=>JSON.stringify(f.post(JSON.parse(data).entries))});
  assert.deepEqual(result.calls,[['OpenHabits',JSON.stringify({action:'submit',entries:[['water',1]],vibrate:true})]]);
  assert.equal(f.get('water'),1);
  assert.deepEqual(result.notifications,[]);
  assert.deepEqual(result.events,closed);
  assert.equal(result.root.children.length,0);
});

function saveGroup(root, noteText) {
  tap(rowAt(root,0));
  const form = root.children[1];
  assert.equal(form.tag,'form');
  const [score,note] = form.inputs();
  score.value='0';
  note.value=noteText;
  form.onsubmit({preventDefault(){}});
}

test('groups open and cancel locally, then Save makes one call with the complete escaped batch', async () => {
  const note = 'A "quote" & a newline\n🪥';
  const result = await runSheet({feedback:true,choose:(root,calls)=>{
    tap(rowAt(root,0));
    const form = root.children[1];
    assert.equal(form.tag,'form');
    tap(form.children.at(-1));
    assert.deepEqual(calls,[]);
    saveGroup(root,note);
  }});
  assert.deepEqual(result.calls,[['OpenHabits',JSON.stringify({action:'submit',entries:[['floss'],['rating',0],['note',note]],vibrate:true})]]);
  assert.deepEqual(result.notifications,[]);
  assert.deepEqual(result.events,closed);
});

test('a missing helper, malformed response or lost acknowledgement never sends an additive fallback', async () => {
  for (const reply of [()=>{throw Error('missing')},()=>undefined,()=>'',()=>'bad JSON',()=>({ok:true})]) {
    const result = await runSheet({feedback:true,choose:tapWater,reply});
    assert.deepEqual(result.calls,[['OpenHabits',JSON.stringify({action:'submit',entries:[['water',1]],vibrate:true})]]);
    assert.match(result.notifications[0][1],/Check the Sheet/);
    assert.deepEqual(result.events,closed);
  }
});

test('partial group results from the helper retain per-metric warnings without replaying successful rows', async () => {
  const result = await runSheet({feedback:true,choose:r=>saveGroup(r,'test'),reply:()=>({
    ok:true,metricsByID:[{metricID:'floss',status:'kept_first'},{metricID:'rating',status:'written'},
      {metricID:'note',status:'error',errors:['rejected']}]
  })});
  assert.equal(result.calls.length,1);
  assert.equal(result.calls[0][0],'OpenHabits');
  assert.match(result.notifications[0][1],/note \(rejected\)/);
  assert.doesNotMatch(result.notifications[0][1],/floss|rating/);
});

test('tap option preserves direct input, item commands and timer submissions through OpenHabits', async () => {
  for (const request of ['v1:[["water",1]]','v1:{"action":"log","id":"glass"}']) {
    const result = await runSheet({feedback:true,request});
    assert.deepEqual(result.calls,[['OpenHabits','[["water",1]]']]);
  }
  const p = phone();
  p.tap = true;
  p.choose = () => ({id:'read'});
  await api.dispatch('',p);
  p.advance(10);
  await api.dispatch('',p);
  assert.deepEqual(p.calls.map(([name,input])=>[name,JSON.parse(input)]),[
    ['OpenHabits',{action:'timer',id:'read',command:'start'}],
    ['OpenHabits',{action:'timer',id:'read',command:'stop'}]
  ]);
  assert.deepEqual(p.effects,[['record','[["reading","00:00:10"]]']]);
});

test('warnings use notifications and direct cancel dismisses with no feedback, buttons or writes', async () => {
  const failed = await runSheet({choose:tapWater, reply:()=>({ok:true})});
  assert.deepEqual(failed.events,closed);
  assert.equal(failed.root.children.length,0);
  assert.match(failed.notifications[0][1],/water \(unconfirmed\)/);
  const denied = await runSheet({choose:tapWater,reply:()=>({ok:false}),notifyFails:true});
  assert.deepEqual(denied.events,closed);
  const cancel = await runSheet({request:'v1:{"action":"log","id":"night"}',feedback:true,
    choose:r=>r.children[1].children.at(-1).onclick()});
  assert.deepEqual(cancel.calls,[]);
  assert.equal(cancel.root.children.length,0);
  assert.deepEqual(cancel.events,closed);
});

test('custom shortcuts and timer actions never wait on a results page or vibrate', async () => {
  for (const choose of [r=>tap(rowAt(r,5)),r=>tap(rowAt(r,4))]) {
    const result = await runSheet({choose,feedback:true});
    assert.deepEqual(result.events,closed);
    assert.equal(result.root.children.length,0);
    assert.ok(result.calls.every(([,input])=>!String(input).includes('"vibrate":true')));
    assert.deepEqual(result.notifications,[]);
  }
});

test('closing the Scriptable sheet without Save exits without any callback', async () => {
  const p = phone();
  const fm = {
    bookmarkedPath: () => 'Shortcuts', joinPath: (a,b) => a+'/'+b, documentsDirectory: () => 'Scriptable',
    fileExists: file => /settings|lockoutCache/.test(file), isFileDownloaded: () => true, fileName: p=>p,
    readString: file => JSON.stringify(file.endsWith("settings.json") ? p.files["settings.json"] : p.cache)
  };
  const calls = [];
  class WebView {
    loadHTML(html) { assert.match(html,/default-src 'none'/); }
    evaluateJavaScript(code, callback) {
      assert.equal(callback, true);
      assert.match(code,/Evening/);
      assert.doesNotMatch(code,/Start focus|Log interval|settings\.json/);
      calls.push('render');
      return new Promise(() => {});
    }
    async present() { calls.push('dismiss'); }
  }
  const c = vm.createContext({FileManager:{iCloud:()=>fm}, Script:{complete(){calls.push('done');}}, WebView,
    args:{queryParameters:{request:'v1:'}}});
  await vm.runInContext('(async()=>{'+logger+'})()',c);
  assert.deepEqual(calls,['render','dismiss','done']);
});

test('a hidden item stays callable with its own prompts and completed items move only by opt-in', async () => {
  const p = phone();
  const rows = plain(items);
  rows[0].hidden = true;
  rows[0].completedLast = false;
  rows[0].fields[1].prompt = 'Evening rating';
  rows[2].completedLast = true;
  const exported = setup({version:1, items:rows}).post(null,'config_snapshot');
  assert.deepEqual(exported.loggerMenu.items, rows);
  p.cache.loggerMenu = exported.loggerMenu;
  const byID = p.cache.reminderState.byID;
  byID.floss.complete = byID.done.complete = true;
  const ids = m => Array.from(m.items, r => r.item.id);
  assert.deepEqual(ids(api.readModel(p)), ['night','glass','work','read','health','task']);
  p.choose = m => { assert.deepEqual(ids(m), ['glass','work','read','health','task']); return null; };
  await api.dispatch(null, p);
  p.choose = (_, row) => {
    assert.equal(row.prompts[0].name, 'Evening rating');
    return {id:'night', answers:{rating:'9', note:'Test'}};
  };
  await api.dispatch('{"action":"log","id":"night"}', p);
  assert.deepEqual(p.calls, [['OpenHabits','[["floss"],["rating",9],["note","Test"]]']]);
});

test('editor and server validate menu settings, and new log items default to completed last', () => {
  const e = loadEditor();
  e.setState({metricSettings:plain(metrics)});
  e.enableLogger();
  assert.equal(e.getState().loggerMenu.items[0].completedLast,true);
  for (const item of [{...items[0], hidden:'yes'}, {...items[0],completedLast:1},
      {...items[0],fields:[{metricID:'note',prompt:123}]}]) {
    const menu = {version:1,items:[item]};
    const f = setup(menu);
    assert.equal(f.context.openHabitsValidateConfig_(f.config).ok,false);
    assert.throws(()=>e.setState({metricSettings:plain(metrics),loggerMenu:menu}),/Logger Menu/);
  }
});

test('a missed deadline is quiet for grouped and single entries, but genuine failures stay visible',async()=>{
  const skip={metricID:'floss',status:'late_no_write',complete:false,errors:[]};
  const grouped=await runSheet({feedback:true,choose:r=>saveGroup(r,'test'),reply:()=>({
    ok:true,metricsByID:[skip,{metricID:'rating',status:'written'},{metricID:'note',status:'kept_first'}]
  })});
  assert.equal(grouped.calls.length,1);
  assert.deepEqual(grouped.notifications,[]);
  const single=await runSheet({request:'v1:[["floss"]]',reply:()=>({ok:true,metricsByID:[skip]})});
  assert.equal(single.calls.length,1);
  assert.deepEqual(single.notifications,[]);
  const bad={metricID:'rating',status:'error',errors:['rejected']};
  assert.deepEqual(plain(api.failures([['floss'],['rating',4]],{ok:true,metricsByID:[skip,bad]})),['rating (rejected)']);
  for(const rows of [[],[skip,skip],[{...skip,found:false}],[{...skip,errors:['invalid']}]]){
    assert.equal(api.failures([['floss']],{ok:true,metricsByID:rows}).length,1);
  }
  assert.equal(api.failures([['floss']],{ok:false,metricsByID:[skip]}).length,1);
});

test('manual sync and settings return to the same menu, and a cancelled page ends cleanly',async()=>{
  const p=phone();
  const steps=[{action:'sync'},{action:'settings'},{action:'progress'},null],banners=[];
  p.choose=m=>{banners.push(m.banner);return steps.shift();};
  p.sync=()=>api.refreshMenu(p.store,p.files['settings.json'],null,async()=>p.cache);
  p.settings=async()=>true;
  p.progress=async()=>true;
  await api.dispatch(null,p);
  assert.deepEqual(banners,[undefined,'Synced just now.','Connected. Settings saved and menu refreshed.','']);
  assert.deepEqual(p.writes,['lockoutCache.json']);
  assert.deepEqual(p.calls,[]);
  const q=phone();
  q.sync=async()=>{throw Error('offline');};
  q.choose=m=>{if(!m.banner)return {action:'sync'};assert.match(m.banner,/Sync failed/);};
  await api.dispatch(null,q);
  assert.equal(q.writes.length,0);
});

test('Test & Save reuses a secret only on its own deployment and retains settings on failure',async()=>{
  const p=phone(),before=p.files['settings.json'];
  assert.equal(api.candidateSettings(before,{id:'test',reuse:true}).openHabitsSecret,before.openHabitsSecret);
  assert.throws(()=>api.candidateSettings(before,{id:'new',reuse:true}));
  const next=api.candidateSettings(before,{id:'https://script.google.com/macros/s/test2/exec',secret:'changed'});
  assert.equal(next.webAppId,'test2');
  await assert.rejects(api.refreshMenu(p.store,before,next,async()=>({ok:false})));
  assert.equal(p.writes.length,0);
  await api.refreshMenu(p.store,before,next,async()=>p.cache);
  assert.deepEqual(p.writes,['settings.json','lockoutCache.json']);
  assert.equal(p.files['settings.json'].openHabitsSecret,'changed');
});

test('preview stays in the foreground and only the confirmed token uses the native write path',async()=>{
  const p=phone(),req={calendarDate:'2026-12-02',time:'01:00',operation:'log',entries:[['floss']]};
  p.preview=async request=>({ok:true,preview:{day:'2026-12-01',changes:request.entries},token:'once'});
  p.review=async()=>false;
  await api.correctRecording(p,req);
  assert.equal(p.calls.length,0);
  p.review=async()=>true;
  p.run=async(name,data)=>{p.calls.push(JSON.parse(data));return {ok:true,applied:true};};
  await api.correctRecording(p,req);
  assert.deepEqual(p.calls,[{action:'correction_apply',request:{...req,day:'2026-12-01'},token:'once'}]);
  p.preview=async()=>({ok:false,errors:['Nothing to change']});
  await assert.rejects(api.correctRecording(p,req),/Nothing to change/);
  assert.equal(p.calls.length,1);
});

test('progress pins survive editor changes and are validated separately from the protection cache',()=>{
  const cfg={version:1,items:plain(items),progress:{pins:[{metricID:'water',lowerBetter:true}]}};
  const f=setup(cfg);
  assert.equal(f.context.openHabitsValidateConfig_(f.config).ok,true);
  assert.equal(f.post(null,'config_snapshot').loggerMenu.progress,undefined);
  assert.deepEqual(f.post(null,'progress_snapshot').pins,cfg.progress.pins);
  const editor=loadEditor();
  editor.setState({loggerMenu:plain(cfg),metricSettings:plain(metrics)});
  const state=editor.getState();
  editor.setMetricId(state.metricSettings.find(m=>m.metricID==='water'),'cups');
  assert.equal(state.loggerMenu.progress.pins[0].metricID,'cups');
  f.config.loggerMenu.progress.pins.push({metricID:'water'});
  assert.equal(f.context.openHabitsValidateConfig_(f.config).ok,false);
});

test('losing an idle WebView exits quietly without creating a write or a notification',async()=>{
  const p=phone(),events=[];
  const fm={bookmarkedPath:()=>'Shortcuts',joinPath:(a,b)=>a+'/'+b,documentsDirectory:()=>'Scriptable',
    fileExists:file=>/settings|lockoutCache/.test(file),isFileDownloaded:()=>true,fileName:x=>x,
    readString:file=>JSON.stringify(file.endsWith('settings.json')?p.files['settings.json']:p.cache)};
  const c=vm.createContext({FileManager:{iCloud:()=>fm},
    WebView:class{loadHTML(){} present(){return new Promise(()=>{});}
      async evaluateJavaScript(){throw Error('The web view was terminated by the system.');}},
    Notification:class{schedule(){events.push(this.body);}},
    CallbackURL:class{open(){events.push('write');}},
    Script:{complete(){events.push('complete');}},args:{queryParameters:{request:'v1:'}}});
  await vm.runInContext('(async()=>{'+logger+'})()',c);
  assert.deepEqual(events,['complete']);
});

test('settings form never injects a saved secret and changing the deployment switches off reuse',()=>{
  const {root,form,results}=pageContext();
  vm.runInContext('('+api.showPage.toString()+')({setup:{id:"old",saved:true}})',form);
  const f=root.children.at(-1),id=f.children[0].children[0],secret=f.children[1].children[0].children[0];
  assert.equal(secret.type,'password');
  assert.equal(secret.disabled,true);
  assert.equal(secret.value,'');
  id.value='new';
  id.oninput();
  assert.equal(secret.disabled,false);
  assert.equal(secret.required,true);
  secret.value='changed';
  f.onsubmit({preventDefault(){}});
  assert.deepEqual(results,[{id:'new',secret:'changed',reuse:false}]);
  assert.equal(secret.value,'');
});

test('fresh menu reads one daily total and recorded time, then hides both at rollover',()=>{
  const p=phone(), cache=p.cache;
  cache.correctionClock={timezone:'UTC',extension:17};
  cache.reminderState.byID={floss:{todayPoints:4.5},work_time:{todayPoints:4.5}};
  cache.metricState.allByID.work_time={found:true,displayValue:'03:25:19'};
  cache.metricState.allByID.reading={found:true,rawValue:0.0625};
  const current=api.readModel(p);
  assert.equal(current.todayPoints,4.5);
  assert.deepEqual(Array.from(current.items.filter(r=>r.item.action==='timer'),r=>r.logged),['3h 25m','1h 30m']);
  p.advance(3601);
  const stale=api.readModel(p);
  assert.equal(stale.todayPoints,undefined);
  assert.ok(stale.items.every(r=>!r.logged));
  assert.deepEqual(p.calls,[]);
  assert.deepEqual(p.writes,[]);
});

test('Edit restores the selected group and request. Cancel returns to the menu with no correction write',async()=>{
  const p=phone();
  p.cache.correctionClock={timezone:'UTC',extension:5};
  const request={operation:'correct',calendarDate:'2026-12-01',time:'01:21',entries:[['floss'],['rating','9'],['note','kept']]};
  const choices=[{action:'correction',item:0,request},{action:'correction',item:0,request},null];
  const reviews=['edit','menu'], screens=[];
  p.choose=m=>{ screens.push(m.draft); return choices.shift(); };
  let count=0;
  p.preview=async r=>({ok:true,token:String(++count),preview:{changes:r.entries}});
  p.review=async()=>reviews.shift();
  await api.dispatch('',p);
  assert.deepEqual(plain(screens),[null,{item:0,request},null]);
  assert.equal(count,2);
  assert.deepEqual(p.calls,[]);
  assert.deepEqual(p.writes,[]);
});

test('the review screen explicitly distinguishes confirm, edit, cancel and close',()=>{
  for (const [button,expected] of [['‹ Back','edit'],['Cancel','menu'],['Confirm correction',true]]) {
    const {root,form,results}=pageContext();
    const review={changes:[{name:'Floss',streakBefore:2,streakAfter:31}],pointsDelta:3.12,targetPointsDelta:2.4,warnings:[]};
    vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify({review})+')',form);
    assert.ok(root.children.some(el=>el.textContent==='Current streak  2 → 31 days'));
    tap(root.children.find(el=>el.textContent===button));
    assert.deepEqual(results,[expected]);
  }
});

test('settings only requests a saved value on tap, masks again and never echoes it into a save',()=>{
  const open=revealed=>{
    const {form,root,results}=pageContext();
    const setup={id:'demo',saved:true,revealed};
    form.setTimeout=(fn,ms)=>{assert.equal(ms,20000);form.timeout=fn;return 1;};
    form.clearTimeout=()=>{};
    vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify({setup})+')',form);
    const f=root.children.at(-1), field=f.children[1];
    return {form,results,f,eye:field.children[1],secret:field.children[0].children[0]};
  };
  const first=open();
  assert.equal(first.secret.value,'');
  tap(first.eye);
  assert.deepEqual(first.results,[{reveal:true,id:'demo'}]);
  for (const scenario of ['visibility','timeout','hide','save']) {
    const {form,results,f,eye,secret}=open('example');
    assert.equal(secret.value,'example');
    assert.equal(secret.type,'text');
    if(scenario==='visibility'){ form.document.hidden=true; form.document.onvisibilitychange(); }
    if(scenario==='timeout')form.timeout();
    if(scenario==='hide')tap(eye);
    if(scenario==='save')f.onsubmit({preventDefault(){}});
    assert.equal(secret.type,'password');
    assert.equal(secret.value,'');
    assert.deepEqual(results,scenario==='save'?[{id:'demo',reuse:true,secret:''}]:[]);
  }
});

test('after midnight the menu follows the configured tracking day until carryover ends',()=>{
  const cache={ok:true,correctionClock:{timezone:'America/New_York',extension:5},
    lastUpdated:'2026-12-30T04:35:00Z'};
  assert.equal(api.isFresh(cache,new Date('2026-12-30T06:00:00Z')),true);
  cache.lastUpdated='2026-12-30T09:58:00Z';
  assert.equal(api.isFresh(cache,new Date('2026-12-30T10:00:00Z')),false);
});

test('cancelling a direct Settings launch returns to logging only for a configured phone',async()=>{
  for(const configured of [false,true]) {
    const p=phone();
    p.settings=async()=>false;
    p.store.configured=()=>configured;
    let visits=0;
    p.choose=()=>{visits++;return null;};
    await api.dispatch({action:'settings'},p);
    assert.equal(visits,configured?1:0);
    assert.deepEqual(p.calls,[]);
  }
});

function scoredMenu(rows, settings = {}, options = {}) {
  const configured = metrics.map(m => {
    const {value = 0, ...extra} = settings[m.metricID] || {};
    return {...m, points:{pointsID:m.metricID+'_points', value, maxMultiplier:1}, ...extra};
  });
  return setup({version:1,items:rows,completedLast:true}, configured, options);
}

function scoredModel(cache, now = new Date(cache.generatedAtISO)) {
  cache.virtualDay.timezoneOffsetRFC2822 = runtime.offset(now);
  return api.buildModel(cache,null,{},now);
}

test('overlapping routines update balances, completion and header from the same local acknowledgement', () => {
  const f = scoredMenu([items[0], {id:'only',action:'log',fields:[{metricID:'floss'}]}],
    {floss:{value:2,recordType:'keep_first'},note:{value:1}});
  const cache = f.post(null,'config_snapshot');
  const rows = () => Array.from(scoredModel(cache).items, r=>[r.item.id,r.points,r.complete]);
  assert.deepEqual(rows(), [['night','+3 pts',false],['only','+2 pts',false]]);
  assert.deepEqual(f.counts.writes,[]);
  const stamp = cache.lastUpdated;
  const patch = entries => {
    const result = f.post(entries);
    assert.equal(result.ok,true);
    runtime.prepareCache({read:()=>cache, write:()=>{}},new Date(stamp),result);
    assert.equal(cache.lastUpdated,stamp);
    assert.equal(scoredModel(cache).todayPoints,result.todayPoints);
  };
  patch([['floss']]);
  assert.deepEqual(rows(), [['night','+1 pt',false],['only','2 pts',true]]);
  patch([['floss'],['rating',0],['note','hello']]);
  assert.deepEqual(rows(), [['night','3 pts',true],['only','2 pts',true]]);
  assert.equal(scoredModel(cache).todayPoints,3);
  assert.deepEqual(rows(),Array.from(scoredModel(f.post(null,'config_snapshot')).items,r=>[r.item.id,r.points,r.complete]));
});

test('fixed values match the writer for replacements, additive penalties, rounded durations and seeded streaks', () => {
  const fields = [{metricID:'water',value:2},{metricID:'rating',value:3},{metricID:'work_time',value:'-00:01:30'},{metricID:'done'}];
  const f = scoredMenu([{id:'group',action:'log',fields},items[3]], {
    water:{value:-1},rating:{value:2},work_time:{value:0.025},
    done:{points:{value:5,pointsID:'done_points',maxMultiplier:1.2,multiplierDays:5},streaks:{streaksID:'done_streak'}}
  },{history:(id,d)=>id==='done_streak' && d===1 ? 1 : ''});
  f.set('rating',5);
  f.set('rating_points',10);
  f.set('water',4);
  f.set('water_points',-4);
  const cache=f.post(null,'config_snapshot');
  const model=scoredModel(cache);
  assert.equal(model.items[0].points,'-0.85 pts');
  assert.equal(model.items[1].points,'1.5 pts/hr');
  assert.equal(model.items[0].complete,false);
  assert.equal(cache.loggerMenu.scores.done.rate,5.2);
  const reply=f.post([['water',2],['rating',3],['work_time','-00:01:30'],['done',1]]);
  assert.ok(Math.abs(reply.pointsDelta - (-0.85)) < 1e-8);
  const group = scoredModel(f.post(null,'config_snapshot')).items.find(r=>r.item.id==='group');
  assert.equal(group.complete,true);
  assert.equal(group.points,'-2.05 pts');
});

test('prompts show rates or known subtotals, expired rewards and unavailable totals stay hidden', () => {
  const single = {id:'rating',action:'log',fields:[{metricID:'rating'}]};
  const f = scoredMenu([items[0],single,items[1],items[3],items[5]],
    {rating:{value:0.5},floss:{value:2,recordType:'keep_first',timestampSettings:{writeMode:'due_by'}},work_time:{value:0.1}});
  const cache = f.post(null,'config_snapshot');
  const now = Date.parse(cache.generatedAtISO);
  cache.reminderState.byID.floss.dueProperties = {dueAtISO:new Date(now+5000).toISOString()};
  const hints = (delay=0) => Array.from(scoredModel(cache,new Date(now+delay)).items,r=>r.points);
  assert.deepEqual(hints(),['+2 pts + …','0.5 pts/unit','','6 pts/hr','']);
  assert.equal(hints(6000)[0],'');
  assert.deepEqual(hints(6*3600000),Array(5).fill(''));
  const {root,form} = pageContext();
  vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify({ready:true,fresh:true,items:[
    {action:'timer',name:'Work',points:hints()[3],prompts:[]}
  ]})+')',form);
  assert.deepEqual(rowAt(root,0).children.map(c=>c.textContent),['▶','Work','6 pts/hr','Start']);
  delete cache.loggerMenu.scores;
  assert.equal(hints()[0],'≈+2 pts + …');
  cache.loggerMenu.showPoints=false;
  assert.deepEqual(hints(),Array(5).fill(''));
});

test('showPoints defaults on and can be disabled or rejected by the editor and server', () => {
  const f = scoredMenu([items[2]],{done:{value:2}});
  const editor = loadEditor();
  const menu = f.config.loggerMenu;
  assert.equal(f.post(null,'config_snapshot').loggerMenu.showPoints,true);
  menu.showPoints=false;
  editor.setState({metricSettings:plain(metrics),loggerMenu:plain(menu)});
  assert.equal(editor.getState().loggerMenu.showPoints,false);
  const cache = f.post(null,'config_snapshot');
  assert.equal(cache.loggerMenu.scores,undefined);
  assert.equal(scoredModel(cache).items[0].points,'');
  menu.showPoints='no';
  assert.throws(()=>editor.setState({loggerMenu:menu}),/Logger Menu/);
  assert.equal(f.context.openHabitsValidateConfig_(f.config).ok,false);
});

test('deadline previews distinguish clearing an overwrite from keeping an earlier completion', () => {
  for (const recordType of ['overwrite','keep_first']) {
    const f = scoredMenu([{id:'only',action:'log',fields:[{metricID:'floss'}]}], {
      floss:{value:2,recordType,timestampSettings:{writeMode:'due_by'},dates:[['Tuesday','11:00']]}
    });
    f.set('floss','10:00');
    f.set('floss_points',2);
    const cache=f.post(null,'config_snapshot');
    const hint=scoredModel(cache).items[0].points;
    const reply=f.post([['floss']]);
    assert.equal(hint,recordType==='overwrite' ? '-2 pts' : '2 pts');
    assert.equal(reply.pointsDelta,recordType==='overwrite' ? -2 : 0);
  }
});

test('one-tap additive numbers keep earning on every tap and never mark an Add-only row complete', () => {
  const f = scoredMenu([items[2]],{done:{recordType:'add',value:0.5}});
  f.set('done',4);
  f.set('done_points',2);
  const row = scoredModel(f.post(null,'config_snapshot')).items[0];
  assert.equal(row.points,'+0.5 pts');
  assert.equal(row.complete,false);
  assert.equal(f.post([['done',1]]).pointsDelta,0.5);
});

test('only earned positive totals and confirmed success banners use success feedback',()=>{
  const {root,form}=pageContext();
  const items=['2 pts','≈1 pt','-1 pt','≈-1 pt','+2 pts','2 pts/hr'].map((points,i)=>({
    id:String(i),action:'log',name:'Example '+i,complete:true,prompts:[],points
  }));
  const show=banner=>vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify({ready:true,fresh:true,items,banner})+')',form);
  show('Synced just now.');
  assert.equal(root.children[2].className,'earned');
  assert.deepEqual(root.children[3].children.slice(0,6).map(b=>b.children[2].className),
    ['reward earned','reward earned','reward negative','reward negative','reward','reward']);
  show('Sync failed. Check your connection or Settings. Your saved menu is unchanged.');
  assert.equal(root.children[2].className,'problem');
});

test('menu distinguishes shortcuts, running timers and completions without changing tap targets',()=>{
  const {root,form,results}=pageContext();
  const items=[
    {id:'external',name:'Meditate',action:'shortcut',prompts:[]},
    {id:'work',name:'Work',action:'timer',running:true,points:'2 pts/hr',prompts:[]},
    {id:'teeth',name:'Teeth',action:'log',complete:true,points:'2 pts',prompts:[]},
    {id:'habit',name:'Exercise',action:'log',points:'+2 pts',prompts:[]}
  ];
  vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify({ready:true,fresh:true,items})+')',form);
  const rows=items.map((_,i)=>rowAt(root,i));
  assert.deepEqual(rows.map(r=>r.className),['row shortcut','row running','row complete','row']);
  assert.deepEqual(rows.map(r=>r.children[0]['aria-label']),['Run shortcut','Running','Completed',undefined]);
  assert.equal(rows[1].children.at(-1).textContent,'Stop');
  assert.equal(rows[2].children[2].className,'reward earned');
  assert.equal(rows[3].children[2].className,'reward');
  rows[1].onclick();rows[1].onclick();
  assert.deepEqual(results,[{id:'work'}]);
});

test('the prominent daily total retains zero, distinguishes negative days and opens Progress',()=>{
  for(const todayPoints of [42.5,0,-12.8,undefined]){
    const {root,form,results}=pageContext();
    const data={ready:true,fresh:true,items:[],progress:true,todayPoints};
    vm.runInContext('('+api.showPage.toString()+')('+JSON.stringify(data)+')',form);
    const progress=root.children[1].children[1];
    if(todayPoints===undefined)assert.equal(progress.children.length,1);
    else {
      const total=progress.children[0];
      assert.equal(total.className,todayPoints<0?'today-total negative':'today-total');
      assert.equal(total.children[0].textContent,todayPoints.toLocaleString());
      assert.equal(total.children[1].textContent,' pts today');
    }
    progress.onclick();assert.deepEqual(results,[{action:'progress'}]);
  }
});

test('a starter log within the throttle interval immediately updates the next water award',()=>{
  const c=JSON.parse(source('Examples/starter-config.json')),f=setup(c.loggerMenu,c.metricSettings);
  f.config.lockouts=c.lockouts;f.config.lateExtensionHours=5;
  const cache=f.post(null,'config_snapshot'), now=new Date(Date.parse(cache.lastUpdated)+6000);
  const initial=api.buildModel(cache,null,{},now);
  const data=api.collectEntries(cache.loggerMenu.items[0],{},initial.metrics);
  assert.equal(initial.items[0].points,'+2 pts');
  f.setNow(now.toISOString());
  const result=runtime.prepareCache({read:()=>cache,write:()=>{}},now,f.post(data));
  assert.equal(result.cacheOK,1);
  const updated=api.buildModel(cache,null,{},now);
  assert.equal(updated.items[0].points,'+1 pt');
  assert.equal(updated.items[0].complete,true);
  assert.equal(updated.todayPoints,2);
});
test('a late overwrite clears all cached cell representations used by task blocks',()=>{
  const f=scoredMenu([{id:'only',action:'log',fields:[{metricID:'floss'}]}],{
    floss:{value:2,recordType:'overwrite',timestampSettings:{writeMode:'due_by'},dates:[['Tuesday','11:00']]}});
  f.set('floss','10:00'); f.set('floss_points',2);
  const cache=f.post(null,'config_snapshot');scoredModel(cache);
  const reply=f.post([['floss']]);
  assert.equal(reply.metricsByID[0].status,'late_overwritten');
  runtime.prepareCache({read:()=>cache,write:()=>{}},new Date(cache.lastUpdated),reply);
  const blocks=vm.createContext({Date,JSON});
  vm.runInContext(source('lockouts.js').replace(/await main\(\);\s*$/, ''),blocks);
  const todayValuesByMetricID=blocks.mapMetricStateToValues(cache.metricState.allByID);
  assert.equal(blocks.evaluateTaskBlock({typeSpecific:{task_block_IDs:['floss']}},{todayValuesByMetricID}).shouldBlock,true);
  for(const k of ['value','rawValue','displayValue'])assert.equal(cache.metricState.allByID.floss[k],'');
});
test('timer feedback refreshes the displayed total as well as the recorded value',()=>{
  const f=scoredMenu([items[3]],{work_time:{value:1}});f.set('work_time','01:00:00');
  const cache=f.post(null,'config_snapshot'),now=new Date(cache.lastUpdated);
  assert.equal(scoredModel(cache,now).items[0].logged,'1h 0m');
  runtime.prepareCache({read:()=>cache,write:()=>{}},now,f.post([['work_time','00:25:00']]));
  assert.equal(scoredModel(cache,now).items[0].logged,'1h 25m');
});
test('changing deployment waits for running and unconfirmed timers, including old menu timers',async()=>{
  for(const [file,state] of [['timerStates.json',{work_startTime:'2026-10-05T10:00:00Z'}],
    ['timerStates.json',{work_pendingSeconds:55}],['loggerTimers.json',{work:{pendingSeconds:73}}]]){
    const p=phone(), previous=p.files['settings.json'];
    p.files[file]=state;
    const next={webAppId:'other',openHabitsSecret:'another'};
    await assert.rejects(api.refreshMenu(p.store,previous,next,async()=>p.cache),/Stop active timers/);
    assert.equal(p.writes.length,0);
    await api.refreshMenu(p.store,previous,previous,async()=>p.cache);
  }
});
