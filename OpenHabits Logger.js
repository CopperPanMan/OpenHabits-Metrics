// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: tasks;

// Foreground menu client. Runtime invokes it only for interactive work.
// Only the native shortcut performs network requests.
const LAUNCHER = 'OpenHabits';
const TIMER_FILE = 'timerStates.json';
const OLD_MENU_TIMERS = 'loggerTimers.json';
const PREVIEW_FILE = 'OpenHabits Logger Preview.json';
const RECORDED = 'Recorded';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function parseInput(raw) {
  if (raw == null || raw === '') return null;
  let input = raw;
  if (typeof input === 'string') {
    try { input = JSON.parse(input); }
    catch (_) { throw new Error('Shortcut Input must be JSON. Leave it empty to open the menu.'); }
  }
  if (Array.isArray(input)) {
    check(input.length, 'Supply at least one metric.');
    return input;
  }
  check(input && typeof input === 'object', 'Expected a command or metric list.');
  const {action, id, command} = input;
  const keys = Object.keys(input);
  if (action === 'sync' || action === 'settings') {
    check(keys.length === 1, 'Unexpected command options.');
  } else {
    check(['log', 'shortcut', 'timer'].includes(action) && typeof id === 'string' && id.trim(), 'Unknown action or missing item ID.');
    check(keys.length === (action === 'timer' ? 3 : 2), 'Unexpected command options.');
    if (action === 'timer') check(['start', 'stop', 'toggle', 'start_overwrite'].includes(command), 'Unknown timer command.');
  }
  return input;
}

function isFresh(cache, now) {
  const stamp = new Date(cache?.lastUpdated);
  const age = now - stamp;
  const offset = -now.getTimezoneOffset();
  const zone = (offset < 0 ? '-' : '+') + pad(Math.floor(Math.abs(offset) / 60)) + pad(Math.abs(offset) % 60);
  const saved = cache?.virtualDay?.timezoneOffsetRFC2822;
  return cache?.ok === true && age >= 0 && age <= 5 * 3600000 &&
    stamp.toDateString() === now.toDateString() && (!saved || saved === zone);
}

function buildModel(cache, preview, timers, now, previous = {}) {
  const menu = cache?.loggerMenu ?? preview;
  const fresh = isFresh(cache, now);
  const result = { preview: !cache?.loggerMenu && !!preview, fresh, ready: false,
    completedLast: false, items: [], metrics: new Map() };
  if (!menu) return result;
  check(menu.version === 1 && Array.isArray(menu.items) && Array.isArray(menu.metrics), 'Unsupported menu. Sync OpenHabits.');
  for (const metric of menu.metrics) {
    check(metric && typeof metric.metricID === 'string' && !result.metrics.has(metric.metricID) &&
      ['number', 'text', 'timestamp', 'duration'].includes(metric.dataType), 'Invalid metric in menu.');
    result.metrics.set(metric.metricID, metric);
  }
  const ids = new Set();
  for (const item of menu.items) {
    check(item && typeof item.id === 'string' && item.id && !ids.has(item.id), 'Invalid or duplicate menu ID.');
    ids.add(item.id);
    const timer = item.action === 'timer';
    const fields = item.action === 'log' ? item.fields : [];
    check(timer || item.action === 'shortcut' || (Array.isArray(fields) && fields.length), 'Invalid menu action.');
    const key = timer ? item.metricID : fields[0]?.metricID;
    const primary = result.metrics.get(key);
    if (timer) check(primary?.dataType === 'duration', 'Timer requires a duration metric.');
    const prompts = [];
    const used = new Set();
    for (const field of fields) {
      const m = result.metrics.get(field.metricID);
      check(m && !used.has(m.metricID), 'Unknown or repeated metric in ' + item.id + '.');
      used.add(m.metricID);
      if (m.dataType !== 'timestamp' && m.inputMode !== 'completion' && field.value === undefined) {
        prompts.push({id: m.metricID, name: field.prompt?.trim() || m.prompt || m.displayName || m.metricID, type: m.dataType});
      }
    }
    const status = cache?.reminderState?.byID?.[key];
    const complete = !!primary && !timer && primary.recordType !== 'add' && fresh &&
      status?.found !== false && status?.complete === true;
    // Runtime owns transitions. Mirror the native template's keys for
    // display only, including the last pre-consolidation menu state.
    const hasNative = timer && (key + '_startTime' in timers || key + '_pendingSeconds' in timers);
    const started = hasNative ? timers[key + '_startTime'] : previous[key]?.started;
    const running = timer && !!started && started !== 'null';
    const pending = timer ? Math.floor(Number((hasNative ? timers[key + '_pendingSeconds'] : previous[key]?.pendingSeconds) || 0)) : 0;
    const receipt = hasNative ? timers[key + '_openHabitsReceipt'] : null;
    const unconfirmed = Number(hasNative ? receipt?.seconds || 0 : previous[key]?.unconfirmed || 0);
    const name = item.name?.trim() || primary?.displayName || item.shortcut || item.id;
    const move = complete && (item.completedLast ?? menu.completedLast ?? false);
    result.items.push({item, name, prompts, complete, move, running, pending, unconfirmed: unconfirmed <= pending ? unconfirmed : 0, ticket: receipt?.ticket || ""});
  }
  result.ready = true;
  result.completedLast = result.items.some(row => row.move);
  if (result.completedLast) {
    result.items = result.items.filter(row => !row.move).concat(result.items.filter(row => row.move));
  }
  return result;
}

