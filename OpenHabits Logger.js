// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: tasks;

// Optional foreground client. Existing shortcuts and Runtime never import this file.
// Only Insights and Update Lockout Cache talk to the deployment.
const TIMER_FILE = 'loggerTimers.json';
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

function buildModel(cache, preview, timers, now) {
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
        prompts.push({id: m.metricID, name: m.prompt || m.displayName || m.metricID, type: m.dataType});
      }
    }
    const status = cache?.reminderState?.byID?.[key];
    const complete = !!primary && !timer && primary.recordType !== 'add' && fresh &&
      status?.found !== false && status?.complete === true;
    const running = timer && !!timers[key]?.started;
    const pending = timer ? timers[key]?.pendingSeconds || 0 : 0;
    const name = item.name?.trim() || primary?.displayName || item.shortcut || item.id;
    result.items.push({item, name, prompts, complete, running, pending, unconfirmed: timer ? timers[key]?.unconfirmed || 0 : 0});
  }
  result.ready = true;
  result.completedLast = menu.completedLast === true;
  if (result.completedLast) {
    result.items = result.items.filter(row => !row.complete).concat(result.items.filter(row => row.complete));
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
function failures(entries, response, timer = false) {
  const results = Array.isArray(response?.metricsByID) ? response.metricsByID : [];
  return entries.flatMap(([id]) => {
    const matches = results.filter(r => r && r.metricID === id);
    const row = matches.length === 1 ? matches[0] : null;
    const accepted = row && (row.status === 'written' || (!timer && row.status === 'kept_first'));
    if (response?.ok === true && accepted && row.found !== false &&
        (row.errors === undefined || (Array.isArray(row.errors) && !row.errors.length))) return [];
    const reason = Array.isArray(row?.errors) && row.errors.length ? row.errors.join(', ') :
      accepted ? 'unconfirmed' : row?.status || 'unconfirmed';
    return [id + ' (' + reason + ')'];
  });
}

function pad(n) { return String(n).padStart(2, '0'); }
function duration(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':');
}

function updateTimer(store, item, command, now) {
  const state = store.read(TIMER_FILE) ?? {};
  check(typeof state === 'object' && !Array.isArray(state), 'Invalid logger timer file.');
  const id = item.metricID;
  const old = Object.prototype.hasOwnProperty.call(state, id) ? state[id] : {};
  check(old && typeof old === 'object' && !Array.isArray(old) && (!old.started || Number.isFinite(Date.parse(old.started))) &&
    (old.pendingSeconds === undefined || (Number.isSafeInteger(old.pendingSeconds) && old.pendingSeconds >= 0)),
    'Invalid timer state. Check ' + TIMER_FILE + '.');
  const running = !!old.started;
  if ((running && command === 'start') || (!running && command === 'stop')) return null;
  const start = !running || command === 'start_overwrite';
  const startTime = start ? now.toISOString() : old.started;
  const elapsedSeconds = start ? 0 : Math.floor((now - Date.parse(startTime)) / 1000);
  check(elapsedSeconds >= 0, 'The timer starts in the future. Check the device clock.');
  const prior = old.pendingSeconds || 0;
  const pendingSeconds = prior + elapsedSeconds;
  // Save the current interval before invoking any other shortcut.
  state[id] = {started: start ? startTime : null, pendingSeconds,
    // A later interval must not be cleared by confirmation of an older one.
    unconfirmed: old.unconfirmed || (start || prior ? 0 : elapsedSeconds)};
  store.write(TIMER_FILE, state);
  return {start, prior, pendingSeconds, details: {
    metricID: id, action: start ? 'start' : 'stop', startTime,
    endTime: start ? null : now.toISOString(), elapsedSeconds
  }};
}

function clearSeconds(store, id, submitted) {
  const state = store.read(TIMER_FILE);
  check(Number.isSafeInteger(state?.[id]?.pendingSeconds) && state[id].pendingSeconds >= submitted,
    'Timer changed while saving. Verify the Sheet before resubmitting.');
  state[id].pendingSeconds -= submitted;
  state[id].unconfirmed = 0;
  store.write(TIMER_FILE, state);
}

function installedName(name) {
  check(typeof name === 'string' && name.trim() && name.trim().toLowerCase() !== 'openhabits', 'Invalid or recursive shortcut name.');
  return name.trim();
}

