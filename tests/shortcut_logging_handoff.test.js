const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { loadEditor } = require('./helpers/config_editor_fixture');

// Exercise the generator's DOM event handlers without a browser or network.
function loadGenerator(metrics, menu) {
  class Element {
    constructor() { this.children = []; this.listeners = {}; this.value = ''; this.classList = { toggle() {} }; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.append(child); }
    get options() { return this.children; }
    getContext() { return { fillRect() {} }; }
    replaceChildren(...children) { this.children = children; }
    setAttribute(name, value) { this[name] = value; }
    removeAttribute(name) { delete this[name]; }
    addEventListener(name, handler) { (this.listeners[name] ||= []).push(handler); }
    fire(name) { for (const handler of this.listeners[name] || []) handler({ target: this }); }
    scrollIntoView() { this.scrolled = true; }
    focus() { this.focused = true; }
  }
  const html = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
  const elements = Object.fromEntries(Array.from(html.matchAll(/id="([^"]+)"/g), match => [match[1], new Element()]));
  elements.qrLaunchMode.value = html.match(/id="qrLaunchMode"[^>]*>\s*<option value="([^"]+)"/)[1];
  elements.qrVibrate.checked = /id="qrVibrate"[^>]*\bchecked\b/.test(html);
  const listeners = {};
  const document = {
    readyState: 'complete', getElementById: id => elements[id], createElement: () => new Element(),
    addEventListener: (name, handler) => { listeners[name] = handler; }
  };
  const context = vm.createContext({
    document, window: { OpenHabitsConfiguredMetrics: metrics, OpenHabitsLoggerMenu: menu },
    qrcode: () => ({
      addData(url) { elements.qrPreview.encoded = url; },
      make() {}, getModuleCount: () => 1, isDark: () => true
    })
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../docs/shortcut-qr.js'), 'utf8'), context);
  return { elements, dispatch: (name, detail) => listeners[name]({ detail }) };
}

const metrics = [
  { metricID: 'flossed', displayName: 'Flossed', dataType: 'number', inputMode: 'completion' },
  { metricID: 'water', displayName: 'Water', dataType: 'number' },
  { metricID: 'started', displayName: 'Started', dataType: 'timestamp' }
];

function select(element, value) {
  element.value = value;
  element.fire('change');
}

function generateCommand(elements) {
  elements.qrGenerateBtn.fire('click');
  const url = elements.qrLaunchUrl.value;
  assert.equal(elements.qrPreview.encoded, url);
  assert.equal(elements.qrOpenLink.href, url);
  assert.equal(elements.qrDownloadBtn.disabled, false);
  assert.match(url, /^shortcuts:\/\/run-shortcut\?name=OpenHabits&input=text&text=/);
  return JSON.parse(new URL(url).searchParams.get('text'));
}

const menu = [
  { id: 'night', title: 'Check in', action: 'log' },
  { id: 'work', title: 'Focus', action: 'timer' },
  { id: 'weight', title: 'Check in', action: 'shortcut' }
];

test('QR starts in menu mode, requires a choice and uses the Menu Item ID independently of Advanced', () => {
  const { elements: e, dispatch } = loadGenerator(metrics);
  assert.equal(e.qrLaunchMode.value, 'logger');
  assert.equal(e.qrGenerateBtn.disabled, true);
  assert.equal(e.qrNameGroup.hidden, true);
  assert.match(e.qrMenuHint.textContent, /Set up logger menu/);
  dispatch('openhabits:logger-changed', []);
  assert.match(e.qrMenuHint.textContent, /first item/);
  dispatch('openhabits:logger-changed', menu);
  assert.equal(e.qrGenerateBtn.disabled, true);
  assert.deepEqual(e.qrMenuItem.children.slice(1, 4).map(o => o.textContent), ['Check in · night', 'Focus', 'Check in · weight']);
  select(e.qrMenuItem, 'night');
  assert.equal(e.qrItemId, undefined);
  assert.equal(e.qrTimerGroup.hidden, true);
  const automation = '{"action":"timer","id":"work","command":"stop"}';
  select(e.loggerCommand, automation);
  assert.deepEqual(generateCommand(e), { action: 'log', id: 'night', vibrate:true });
  select(e.qrMenuItem, 'weight');
  assert.equal(e.qrOpenLink.href, undefined);
  assert.deepEqual(generateCommand(e), { action: 'shortcut', id: 'weight', vibrate:true });
  assert.equal(e.loggerInput.value, automation);
});

test('a timer is one choice with toggle, start and stop, and changing it clears the previous code', () => {
  const { elements: e } = loadGenerator(metrics, menu);
  select(e.qrMenuItem, 'work');
  assert.equal(e.qrTimerGroup.hidden, false);
  assert.equal(e.qrTimerCommand.value, 'toggle');
  for (const command of ['toggle', 'start', 'stop', 'start_overwrite']) {
    select(e.qrTimerCommand, command);
    assert.equal(e.qrLaunchUrl.value, '');
    assert.equal(e.qrDownloadBtn.disabled, true);
    assert.equal(e.qrCopyBtn.disabled, true);
    assert.deepEqual(generateCommand(e), { action: 'timer', id: 'work', command, vibrate:true });
  }
  select(e.qrMenuItem, 'night');
  assert.equal(e.qrTimerGroup.hidden, true);
  assert.deepEqual(generateCommand(e), { action: 'log', id: 'night', vibrate:true });
});

test('editor filters invalid menu targets and clears stale QR and automation output without changing the config', () => {
  const editor = loadEditor();
  editor.setState({metricSettings: metrics, loggerMenu: {version: 1, items: [
    { id: 'night', action: 'log', fields: [{metricID: 'started'}, {metricID: 'water'}] },
    { id: 'bad id', action: 'log', fields: [{metricID: 'flossed'}] },
    { id: 'broken', action: 'timer', metricID: 'missing' }
  ]}});
  const cfg = editor.getState(), before = JSON.stringify(cfg);
  const { elements: e, dispatch } = loadGenerator(metrics, editor.loggerMenuSummary());
  const refresh = () => dispatch('openhabits:logger-changed', editor.loggerMenuSummary());
  assert.deepEqual(e.qrMenuItem.children.filter(o => o.value).map(o => o.value), ['night']);
  assert.match(e.qrMenuHint.textContent, /corrections/);
  select(e.qrMenuItem, 'night');
  select(e.loggerCommand, '{"action":"log","id":"night"}');
  assert.deepEqual(generateCommand(e), {action: 'log', id: 'night', vibrate:true });
  assert.equal(JSON.stringify(cfg), before);
  const rows = cfg.loggerMenu.items;
  rows[0].name = 'New label';
  rows.reverse();
  refresh();
  assert.equal(e.qrMenuItem.value, 'night');
  assert.equal(e.qrMenuItem.children[1].textContent, 'New label');
  assert.deepEqual(generateCommand(e), {action: 'log', id: 'night', vibrate:true });
  rows[1].id = 'night';
  refresh();
  assert.equal(e.qrMenuItem.value, '');
  assert.equal(e.qrGenerateBtn.disabled, true);
  assert.equal(e.qrLaunchUrl.value, '');
  assert.equal(e.loggerInput.value, '');
  assert.equal(e.copyLoggerInput.disabled, true);
});

test('removed, rekeyed and retyped items cannot silently redirect an existing code', () => {
  for (const next of [null, [], menu.slice(1), [{ ...menu[0], id: 'new' }], [{ ...menu[0], action: 'shortcut' }]]) {
    const { elements: e, dispatch } = loadGenerator(metrics, menu);
    select(e.qrMenuItem, 'night');
    generateCommand(e);
    dispatch('openhabits:logger-changed', next);
    assert.equal(e.qrMenuItem.value, '');
    assert.equal(e.qrGenerateBtn.disabled, true);
    assert.equal(e.qrOpenLink.href, undefined);
    assert.equal(e.qrDownloadBtn.disabled, true);
  }
});

test('menu tools, renamed receivers and direct launch modes retain their own inputs', () => {
  const { elements: e } = loadGenerator(metrics, [{ id: 'sync', title: 'My log', action: 'log' }]);
  for (const action of ['sync', 'settings']) {
    select(e.qrMenuItem, ':' + action);
    assert.equal(e.qrDirectGroup.hidden, true);
    assert.deepEqual(generateCommand(e), { action });
  }
  select(e.qrMenuItem, 'sync');
  assert.deepEqual(generateCommand(e), { action: 'log', id: 'sync', vibrate:true });
  e.qrLoggerName.value = 'My Menu';
  e.qrLoggerName.fire('input');
  assert.equal(e.qrLaunchUrl.value, '');
  select(e.qrLaunchMode, 'dedicated');
  e.qrShortcutName.value = 'Log Water';
  e.qrGenerateBtn.fire('click');
  assert.equal(e.qrLaunchUrl.value, 'shortcuts://run-shortcut?name=Log%20Water');
  select(e.qrLaunchMode, 'logger');
  e.qrGenerateBtn.fire('click');
  assert.match(e.qrLaunchUrl.value, /name=My%20Menu&input=text/);
  select(e.qrLaunchMode, 'dedicated');
  assert.equal(e.qrShortcutName.value, 'Log Water');
});

test('logging handoff replaces an earlier selection, clears search and focuses ready-to-copy text', () => {
  const { elements, dispatch } = loadGenerator(metrics);
  dispatch('openhabits:setup-logging', 'water');
  assert.equal(elements.advancedTools.open, true);
  assert.equal(elements.shortcutMetricOutput.value, '[["water",<water_provided_input>]]');
  elements.shortcutMetricSearch.value = 'water';
  elements.shortcutMetricSearch.fire('input');
  dispatch('openhabits:setup-logging', 'flossed');
  assert.equal(elements.shortcutMetricSearch.value, '');
  assert.equal(elements.shortcutMetricOutput.value, '[["flossed",1]]');
  assert.equal(elements.shortcutMetricSelectionStatus.textContent, '1 metric selected.');
  assert.equal(elements.shortcutMetricOptions.children.length, 3);
  assert.equal(elements.shortcutMetricOutput.scrolled, true);
  assert.equal(elements.shortcutMetricOutput.focused, true);
  assert.match(elements.shortcutMetricStatus.textContent, /Ready to paste/);
});

test('hidden menu items keep working and direct QR embeds only fully determined entries', () => {
  const editor = loadEditor();
  editor.setState({metricSettings:metrics, loggerMenu:{version:1,items:[
    {id:'morning', action:'log', hidden:true, fields:[{metricID:'started'}, {metricID:'flossed'}, {metricID:'water',value:0}]},
    {id:'ask', action:'log', fields:[{metricID:'water',prompt:'How much?'}]}
  ]}});
  const {elements:e, dispatch} = loadGenerator(metrics, editor.loggerMenuSummary());
  assert.match(e.qrMenuItem.children[1].textContent, /hidden/);
  select(e.qrMenuItem, 'morning');
  assert.equal(e.qrDirectGroup.hidden, false);
  assert.deepEqual(generateCommand(e), {action:'log',id:'morning', vibrate:true });
  e.qrDirect.checked = true;
  e.qrDirect.fire('change');
  assert.equal(e.qrLaunchUrl.value,'');
  assert.deepEqual(generateCommand(e), {action:'submit',entries:[['started'],['flossed',1],['water',0]],vibrate:true});
  e.qrVibrate.checked = false;
  e.qrVibrate.fire('change');
  assert.equal(e.qrLaunchUrl.value,'');
  assert.deepEqual(generateCommand(e), [['started'],['flossed',1],['water',0]]);
  editor.getState().loggerMenu.items[0].fields[2].value = 3;
  dispatch('openhabits:logger-changed',editor.loggerMenuSummary());
  assert.equal(e.qrLaunchUrl.value,'');
  assert.equal(e.qrDirect.checked,false);
  e.qrVibrate.checked = true;
  select(e.qrMenuItem,'ask');
  assert.equal(e.qrDirectGroup.hidden, true);
  assert.deepEqual(generateCommand(e),{action:'log',id:'ask', vibrate:true });
});

test('logging handoff uses current metric types and clears stale output for removed metrics', () => {
  const { elements, dispatch } = loadGenerator(metrics);
  dispatch('openhabits:setup-logging', 'flossed');
  dispatch('openhabits:metrics-changed', [{ metricID: 'new_start', dataType: 'timestamp' }]);
  dispatch('openhabits:setup-logging', 'new_start');
  assert.equal(elements.shortcutMetricOutput.value, '[["new_start"]]');
  dispatch('openhabits:setup-logging', 'flossed');
  assert.equal(elements.shortcutMetricOutput.value, '');
  assert.equal(elements.shortcutMetricSelectionStatus.textContent, 'No metrics selected.');
});

test('invalid or duplicate metric IDs cannot produce an ambiguous logger', () => {
  for (const metricID of ['', 'bad id', 'duplicate']) {
    const { elements, dispatch } = loadGenerator([
      { metricID, dataType: 'timestamp' }, { metricID: 'duplicate', dataType: 'timestamp' }
    ]);
    dispatch('openhabits:setup-logging', metricID);
    assert.equal(elements.shortcutMetricOutput.value, '');
    assert.match(elements.shortcutMetricStatus.textContent, /valid, unique Metric ID/);
  }
});

test('scan vibration defaults on, invalidates previews and leaves automations and named launchers alone', () => {
  const {elements:e}=loadGenerator(metrics,menu);
  select(e.qrMenuItem,'work');
  assert.equal(e.qrVibrate.checked,true);
  assert.equal(e.qrVibrateGroup.hidden,false);
  assert.equal(generateCommand(e).vibrate,true);
  assert.ok(e.loggerCommand.options.some(option=>option.value==='{"action":"timer","id":"work","command":"start_overwrite"}'));
  assert.ok(e.loggerCommand.options.every(option=>!option.value.includes('vibrate')));
  e.qrVibrate.checked=false;
  e.qrVibrate.fire('change');
  assert.equal(e.qrDownloadBtn.disabled,true);
  assert.equal(e.qrLaunchUrl.value,'');
  assert.deepEqual(generateCommand(e),{action:'timer',id:'work',command:'toggle'});
  select(e.qrMenuItem,':sync');
  assert.equal(e.qrVibrateGroup.hidden,true);
  select(e.qrLaunchMode,'dedicated');
  assert.equal(e.qrVibrateGroup.hidden,true);
  e.qrShortcutName.value='Existing timer';
  e.qrGenerateBtn.fire('click');
  assert.equal(e.qrLaunchUrl.value,'shortcuts://run-shortcut?name=Existing%20timer');
});