function validateEntries(entries, metrics) {
  check(Array.isArray(entries) && entries.length, 'No values to record.');
  const used = new Set();
  for (const entry of entries) {
    check(Array.isArray(entry), 'Use an array for each metric.');
    const [id, value] = entry;
    const m = metrics.get(id);
    check(m && !used.has(id), 'Unknown or repeated metric ID: ' + id);
    used.add(id);
    if (m.dataType === 'timestamp') check(entry.length === 1, 'Omit the timestamp value for ' + id + '.');
    else {
      check(entry.length === 2, 'Supply one value for ' + id + '.');
      if (m.dataType === 'number') check(Number.isFinite(value), 'Enter a number for ' + id + '.');
      if (m.dataType === 'text') check(typeof value === 'string', 'Enter text for ' + id + '.');
      if (m.dataType === 'duration') check(typeof value === 'string' && /^-?\d{2,}:[0-5]\d:[0-5]\d$/.test(value), 'Use HH:MM:SS for ' + id + '.');
    }
  }
  return entries;
}

function collectEntries(item, answers, metrics) {
  const entries = item.fields.map(field => {
    const id = field.metricID;
    const m = metrics.get(id);
    if (m.dataType === 'timestamp') return [id];
    if (m.inputMode === 'completion') return [id, 1];
    if (field.value !== undefined) return [id, field.value];
    const raw = answers?.[id];
    check(typeof raw === 'string' && raw.trim(), 'Enter a value for ' + m.displayName + '.');
    return [id, m.dataType === 'number' ? Number(raw) : raw];
  });
  return validateEntries(entries, metrics);
}

// A top-level success is not an acknowledgement for every row.
function failures(entries, response) {
  const results = Array.isArray(response?.metricsByID) ? response.metricsByID : [];
  return entries.flatMap(([id]) => {
    const matches = results.filter(r => r && r.metricID === id);
    const row = matches.length === 1 ? matches[0] : null;
    const resolved = row && ['written', 'late_overwritten', 'kept_first', 'late_no_write'].includes(row.status);
    if (response?.ok === true && resolved && row.found !== false &&
        (row.errors === undefined || (Array.isArray(row.errors) && !row.errors.length))) return [];
    const reason = Array.isArray(row?.errors) && row.errors.length ? row.errors.join(', ') :
      resolved ? 'unconfirmed' : row?.status || 'unconfirmed';
    return [id + ' (' + reason + ')'];
  });
}