async function submit(entries, env, timed = false) {
  let response;
  try {
    const result = await env.run('Insights', JSON.stringify(entries));
    response = typeof result === 'string' ? JSON.parse(result) : result;
  } catch (_) {
    throw new Error('No confirmation from Insights. Check the Sheet before retrying.' + (timed ? ' Time retained.' : ''));
  }
  const failed = failures(entries, response, timed);
  check(!failed.length, 'Check the Sheet for ' + failed.join(', ') + '. Do not repeat confirmed entries.' + (timed ? ' Time retained.' : ''));
  return RECORDED;
}

async function runTimer(row, command, env) {
  const {item, name} = row;
  const id = item.metricID;
  const change = updateTimer(env.store, item, command, env.now());
  if (!change) return command === 'start' ? 'Already running' : 'Already stopped';
  const {start, prior, pendingSeconds, details} = change;
  const hook = start ? item.onStart : item.onStop;
  let warning = '';
  if (hook) {
    try { await env.run(installedName(hook), JSON.stringify({...details, displayName: name})); }
    catch (_) { warning = ' Check the ' + hook + ' shortcut.'; }
  }
  if (start) return name + ' started.' + warning;
  if (!pendingSeconds) return 'No elapsed seconds.' + warning;
  // An earlier timeout may have reached the server. Never resend uncertain
  // additive time automatically. Review it from the menu before continuing.
  if (prior) return 'Time retained. Review pending time in the menu before submitting.' + warning;
  await submit([[id, duration(pendingSeconds)]], env, true);
  clearSeconds(env.store, id, pendingSeconds);
  return name + ' · ' + duration(pendingSeconds) + ' recorded.' + warning;
}

async function reviewTime(row, choice, seconds, env) {
  const id = row.item.metricID;
  const current = env.store.read(TIMER_FILE)?.[id];
  check(!current?.started && seconds > 0 && seconds === current?.pendingSeconds, 'Time changed. Reopen the menu.');
  if (choice === 'submit') {
    const state = env.store.read(TIMER_FILE);
    state[id].unconfirmed = seconds;
    env.store.write(TIMER_FILE, state);
    await submit([[id, duration(seconds)]], env, true);
    clearSeconds(env.store, id, seconds);
    return 'Pending time recorded.';
  }
  check(choice === 'confirmed' && current.unconfirmed > 0, 'Invalid review action.');
  clearSeconds(env.store, id, current.unconfirmed);
  return seconds > current.unconfirmed ? 'Previous time confirmed. Reopen the menu to submit the remaining interval.' : 'Pending time confirmed.';
}

function readModel(env) {
  const cache = env.store.read('lockoutCache.json');
  return buildModel(cache, cache?.loggerMenu ? null : env.store.preview(),
    env.store.read(TIMER_FILE) || {}, env.now());
}