function pad(n) { return String(n).padStart(2, '0'); }
function duration(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
}

function installedName(name) {
  check(typeof name === 'string' && name.trim() && !['openhabits', LAUNCHER.toLowerCase()].includes(name.trim().toLowerCase()), 'Invalid or recursive shortcut name.');
  return name.trim();
}

async function submit(entries, env, {menu = false} = {}) {
  // A missing callback can mean the write already happened. Never resubmit.
  const payload = menu && env.tap ? {action:'submit', entries, vibrate:true} : entries;
  let response;
  try {
    const result = await env.run(LAUNCHER, JSON.stringify(payload));
    if (result == null) throw new Error('Missing shortcut result');
    response = typeof result === 'string' ? JSON.parse(result) : result;
  } catch (_) {
    throw new Error('No confirmation from ' + LAUNCHER + '. Check the Sheet before retrying.');
  }
  const failed = failures(entries, response);
  check(!failed.length, 'Check the Sheet for ' + failed.join(', ') + '. Do not repeat confirmed entries.');
  return response.metricsByID.every(row => row?.status === 'late_no_write') ? null : RECORDED;
}

async function sendTimer(env, command) {
  // A timer and its hooks run in the same native workflow for every launcher.
  // Runtime provides feedback, including warnings if a stop is unconfirmed.
  try {
    const result = await env.run(LAUNCHER, JSON.stringify(command));
    if (result == null) throw new Error();
    return RECORDED;
  } catch (_) {
    throw new Error('Timer result unavailable. Check the timer and Sheet before trying again.');
  }
}

function readModel(env) {
  const cache = env.store.read('lockoutCache.json');
  return buildModel(cache, cache?.loggerMenu ? null : env.store.preview(),
    env.store.read(TIMER_FILE) || {}, env.now(), env.store.read(OLD_MENU_TIMERS) || {});
}

function correctionOptions(model) {
  function describe(field) {
    const m = model.metrics.get(field.metricID);
    return {id:m.metricID, name:field.prompt || m.displayName || m.metricID, type:m.dataType,
      add:m.recordType === 'add', value:field.value ?? (m.inputMode === 'completion' ? 1 : undefined)};
  }
  const groups = model.items.filter(row => row.item.action !== 'shortcut').map(({item,name}) => ({
    group:'Menu items', name:name + (item.hidden ? ' (hidden)' : ''),
    fields:(item.action === 'timer' ? [{metricID:item.metricID}] : item.fields).map(describe)
  }));
  return groups.concat([...model.metrics.values()].map(m => ({
    group:'All metrics',name:(m.displayName || m.metricID) + ' · ' + m.metricID, fields:[describe(m)]
  })));
}

async function correctRecording(env, request) {
  async function call(action, token) {
    const result = await env.run(LAUNCHER, JSON.stringify({action,request,token}));
    const reply = typeof result === 'string' ? JSON.parse(result) : result;
    check(reply?.ok === true, reply?.errors?.join(' ') || 'No confirmation. Check the Sheet before retrying.');
    return reply;
  }
  const {preview,token} = await call('correction_preview');
  check(preview?.changes?.length && token, 'Preview unavailable. Check the Apps Script deployment.');
  if (!await env.review(preview)) return null;
  const reply = await call('correction_apply',token);
  check(reply.applied === true, 'Check the Sheet before retrying.');
  return RECORDED;
}

async function dispatch(raw, env) {
  let command = parseInput(raw);
  if (!command && !env.store.configured()) command = {action: 'settings'};
  if (command?.action === 'settings') {
    await env.run(LAUNCHER, JSON.stringify({action:'settings'}));
    return 'Settings closed.';
  }
  if (command?.action === 'sync') {
    let before;
    try { before = env.store.read('lockoutCache.json')?.generatedAtISO; } catch (_) {}
    await env.run(LAUNCHER, 'fetch_new_cache');
    if (env.store.prepare) await env.store.prepare();
    const after = env.store.read('lockoutCache.json');
    check(after?.ok === true && after.generatedAtISO && after.generatedAtISO !== before,
      'No new snapshot. Wait 15 seconds, then choose Sync OpenHabits again.');
    const updated = readModel(env);
    if (updated.preview) return 'State refreshed. Preview menu active until a logger menu is deployed.';
    check(updated.ready, 'State refreshed. Enable Logger Menu in the editor and apply it to the updated deployment.');
    return 'Synced ' + updated.items.length + ' menu items.';
  }
  let model;
  try {
    if (env.store.prepare) await env.store.prepare();
    model = readModel(env);
  } catch (error) {
    if (command) throw error;
    model = buildModel(null, null, {}, env.now());
    model.problem = error.message;
  }
  if (Array.isArray(command)) {
    check(model.ready, 'Sync OpenHabits before logging.');
    return submit(validateEntries(command, model.metrics), env);
  }
  const direct = command && model.items.find(r => r.item.id === command.id && r.item.action === command.action);
  check(!command || direct, 'Unknown item or wrong action. Check the menu ID and sync.');
  let row = direct, answers;
  if (!command || direct.prompts.length) {
    const visible = direct ? model : {...model, items:model.items.filter(row => !row.item.hidden)};
    if (!direct && model.ready && !model.preview && model.metrics.size) {
      const clock = env.store.read('lockoutCache.json')?.correctionClock;
      if (clock) try {
        const stamp = new Date(+env.now() - clock.extension * 3600000);
        const parts = new Intl.DateTimeFormat('en-US',{timeZone:clock.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(stamp);
        const partsByName = Object.fromEntries(parts.map(p => [p.type,p.value]));
        visible.clock = {...clock,today:[partsByName.year,partsByName.month,partsByName.day].join('-')};
        visible.history = correctionOptions(model);
      } catch (_) {
        // An invalid zone must not prevent ordinary logging or sync.
        visible.history = [];
      }
    }
    const result = await env.choose(visible, direct);
    if (!result) return null;
    if (!direct && visible.history && result.action === 'correction') return correctRecording(env,result.request);
    if (!direct && ['settings', 'sync'].includes(result.action)) return dispatch({action: result.action}, env);
    row = direct || visible.items.find(r => r.item.id === result.id);
    check(row && row.item.id === result.id, 'Invalid menu selection.');
    if (row.item.action === 'timer' && result.review) {
      check(!row.running && row.pending > 0 && row.pending === result.seconds, 'Time changed. Reopen the menu.');
      return sendTimer(env, {action:'timer_review', id:row.item.id, review:result.review, seconds:row.pending, ticket:row.ticket});
    }
    answers = result.answers;
  }
  const item = row.item;
  if (item.action === 'shortcut') {
    await env.run(installedName(item.shortcut), item.input || undefined);
    return 'Shortcut finished.';
  }
  if (item.action === 'timer') {
    return sendTimer(env, {action:'timer', id:item.id, command:command?.command || (row.running ? 'stop' : 'start')});
  }
  return submit(collectEntries(item, answers, model.metrics), env, {menu: !command});
}

// The form runs entirely in a local WebView. Only display data is passed in,
// and all user-provided strings are rendered as text nodes.
function showPage(model) {
  const root = document.getElementById('app');
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (text, fn, cls = 'row') => {
    const b = el('button', text, cls);
    b.type = 'button';
    // Never select on touch-down. Ignore a click synthesized after a drag,
    // even if this WebView delivers one after the scroll has ended.
    let start, dragged = false;
    b.onpointerdown = e => {
      start = [e.clientX, e.clientY];
      dragged = false;
    };
    const track = e => {
      if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) dragged = true;
    };
    b.onpointermove = track;
    b.onpointercancel = () => { start = null; dragged = true; };
    b.onpointerup = e => { track(e); start = null; };
    b.onkeydown = () => { dragged = false; };
    b.onclick = () => { if (!dragged) fn(); };
    return b;
  };
  let submitted = false;
  const send = value => {
    if (submitted) return;
    submitted = true;
    root.replaceChildren();
    if (value?.action === 'correction') root.append(el('p','Preparing your preview…'));
    completion(JSON.stringify(value));
  };
  const back = () => model.direct ? send(null) : menu();
  const cancel = () => button('Cancel', back, 'link');
  function form(row) {
    const f = el('form');
    f.onsubmit = e => {
      e.preventDefault();
      const answers = Object.fromEntries(new FormData(f));
      for (const prompt of row.prompts) {
        const v = answers[prompt.id].trim();
        if (!v || (prompt.type === 'number' && !Number.isFinite(Number(v))) ||
          (prompt.type === 'duration' && !/^-?\d{2,}:[0-5]\d:[0-5]\d$/.test(v))) {
          const field = f.elements.namedItem(prompt.id);
          field.setCustomValidity(prompt.type === 'duration' ? 'Use HH:MM:SS' : 'Enter a valid value.');
          field.reportValidity();
          return;
        }
      }
      send({id: row.id, answers});
    };
    for (const p of row.prompts) {
      const label = el('label', p.name);
      const input = el(p.type === 'text' ? 'textarea' : 'input');
      input.name = p.id;
      input.required = true;
      if (p.type === 'duration') input.placeholder = 'HH:MM:SS';
      if (p.type === 'number') input.inputMode = 'decimal';
      input.oninput = () => input.setCustomValidity('');
      label.append(input);
      f.append(label);
    }
    const save = el('button', 'Save', 'primary');
    save.type = 'submit';
    f.append(save, cancel());
    root.replaceChildren(el('h1', row.name), f);
    window.scrollTo(0, 0);
  }
  function review(row) {
    const seconds = row.pending;
    root.replaceChildren(el('h1', row.name), el('p', 'Check your Sheet first. ' + row.pendingLabel + ' is still pending.'),
      button('Submit pending time', () => send({id: row.id, review: 'submit', seconds}), 'primary'),
      ...(row.previousLabel ? [button('I verified ' + row.previousLabel + ' was recorded', () => send({id: row.id, review: 'confirmed', seconds}), 'row')] : []), cancel());
  }
  function correctionForm() {
    const clock = model.clock;
    const f = el('form');
    const field = (container, title, element) => {
      const label = el('label', title);
      label.append(element);
      container.append(label);
      return element;
    };
    const option = (select, title, value) => {
      const item = el('option', title);
      item.value = value;
      select.append(item);
    };
    const date = field(f, 'Tracking day · ' + clock.timezone, el('input'));
    date.type = 'date';
    date.required = true;
    date.max = date.value = clock.today;
    const choices = el('div', '', 'quick');
    const chooseDay = key => { date.value = key; };
    const yesterday = new Date(Date.parse(clock.today + 'T00:00:00Z') - 86400000).toISOString().slice(0,10);
    choices.append(button('Earlier today', () => chooseDay(clock.today), 'link'),
      button('Yesterday', () => chooseDay(yesterday), 'link'), button('Other date', () => {
        if (date.showPicker) date.showPicker(); else date.focus();
      }, 'link'));
    f.append(choices);
    const pick = field(f, 'Menu item or metric', el('select'));
    const items = model.history;
    for (const group of ['Menu items','All metrics']) {
      const list = el('optgroup');
      list.label = group;
      items.forEach((item,i) => { if (item.group === group) option(list,item.name,String(i)); });
      if (list.children.length) pick.append(list);
    }
    const op = field(f, 'Change', el('select'));
    option(op,'Log using recording rules','log');
    option(op,'Correct daily values','correct');
    option(op,'Remove daily values','remove');
    const fields = el('div');
    let values, time;
    function render() {
      fields.replaceChildren();
      const item = items[Number(pick.value)];
      values = [];
      time = null;
      if (op.value === 'remove') {
        fields.append(el('p','Clears the entire daily value for ' + item.fields.map(m => m.name).join(', ') + '.'));
        return;
      }
      if (item.fields.some(m => m.type === 'timestamp')) {
        time = field(fields,'Actual completion time',el('input'));
        time.type = 'time';
        time.required = true;
        if (clock.extension) fields.append(el('p','Times before the ' + clock.extension + 'h cutoff fall on the following calendar morning.'));
      }
      for (const m of item.fields) {
        if (m.type === 'timestamp') continue;
        const hint = op.value === 'log' && m.add ? ' · add' : '';
        const input = field(fields,m.name + hint,el(m.type === 'text' ? 'textarea' : 'input'));
        input.required = true;
        if (m.type === 'duration') input.placeholder = 'HH:MM:SS';
        if (m.type === 'number') input.inputMode = 'decimal';
        if (op.value === 'log' && m.value !== undefined) input.value = m.value;
        values.push(input);
      }
    }
    pick.onchange = op.onchange = render;
    render();
    const preview = el('button','Preview changes','primary');
    preview.type = 'submit';
    f.append(fields,preview,cancel());
    f.onsubmit = event => {
      event.preventDefault();
      let index = 0;
      const entries = items[Number(pick.value)].fields.map(m =>
        op.value === 'remove' || m.type === 'timestamp' ? [m.id] : [m.id,values[index++].value]);
      send({action:'correction',request:{day:date.value,operation:op.value,time:time?.value,entries}});
    };
    root.replaceChildren(el('h1','Log retroactively'),f);
    window.scrollTo(0,0);
  }
  function confirmCorrection(p) {
    const delta = n => (n > 0 ? '+' : '') + Number(n.toFixed(4));
    const display = v => v === '' ? 'empty' : String(v);
    root.replaceChildren(el('h1','Review correction'),
      el('p',p.day + ' · ' + p.timezone + (p.inserted ? ' · Insert missing day' : '')),
      el('p','Using current settings to recalculate ' + p.trackingDays + ' tracking columns through ' + p.through + '.'));
    for (const change of p.changes) {
      root.append(el('strong',change.name),el('p',display(change.previous) + ' → ' + display(change.value)));
      if (change.streakAfter != null) root.append(el('p','Latest streak  ' + display(change.streakBefore) + ' → ' + change.streakAfter));
    }
    root.append(el('p','Selected day  ' + delta(p.targetPointsDelta) + ' points'),
      el('p','Later days  ' + delta(p.pointsDelta-p.targetPointsDelta) + ' points'),
      el('strong','Total adjustment  ' + delta(p.pointsDelta) + ' points'));
    for (const warning of p.warnings) root.append(el('p',warning));
    root.append(button('Confirm correction', () => send(true),'primary'),button('Cancel',() => send(false),'link'));
    window.scrollTo(0,0);
  }
  function menu() {
    root.replaceChildren(el('div', new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}), 'date'), el('h1', 'OpenHabits'));
    if (model.preview) root.append(el('p', 'Preview menu · Logs go to your live Sheet.'));
    if (!model.ready) root.append(el('p', model.problem || 'Choose Sync OpenHabits to load your menu. Check OpenHabits settings if you are new here.'));
    else if (!model.fresh) root.append(el('p', 'Status out of date. Choose Sync OpenHabits to refresh completion.'));
    else if (!model.items.length) root.append(el('p', 'No menu items yet. Add one in the editor, then choose Sync OpenHabits.'));
    const list = el('div', undefined, 'list');
    let section = false;
    for (const row of model.items) {
      if (model.completedLast && row.move && !section) {
        list.append(el('h2', 'Completed'));
        section = true;
      }
      const select = () => {
        if (submitted) return;
        if (row.pending && !row.running) return review(row);
        if (row.prompts.length) return form(row);
        send({id: row.id});
      };
      const b = button('', select);
      const timer = row.action === 'timer';
      const icon = timer ? row.running ? '■' : '▶' : row.action === 'shortcut' ? '↗' : row.complete ? '✓' : '○';
      const suffix = timer ? row.running ? 'Stop' : row.pending ? 'Review' : 'Start' : row.prompts.length ? '›' : '';
      b.append(el('span', icon, 'icon'), el('span', row.name, 'label'), el('span', suffix, 'hint'));
      if (row.running) b.classList.add('running');
      if (row.complete) b.classList.add('complete');
      list.append(b);
    }
    root.append(list);
    if (model.history?.length) root.append(button('Log Retroactively',correctionForm,'link'));
    root.append(button('Sync OpenHabits', () => send({action: 'sync'}), 'link'),
      button('Settings', () => send({action: 'settings'}), 'link'));
  }
  if (model.review) confirmCorrection(model.review);
  else if (model.direct) form(model.items[0]);
  else menu();
}