async function dispatch(raw, env) {
  let command = parseInput(raw);
  if (!command && !env.store.configured()) command = {action: 'settings'};
  if (command?.action === 'settings') {
    await env.run('Insights');
    return 'Settings closed.';
  }
  if (command?.action === 'sync') {
    let before;
    try { before = env.store.read('lockoutCache.json')?.generatedAtISO; } catch (_) {}
    await env.run('Update Lockout Cache');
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
    const result = await env.choose(model, direct);
    if (!result) return null;
    if (!direct && ['settings', 'sync'].includes(result.action)) return dispatch({action: result.action}, env);
    row = direct || model.items.find(r => r.item.id === result.id);
    check(row && row.item.id === result.id, 'Invalid menu selection.');
    if (row.item.action === 'timer' && result.review) return reviewTime(row, result.review, result.seconds, env);
    answers = result.answers;
  }
  const item = row.item;
  if (item.action === 'shortcut') {
    await env.run(installedName(item.shortcut), item.input || undefined);
    return 'Shortcut finished.';
  }
  if (item.action === 'timer') return runTimer(row, command?.command || (row.running ? 'stop' : 'start'), env);
  return submit(collectEntries(item, answers, model.metrics), env);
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
    b.onclick = fn;
    return b;
  };
  // Use a real tap for WebKit's switch haptic. With no switch support the
  // same label and change handler still work as an ordinary checkbox.
  const metricButton = (name, select) => {
    const tap = el('input', undefined, 'tap');
    tap.type = 'checkbox';
    tap.setAttribute('switch', '');
    tap.setAttribute('role', 'button');
    tap.setAttribute('aria-label', name);
    tap.onchange = select;
    tap.onkeydown = e => {
      if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault();
        select();
      }
    };
    const row = el('label', undefined, 'row metric');
    row.append(tap);
    return row;
  };
  let submitted = false;
  const send = value => {
    if (submitted) return;
    submitted = true;
    root.replaceChildren(el('h1', value ? 'Working…' : 'Canceled'), el('p', value ? 'Wait for confirmation.' : 'No entries sent.'));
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
  function menu() {
    root.replaceChildren(el('div', new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}), 'date'), el('h1', 'OpenHabits'));
    if (model.preview) root.append(el('p', 'Preview menu · Logs go to your live Sheet.'));
    if (!model.ready) root.append(el('p', model.problem || 'Choose Sync OpenHabits to load your menu. Check Insights settings if you are new here.'));
    else if (!model.fresh) root.append(el('p', 'Status out of date. Choose Sync OpenHabits to refresh completion.'));
    else if (!model.items.length) root.append(el('p', 'No menu items yet. Add one in the editor, then choose Sync OpenHabits.'));
    const list = el('div', undefined, 'list');
    let section = false;
    for (const row of model.items) {
      if (model.completedLast && row.complete && !section) {
        list.append(el('h2', 'Completed'));
        section = true;
      }
      const select = () => {
        if (submitted) return;
        if (row.pending && !row.running) return review(row);
        if (row.prompts.length) return form(row);
        send({id: row.id});
      };
      const b = row.action === 'log' ? metricButton(row.name, select) : button('', select);
      const timer = row.action === 'timer';
      const icon = timer ? row.running ? '■' : '▶' : row.action === 'shortcut' ? '↗' : row.complete ? '✓' : '○';
      const suffix = timer ? row.running ? 'Stop' : row.pending ? 'Review' : 'Start' : row.prompts.length ? '›' : '';
      b.append(el('span', icon, 'icon'), el('span', row.name, 'label'), el('span', suffix, 'hint'));
      if (row.running) b.classList.add('running');
      if (row.complete) b.classList.add('complete');
      list.append(b);
    }
    root.append(list, button('Sync OpenHabits', () => send({action: 'sync'}), 'link'),
      button('Settings', () => send({action: 'settings'}), 'link'));
  }
  if (model.direct) form(model.items[0]); else menu();
}