const pageHTML = `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
<style>
:root{color-scheme:light dark;--bg:#f2f5f5;--fg:#152628;--sub:#54666b;--line:#dce5e4;--paper:white;--accent:#007567}
@media(prefers-color-scheme:dark){:root{--bg:#101719;--fg:#f5fafa;--sub:#a4b6ba;--line:#334144;--paper:#1c272b;--accent:#67ddc6}}
*{box-sizing:border-box} body{margin:0;color:var(--fg);background:var(--bg);font:17px -apple-system,system-ui,sans-serif}
main{max-width:38rem;margin:auto;padding:24px 16px calc(30px + env(safe-area-inset-bottom))}
h1{letter-spacing:-1px;font-size:32px;margin:4px 0 19px}h2,.date{font-size:14px;color:var(--sub);font-weight:600}
h2{padding:14px;margin:0;background:var(--bg)}p{font-size:15px;line-height:1.4;color:var(--sub)}
.list{overflow:hidden;border-radius:18px;margin-bottom:14px}button,form input,textarea{font:inherit;display:block;width:100%;padding:14px;border:0;color:inherit;background:var(--paper)}
button{cursor:pointer;min-height:50px;touch-action:manipulation} button:active{opacity:.55}
.row{display:flex;align-items:center;text-align:left;gap:12px;border-bottom:1px solid var(--line)}
.row:last-child{border:0}.label{flex:1;overflow-wrap:anywhere}.hint{font-size:15px;color:var(--sub)}
.icon{color:var(--accent);width:22px;text-align:center;font-weight:650}.complete .label{color:var(--sub)}
.running .hint,.running .icon{color:var(--accent);font-weight:600}
form input,textarea,.primary{border-radius:12px;margin-top:7px}form label{display:block;font-size:16px;font-weight:550;margin:16px 0}
form input,textarea{font-weight:400;font-size:18px;border:1px solid var(--line)}textarea{min-height:100px;resize:vertical}
.primary{background:var(--accent);color:var(--paper);font-weight:650;margin-bottom:6px}
.link{background:none;color:var(--accent);font-weight:550}
.quick{display:flex;gap:4px}.quick button{font-size:14px;padding:0 4px}
form select{display:block;max-width:100%;width:100%;padding:12px 8px;margin:6px 0;border-radius:10px;border:1px solid var(--line);font:inherit;background:var(--paper);color:var(--fg)}
main{overflow-wrap:anywhere}input[type=date],input[type=time]{min-width:0;max-width:100%}
</style></head><body><main id="app"></main></body></html>`;

function storage() {
  const fm = FileManager.iCloud();
  let root;
  try { root = fm.bookmarkedPath('Shortcuts'); } catch (_) {}
  check(root, 'Create a Scriptable file bookmark named Shortcuts for iCloud Drive/Shortcuts.');
  const dir = fm.joinPath(fm.joinPath(root, 'OpenHabits'), 'OpenHabits Metrics');
  function read(path) {
    if (!fm.fileExists(path)) return null;
    check(fm.isFileDownloaded(path), 'Download ' + fm.fileName(path, true) + ' in Files before opening the menu.');
    return JSON.parse(fm.readString(path));
  }
  return {
    configured: () => fm.fileExists(fm.joinPath(dir, 'settings.json')),
    async prepare() {
      const paths = [fm.joinPath(dir, 'lockoutCache.json'), fm.joinPath(dir, TIMER_FILE), fm.joinPath(dir, OLD_MENU_TIMERS),
        fm.joinPath(fm.documentsDirectory(), PREVIEW_FILE)];
      for (const path of paths) {
        if (fm.fileExists(path) && !fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path);
      }
    },
    read: name => read(fm.joinPath(dir, name)),
    preview: () => read(fm.joinPath(fm.documentsDirectory(), PREVIEW_FILE))
  };
}

async function runShortcut(name, input) {
  const url = new CallbackURL('shortcuts://x-callback-url/run-shortcut');
  url.addParameter('name', name);
  if (input !== undefined) {
    url.addParameter('input', 'text');
    url.addParameter('text', input);
  }
  const response = await url.open();
  return response?.result;
}