const pageHTML = `<!doctype html><html lang="en"><head>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
<style>
:root{color-scheme:light dark;--bg:#f2f5f5;--fg:#152628;--sub:#54666b;--line:#dce5e4;--paper:white;--accent:#007567}
@media(prefers-color-scheme:dark){:root{--bg:#101719;--fg:#f5fafa;--sub:#a4b6ba;--line:#334144;--paper:#1c272b;--accent:#67ddc6}}
*{box-sizing:border-box} body{margin:0;color:var(--fg);background:var(--bg);font:17px -apple-system,system-ui,sans-serif}
main{max-width:38rem;margin:auto;padding:24px 16px calc(30px + env(safe-area-inset-bottom))}
h1{letter-spacing:-1px;font-size:32px;margin:4px 0 19px}h2,.date{font-size:14px;color:var(--sub);font-weight:600}
h2{padding:14px;margin:0;background:var(--bg)}p{font-size:15px;line-height:1.4;color:var(--sub)}
.list{overflow:hidden;border-radius:18px;margin-bottom:14px}button,.metric,form input,textarea{font:inherit;display:block;width:100%;padding:14px;border:0;color:inherit;background:var(--paper)}
button,.metric{cursor:pointer;min-height:50px;touch-action:manipulation} button:active,.metric:active{opacity:.55}
.metric{position:relative;overflow:hidden}.metric:focus-within{outline:2px solid var(--accent);outline-offset:-3px}
.tap{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.row{display:flex;align-items:center;text-align:left;gap:12px;border-bottom:1px solid var(--line)}
.row:last-child{border:0}.label{flex:1;overflow-wrap:anywhere}.hint{font-size:15px;color:var(--sub)}
.icon{color:var(--accent);width:22px;text-align:center;font-weight:650}.complete .label{color:var(--sub)}
.running .hint,.running .icon{color:var(--accent);font-weight:600}
form input,textarea,.primary{border-radius:12px;margin-top:7px}form label{display:block;font-size:16px;font-weight:550;margin:16px 0}
form input,textarea{font-weight:400;font-size:18px;border:1px solid var(--line)}textarea{min-height:100px;resize:vertical}
.primary{background:var(--accent);color:var(--paper);font-weight:650;margin-bottom:6px}
.link{background:none;color:var(--accent);font-weight:550}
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
      const paths = [fm.joinPath(dir, 'lockoutCache.json'), fm.joinPath(dir, TIMER_FILE),
        fm.joinPath(fm.documentsDirectory(), PREVIEW_FILE)];
      for (const path of paths) {
        if (fm.fileExists(path) && !fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path);
      }
    },
    read: name => read(fm.joinPath(dir, name)),
    preview: () => read(fm.joinPath(fm.documentsDirectory(), PREVIEW_FILE)),
    write(name, state) {
      check(name === TIMER_FILE, 'Unexpected logger file.');
      fm.writeString(fm.joinPath(dir, name), JSON.stringify(state));
    }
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

// Runs in the WebView. Confirmed logs can finish immediately. Leave other
// results (especially partial writes and pending time) on screen to read.
function showResult(message, failed, acknowledge) {
  const app = document.getElementById('app');
  const title = document.createElement('h1');
  title.textContent = failed ? 'Check OpenHabits' : 'OpenHabits';
  const detail = document.createElement('p');
  detail.textContent = message;
  detail.setAttribute('role', failed ? 'alert' : 'status');
  app.replaceChildren(title, detail);
  if (acknowledge) {
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'primary';
    done.textContent = 'Done';
    done.onclick = () => {
      done.disabled = true;
      completion(true);
    };
    app.append(done);
  }
}

// Scriptable has no WebView.dismiss(). Ask it to replace this presentation
// with an empty run. Never pass the incoming request or any metric data.
function finishSheet() {
  try {
    Safari.open('scriptable:///run/' + encodeURIComponent(Script.name()) + '?finish=1');
  } catch (_) {
    // The result is already visible. A host that cannot close the sheet
    // must never turn a confirmed write into an error or another submission.
  }
}

async function launch(raw) {
  let view, closed, dismissed = false;
  const env = {
    now: () => new Date(), run: runShortcut,
    async choose(model, direct) {
      const items = (direct ? [direct] : model.items).map(row => ({
        id: row.item.id, action: row.item.action, name: row.name, prompts: row.prompts,
        complete: row.complete, running: row.running, pending: row.pending, pendingLabel: duration(row.pending || 0),
        previousLabel: row.unconfirmed ? duration(row.unconfirmed) : null
      }));
      const data = JSON.stringify({...model, metrics: undefined, items, direct: !!direct});
      view = new WebView();
      await view.loadHTML(pageHTML);
      const chosen = view.evaluateJavaScript('(' + showPage.toString() + ')(' + data + ')', true);
      closed = view.present(false).then(() => { dismissed = true; return null; });
      const result = await Promise.race([chosen, closed]);
      return result ? JSON.parse(result) : null;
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
  if (closed && !dismissed) {
    if (message) {
      const acknowledge = failed || message !== RECORDED;
      const code = '(' + showResult.toString() + ')(' + JSON.stringify(message) + ',' + failed + ',' + acknowledge + ')';
      await Promise.race([view.evaluateJavaScript(code, acknowledge), closed]);
    }
    if (!dismissed) finishSheet();
  } else if (message && failed && !dismissed) {
    const alert = new Alert();
    alert.title = 'Check OpenHabits';
    alert.message = message;
    alert.addAction('OK');
    await alert.presentAlert();
  } else if (message && (failed || message !== RECORDED)) {
    const n = new Notification();
    n.title = failed ? 'Check OpenHabits' : 'OpenHabits';
    n.body = message;
    await n.schedule();
  }
}

if (typeof Script !== 'undefined') {
  // The dismissal URL must exit before reading files or dispatching commands.
  if (args.queryParameters?.finish !== '1') {
    // A fixed prefix keeps the native URL Encode action nonempty on manual runs.
    const request = args.queryParameters?.request;
    const input = request === undefined ? args.shortcutParameter :
      request.startsWith('v1:') ? request.slice(3) : 'invalid request';
    await launch(input);
  }
  Script.complete();
}