// Scriptable has no WebView.dismiss(). Ask it to replace this presentation
// with an empty run. Never pass the incoming request or any metric data.
function finishSheet() {
  try {
    Safari.open('scriptable:///run/' + encodeURIComponent(Script.name()) + '?finish=1');
  } catch (_) {
    // A host unable to dismiss must never cause another submission.
  }
}

async function launch(raw, tap) {
  let closed, view, dismissed = false;
  const env = {
    now: () => new Date(), run: runShortcut, tap,
    async choose(model, direct) {
      const items = (direct ? [direct] : model.items).map(row => ({
        id: row.item.id, action: row.item.action, name: row.name, prompts: row.prompts, move: row.move,
        complete: row.complete, running: row.running, pending: row.pending, pendingLabel: duration(row.pending || 0),
        previousLabel: row.unconfirmed ? duration(row.unconfirmed) : null
      }));
      const data = JSON.stringify({...model, metrics: undefined, items, direct: !!direct, tap});
      view = new WebView();
      await view.loadHTML(pageHTML);
      const chosen = view.evaluateJavaScript('(' + showPage.toString() + ')(' + data + ')', true);
      closed = view.present(false).then(() => { dismissed = true; return null; });
      const result = await Promise.race([chosen, closed]);
      return result ? JSON.parse(result) : null;
    },
    async review(review) {
      if (dismissed) return false;
      const data = JSON.stringify({review});
      const chosen = view.evaluateJavaScript('(' + showPage.toString() + ')(' + data + ')', true);
      return await Promise.race([chosen, closed]) === 'true';
    }
  };
  let message, failed = false;
  try {
    env.store = storage();
    message = await dispatch(raw, env);
  } catch (error) {
    failed = true;
    message = error.message || 'OpenHabits could not finish. Check the Sheet before trying again.';
  }
  // No results page. Preserve warnings and timer/sync feedback outside the
  // sheet, even if the caller has already dismissed it.
  try {
    if (message && (failed || ![RECORDED, 'Settings closed.', 'Shortcut finished.'].includes(message))) {
      const n = new Notification();
      n.title = failed ? 'Check OpenHabits' : 'OpenHabits';
      n.body = message;
      await n.schedule();
    }
  } catch (_) {
    // Notification permissions should never re-open the logger or replay a write.
    console.warn('OpenHabits could not display its notification. Check the Sheet before retrying.');
  } finally {
    if (closed && !dismissed) finishSheet();
  }
}

if (typeof Script !== 'undefined') {
  // The dismissal URL must exit before reading files or dispatching commands.
  if (args.queryParameters?.finish !== '1') {
    // A fixed prefix keeps the native URL Encode action nonempty on manual runs.
    const request = args.queryParameters?.request;
    const input = request === undefined ? args.shortcutParameter :
      request.startsWith('v1:') ? request.slice(3) : 'invalid request';
    await launch(input, args.queryParameters?.tap === '1');
  }
  Script.complete();
}
