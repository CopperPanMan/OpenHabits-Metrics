// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: tasks;

// Foreground menu client. Runtime invokes it only for interactive work.
// Native Shortcuts owns writes. Foreground reads stay in Scriptable so a
// preview, settings check or chart never crosses an app-switch boundary.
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
  const today = trackingDay(cache?.correctionClock,now);
  const sameDay = today ? trackingDay(cache.correctionClock,new Date(cache.generatedAtISO || stamp)) === today :
    stamp.toDateString() === now.toDateString();
  if (cache?.virtualDay?.enabled && !(Date.parse(cache.virtualDay.windowStartISO) <= +now &&
      +now < Date.parse(cache.virtualDay.windowEndISO))) return false;
  return cache?.ok === true && age >= 0 && age <= 5 * 3600000 && sameDay && (!saved || saved === zone);
}

// Only show totals for the active tracking day. The cache may still be
// fresh by age when the Sheet's carryover window has just closed.
function trackingDay(clock, stamp) {
  if (!clock?.timezone || !Number.isFinite(clock.extension)) return null;
  const shifted = new Date(+stamp - clock.extension*3600000);
  if (!Number.isFinite(+shifted)) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US',{timeZone:clock.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(shifted);
    const p = Object.fromEntries(parts.map(v=>[v.type,v.value]));
    return [p.year,p.month,p.day].join('-');
  } catch (_) { return null; }
}

function recordedTime(entry) {
  if (!entry?.found) return '';
  const time = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(entry.displayValue || entry.value);
  const seconds = time ? Number(time[1])*3600 + Number(time[2])*60 + Number(time[3]) :
    Number.isFinite(entry.rawValue) ? Math.round(entry.rawValue*86400) : null;
  if (seconds===null || seconds<0) return '';
  const hours = Math.floor(seconds/3600), minutes = Math.floor(seconds/60)%60;
  return (hours ? hours+'h ' : '') + (hours || minutes ? minutes+'m' : seconds+'s');
}

// Calculate from the last confirmed tracking day. Do not use virtual task
// values here: those may combine two physical Sheet columns during travel.
function pointPreview(item, metrics, menu, statuses, now, complete) {
  if (menu.showPoints === false || item.action === 'shortcut') return '';
  const fields = item.action === 'timer' ? [item] : item.fields;
  let delta = 0, earned = 0, unknown = false, approximate = false;
  const format = n => Number(n.toFixed(3)).toString();
  const unit = value => Math.abs(Number(value)) === 1 ? ' pt' : ' pts';
  for (const field of fields) {
    const id = field.metricID, m = metrics.get(id), status = statuses?.[id];
    const score = menu.scores?.[id];
    // Older deployments only expose rounded reminder rates. Never infer
    // an overwrite balance for a variable quantity from those rates.
    const rate = score ? score.rate : status?.points;
    if (!status || status.found === false) { unknown = true; continue; }
    if (!Number.isFinite(rate) || (!rate && !score?.earned)) continue;
    if (!score) approximate = true;
    const quantity = (m.dataType === 'number' && m.inputMode !== 'completion') || m.dataType === 'duration';
    const add = m.recordType === 'add' && (m.dataType === 'number' || m.dataType === 'duration');
    let prior = score?.earned;
    if (!score && !status.complete) prior = 0;
    if (!score && status.complete && !quantity) prior = rate;
    if (!add && Number.isFinite(prior)) earned += prior;
    const deadline = status.dueProperties?.dueAtISO;
    if ((score ? score.dueBy : !!deadline) && now > Date.parse(deadline)) {
      if (score?.dueBy && m.dataType === 'timestamp' && m.recordType === 'overwrite') delta -= prior;
      continue;
    }
    if (m.recordType === 'keep_first' && status.complete) continue;

    let units = 1;
    if (quantity) {
      if (field.value === undefined) {
        if (fields.length !== 1) { unknown = true; continue; }
        const hourly = m.dataType === 'duration';
        const value = format(rate * (hourly ? 60 : 1));
        return value === '0' ? '' : (approximate ? '≈' : '') + value + unit(value) + (hourly ? '/hr' : '/unit');
      }
      if (m.dataType === 'duration') {
        const [h,min,sec] = String(field.value).replace(/^-/, '').split(':').map(Number);
        units = (String(field.value).startsWith('-') ? -1 : 1) * Math.round((h*3600 + min*60 + sec)/60);
      } else units = field.value;
    }
    if (!add && !Number.isFinite(prior)) { unknown = true; continue; }
    delta += units * rate - (add ? 0 : prior);
  }
  const past = complete && !unknown && format(delta) === '0';
  const value = format(past ? earned : delta);
  if (value === '0' || !Number.isFinite(Number(value))) return '';
  return (approximate ? '≈' : '') + (!past && delta > 0 ? '+' : '') + value + unit(value) + (unknown ? ' + …' : '');
}

function buildModel(cache, preview, timers, now, previous = {}) {
  const menu = cache?.loggerMenu ?? preview;
  const fresh = isFresh(cache, now);
  const result = { preview: !cache?.loggerMenu && !!preview, fresh, ready: false,
    completedLast: false, items: [], metrics: new Map() };
  if (!menu) return result;
  if (fresh && !result.preview) {
    const pointRow = Object.values(cache.reminderState?.byID || {}).find(r=>Number.isFinite(r?.todayPoints));
    if (pointRow) result.todayPoints = pointRow.todayPoints;
  }
  check(menu.version === 1 && Array.isArray(menu.items) && Array.isArray(menu.metrics), 'Unsupported menu. Sync OpenHabits.');
  for (const metric of menu.metrics) {
    check(metric && typeof metric.metricID === 'string' && !result.metrics.has(metric.metricID) &&
      ['number', 'text', 'timestamp', 'duration'].includes(metric.dataType), 'Invalid metric in menu.');
    result.metrics.set(metric.metricID, metric);
  }
  const statuses = cache?.reminderState?.byID;
  const current = fresh && !result.preview;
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
    const required = fields.filter(f => result.metrics.get(f.metricID).recordType !== 'add');
    const complete = current && required.length > 0 && required.every(({metricID}) => {
      const status = statuses?.[metricID];
      return status?.found !== false && status?.complete === true;
    });
    const points = current ? pointPreview(item, result.metrics, menu, statuses, now, complete) : '';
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
    const logged = timer && current ? recordedTime(cache.metricState?.allByID?.[key]) : '';
    result.items.push({item, name, prompts, points, complete, move, running, logged, pending, unconfirmed: unconfirmed <= pending ? unconfirmed : 0, ticket: receipt?.ticket || ""});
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
    let reply;
    try {
      const result = action === 'correction_preview' && env.preview ?
        await env.preview(request) : await env.run(LAUNCHER, JSON.stringify({action,request,token}));
      reply = typeof result === 'string' ? JSON.parse(result) : result;
    } catch (_) {
      throw new Error(token ? 'Correction unconfirmed. Check the Sheet before retrying.' :
        'Could not load the preview. Nothing was saved. Check the connection and try again.');
    }
    check(reply?.ok === true, Array.isArray(reply?.errors) && reply.errors.join(' ') ||
      (token ? 'Correction unconfirmed. Check the Sheet before retrying.' : 'Preview failed. Nothing was saved.'));
    return reply;
  }
  let response;
  try { response = await call('correction_preview'); }
  catch (error) {
    if (!env.previewError) throw error;
    return env.previewError(error.message);
  }
  const {preview,token} = response;
  check(Array.isArray(preview?.changes) && preview.changes.length && typeof token === 'string' && token,
    'The preview was incomplete. Nothing was saved. Check the web app version and preview again.');
  const decision = await env.review(preview);
  if (decision !== true) return decision === 'menu' || decision === 'edit' ? decision : null;
  if (request.calendarDate) request = {...request,day:preview.day};
  const reply = await call('correction_apply',token);
  check(reply.applied === true, 'Check the Sheet before retrying.');
  return RECORDED;
}

async function dispatch(raw, env) {
  let command = parseInput(raw);
  if (!command && !env.store.configured()) command = {action: 'settings'};
  if (command?.action === 'settings') {
    if (env.settings) {
      if (!await env.settings()) return env.store.configured() ? dispatch(null,env) : null;
      env.banner = 'Connected. Settings saved and menu refreshed.' + (env.calendarWarning || '');
      return dispatch(null,env);
    }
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
        const today = trackingDay(clock,env.now());
        check(today,'Invalid tracking clock.');
        visible.clock = {...clock,today};
        const calendar = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:clock.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(env.now()).map(p=>[p.type,p.value]));
        visible.clock.calendarToday = [calendar.year,calendar.month,calendar.day].join('-');
        visible.history = correctionOptions(model);
      } catch (_) {
        // An invalid zone must not prevent ordinary logging or sync.
        visible.history = [];
      }
    }
    visible.progress = !direct && !!env.progress && env.store.configured();
    visible.banner = env.banner;
    let result = await env.choose(visible, direct);
    // Edits stay in this WebView with the same item order. Only a new
    // preview can produce a new confirmation token.
    while (!direct && visible.history && result?.action === 'correction') {
      const next = await correctRecording(env,result.request);
      if (next === 'menu') return dispatch(null,env);
      if (next !== 'edit') return next;
      result = await env.choose({...visible,draft:{item:result.item,request:result.request}});
    }
    if (!result) return null;
    if (result.action === 'menu') return dispatch(null,env);
    if (!direct && result.action === 'progress' && visible.progress) {
      if (!await env.progress()) return null;
      env.banner = '';
      return dispatch(null,env);
    }
    if (!direct && result.action === 'sync' && env.sync) {
      try {
        const warning = await env.sync();
        env.banner = 'Synced just now.' + (warning || '');
      } catch (_) {
        env.banner = 'Sync failed. Check your connection or Settings. Your saved menu is unchanged.';
      }
      return dispatch(null,env);
    }
    if (!direct && result.action === 'settings' && env.settings) {
      env.banner = await env.settings() ? 'Connected. Settings saved and menu refreshed.' + (env.calendarWarning || '') : '';
      return dispatch(null,env);
    }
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
    if (value?.action === 'sync') root.append(el('p','Syncing OpenHabits…'));
    if (model.setup && value && !value.reveal) root.append(el('p','Testing connection…'));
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
    f.append(save);
    if (model.direct) f.append(button('‹ Back',()=>send({action:'menu'}),'link'));
    f.append(cancel());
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
    const dateCaption = date.parentElement.firstChild;
    date.type = 'date';
    date.required = true;
    date.max = date.value = clock.today;
    const choices = el('div', '', 'quick');
    const chooseDay = key => { date.value = key; };
    choices.append(button('Earlier today', () => chooseDay(date.max), 'link'),
      button('Yesterday', () => chooseDay(new Date(Date.parse(date.max + 'T00:00:00Z') - 86400000).toISOString().slice(0,10)), 'link'), button('Other date', () => {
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
    option(op,'Overwrite','correct');
    option(op,'Erase','remove');
    const fields = el('div');
    let values, time;
    function render() {
      fields.replaceChildren();
      const item = items[Number(pick.value)];
      values = [];
      time = null;
      const timed = op.value !== 'remove' && item.fields.some(m => m.type === 'timestamp');
      const oldMax = date.max;
      date.max = timed ? clock.calendarToday : clock.today;
      if (date.value === oldMax || date.value > date.max) date.value = date.max;
      dateCaption.textContent = (timed ? 'Actual calendar date' : 'Tracking day') + ' · ' + clock.timezone;
      if (op.value === 'remove') {
        fields.append(el('p','Clears the entire daily value for ' + item.fields.map(m => m.name).join(', ') + '.'));
        return;
      }
      if (item.fields.some(m => m.type === 'timestamp')) {
        time = field(fields,'Actual completion time',el('input'));
        time.type = 'time';
        time.required = true;
        if (clock.extension) fields.append(el('p','Use the date it happened. The preview applies the ' + clock.extension + '-hour carryover to the whole group.'));
      }
      if (op.value === 'correct') fields.append(el('p','Replaces the entire daily value for each selected metric.'));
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
    const draft = model.draft;
    if (draft) {
      pick.value = String(draft.item);
      op.value = draft.request.operation;
    }
    render();
    if (draft) {
      const r = draft.request;
      date.value = r.calendarDate || r.day;
      if (time) time.value = r.time;
      const prior = r.entries.filter(e=>e.length > 1);
      values.forEach((input,i)=>{ input.value = prior[i]?.[1] ?? ''; });
    }
    const preview = el('button','Preview changes','primary');
    preview.type = 'submit';
    f.append(fields,preview,cancel());
    f.onsubmit = event => {
      event.preventDefault();
      let index = 0;
      const entries = items[Number(pick.value)].fields.map(m =>
        op.value === 'remove' || m.type === 'timestamp' ? [m.id] : [m.id,values[index++].value]);
      send({action:'correction',item:Number(pick.value),request:{...(time ? {calendarDate:date.value,time:time.value} : {day:date.value}),operation:op.value,entries}});
    };
    root.replaceChildren(el('h1','Log retroactively'),f);
    window.scrollTo(0,0);
  }
  function confirmCorrection(p) {
    const delta = n => (n > 0 ? '+' : '') + Number(n.toFixed(4));
    const display = v => v === '' ? 'empty' : String(v);
    const edit = button('‹ Back',()=>send('edit'),'link');
    const discard = button('Cancel',()=>send('menu'),'link');
    window.scrollTo(0,0);
    if (p.error) {
      root.replaceChildren(el('h1','Check your entry'),el('p',p.error,'problem'),edit,discard);
      return;
    }
    root.replaceChildren(el('h1','Review correction'),
      el('p',p.actual ? p.actual + ' · ' + p.timezone : p.timezone),
      el('strong','Tracking day ' + p.day + (p.inserted ? ' · Insert missing day' : '')),
      el('p','Using current settings to recalculate ' + p.trackingDays + ' tracking columns through ' + p.through + '.'));
    for (const change of p.changes) {
      root.append(el('strong',change.name),el('p',display(change.previous) + ' → ' + display(change.value)));
      if (change.streakAfter != null) root.append(el('p','Current streak  ' + display(change.streakBefore) + ' → ' + change.streakAfter + (change.streakAfter === 1 ? ' day' : ' days')));
    }
    root.append(el('p','Selected day  ' + delta(p.targetPointsDelta) + ' points'),
      el('p','Later days  ' + delta(p.pointsDelta-p.targetPointsDelta) + ' points'),
      el('strong','Total adjustment  ' + delta(p.pointsDelta) + ' points',p.pointsDelta>0?'earned':p.pointsDelta<0?'negative':''));
    for (const warning of p.warnings) root.append(el('p',warning));
    root.append(button('Confirm correction', () => send(true),'primary'),edit,discard);
  }
  function settings() {
    const s = model.setup;
    const f = el('form'), id = el('input'), secret = el('input');
    id.required = true;
    id.value = s.id;
    id.placeholder = 'Web App ID or deployment URL';
    id.autocapitalize = 'none';
    id.spellcheck = false;
    secret.type = 'password';
    secret.autocomplete = 'new-password';
    secret.placeholder = 'Enter your secret';
    const label = el('label','Web App ID'), pass = el('label','Secret');
    label.append(id); pass.append(secret);
    let changing = !s.saved, timeout;
    const eye = button('',()=>{
      if (secret.type === 'text') return hide();
      if (secret.disabled) {
        // Request the saved value only for an explicit tap on this connection.
        leave({reveal:true,id:s.id});
      } else reveal();
    },'eye');
    function hide() {
      if (timeout) clearTimeout(timeout);
      secret.type = 'password';
      if (secret.disabled) secret.value = '';
      eye.setAttribute('aria-label','Show secret');
      eye.setAttribute('aria-pressed','false');
    }
    function reveal() {
      secret.type = 'text';
      eye.setAttribute('aria-label','Hide secret');
      eye.setAttribute('aria-pressed','true');
      timeout = setTimeout(hide,20000);
      document.onvisibilitychange = () => { if (document.hidden) hide(); };
      window.onpagehide = hide;
    }
    function leave(value) {
      hide();
      secret.value = '';
      document.onvisibilitychange = window.onpagehide = null;
      send(value);
    }
    const change = button('Change secret',()=>{changing=!changing;update();},'link');
    function update() {
      const reuse = s.saved && id.value.trim() === s.id;
      change.hidden = !reuse;
      change.textContent = changing ? 'Keep saved secret' : 'Change secret';
      secret.disabled = reuse && !changing;
      secret.required = !secret.disabled;
      if (secret.disabled) secret.value = '';
      hide();
      secret.placeholder = secret.disabled ? '••••••••  Saved' : 'Enter your secret';
    }
    id.oninput = () => { changing = !s.saved; secret.value=''; update(); };
    update();
    if (secret.disabled && s.revealed) {
      secret.value = s.revealed;
      delete s.revealed;
      reveal();
    }
    const save = el('button','Test & Save','primary');
    save.type = 'submit';
    const field = el('div',undefined,'secret-field');
    field.append(pass,eye);
    f.append(label,field,change,save,button('Cancel',()=>leave(null),'link'));
    f.onsubmit = e => {
      e.preventDefault();
      leave({id:id.value.trim(),secret:secret.disabled ? '' : secret.value,reuse:secret.disabled});
    };
    root.replaceChildren(el('h1','Settings'),el('p',s.message || (s.saved ? 'Connection saved. Test & Save verifies it and refreshes your menu.' : 'Connect your OpenHabits web app.')),f);
    window.scrollTo(0,0);
  }
  function menu() {
    const title = el('h1', 'OpenHabits');
    const head = model.progress ? el('div', undefined, 'logger-head') : title;
    window.scrollTo(0,0);
    if (model.progress) {
      const open = button('',()=>send({action:'progress'}),'link progress-link');
      const caption = el('span','Progress ›');
      if (Number.isFinite(model.todayPoints)) {
        const points = model.todayPoints.toLocaleString(undefined,{maximumFractionDigits:1});
        const total = el('span',undefined,'today-total' + (model.todayPoints < 0 ? ' negative' : ''));
        total.append(el('strong',points), el('span',' pts today'));
        open.append(total);
      }
      if (model.week) {
        const bars = el('span',undefined,'week');
        bars.setAttribute('role','img');
        bars.setAttribute('aria-label','Points for the last seven completed days');
        const low = Math.min(0,...model.week), high = Math.max(0,...model.week);
        const range = high-low || 1;
        for (const v of model.week) {
          const bar = el('i');
          if (v !== null) {
            bar.style.height = Math.max(7,100*Math.abs(v)/range)+'%';
            bar.style.bottom = Math.max(0,Math.min(93,100*(Math.min(0,v)-low)/range))+'%';
            if (v<0) bar.className = 'negative';
          }
          bars.append(bar);
        }
        open.append(bars);
      }
      open.append(caption);
      head.append(title,open);
    }
    root.replaceChildren(el('div', new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}), 'date'),head);
    if (model.banner) {
      const success = ['Synced just now.','Connected. Settings saved and menu refreshed.'].includes(model.banner);
      root.append(el('p',model.banner,success?'earned':model.banner.startsWith('Sync failed.')?'problem':''));
    }
    if (model.preview) root.append(el('p', 'Preview menu · Logs go to your live Sheet.'));
    if (!model.ready) root.append(el('p', model.problem || 'Choose Sync OpenHabits to load your menu. Check OpenHabits settings if you are new here.',model.problem?'problem':''));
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
      const label = el('span', row.name, 'label');
      if (timer && row.logged) label.append(el('span',row.logged+' logged today','logged'));
      const mark = el('span',icon,'icon');
      const state = row.complete ? 'Completed' : row.action === 'shortcut' ? 'Run shortcut' : row.running ? 'Running' : '';
      if (state) {
        mark.setAttribute('role','img');
        mark.setAttribute('aria-label',state);
      } else mark.setAttribute('aria-hidden','true');
      b.append(mark,label);
      if (row.action === 'shortcut') b.classList.add('shortcut');
      if (row.points) {
        const earned = row.complete && /^≈?\d/.test(row.points) && !row.points.includes('/');
        const tone = /^≈?-/.test(row.points) ? ' negative' : earned ? ' earned' : '';
        b.append(el('span',row.points,'reward'+tone));
      }
      if (suffix) b.append(el('span', suffix, 'hint'));
      if (row.running) b.classList.add('running');
      if (row.complete) b.classList.add('complete');
      list.append(b);
    }
    root.append(list);
    if (model.history?.length) root.append(button('Log Retroactively',correctionForm,'link'));
    root.append(button('Sync OpenHabits', () => send({action: 'sync'}), 'link'),
      button('Settings', () => send({action: 'settings'}), 'link'));
  }
  if (model.setup) settings();
  else if (model.review) confirmCorrection(model.review);
  else if (model.draft) correctionForm();
  else if (model.direct) form(model.items[0]);
  else menu();
}

const pageHTML = `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
<style>
:root{color-scheme:light dark;--bg:#f2f4f8;--fg:#141e2e;--sub:#526277;--line:#dce3ed;--paper:white;--accent:#0A4C91;--success:#137146;
 --pale:#e2efff;--mint:#e1f5eb;--amber:#8b4900;--warm:#fff2d9;--purple:#7041b8;--lilac:#f1eaff;--red:#b43736}
@media(prefers-color-scheme:dark){:root{--bg:#0e141e;--fg:#f5f8ff;--sub:#aabbd1;--line:#303e52;--paper:#192434;--accent:#88bfff;--success:#73dfad;
 --pale:#193653;--mint:#103b33;--amber:#ffc26c;--warm:#372b1c;--purple:#ceb1ff;--lilac:#382956;--red:#ff948e}}
*{box-sizing:border-box} [hidden]{display:none!important} body{margin:0;color:var(--fg);background:var(--bg);font:17px -apple-system,system-ui,sans-serif}
/* Scriptable floats its close and share controls over the WebView.
   Keep all scrolling content below the host controls, even on subpages. */
:root{--top:max(72px,calc(env(safe-area-inset-top,0px) + 12px))}
body{padding-top:var(--top)}
html{scroll-padding-top:var(--top)}
body::before{content:"";position:fixed;inset:0 0 auto;height:var(--top);background:var(--bg);z-index:10}
main{max-width:38rem;margin:auto;padding:0 16px calc(30px + env(safe-area-inset-bottom))}
.secret-field{position:relative}
.secret-field input{padding-right:54px}
.secret-field input:disabled{opacity:1;-webkit-text-fill-color:currentColor}
.eye{position:absolute;right:3px;bottom:2px;width:48px;height:48px;min-height:44px;background:transparent;color:var(--accent)}
.eye::before,.eye::after{content:"";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.eye::before{width:18px;height:18px;border:2px solid;border-radius:80% 0;transform:translate(-50%,-50%) rotate(45deg)}
.eye::after{width:8px;height:8px;border-radius:50%;background:currentColor}
.eye[aria-pressed=true]::after{width:28px;height:2px;border-radius:2px;transform:translate(-50%,-50%) rotate(45deg);box-shadow:0 -2px var(--paper)}
h1{letter-spacing:-1px;font-size:32px;margin:4px 0 19px}h2,.date{font-size:14px;color:var(--sub);font-weight:600}
h2{padding:14px;margin:0;background:var(--bg)}p{font-size:15px;line-height:1.4;color:var(--sub)}
.list{overflow:hidden;border-radius:18px;margin-bottom:14px}button,form input,textarea{font:inherit;display:block;width:100%;padding:14px;border:0;color:inherit;background:var(--paper)}
button{cursor:pointer;min-height:50px;touch-action:manipulation} button:active{opacity:.55}
.row{display:flex;align-items:center;text-align:left;gap:12px;border-bottom:1px solid var(--line)}
.row:last-child{border:0}.label{flex:1;overflow-wrap:anywhere}.hint{font-size:15px;color:var(--sub)}
.list .row{min-height:58px;padding:12px 14px}
.list .label{font-weight:500;line-height:1.25}
.icon{display:grid;place-items:center;flex:0 0 34px;height:34px;border-radius:11px;background:var(--pale);color:var(--accent);
 font-size:19px;line-height:1;font-weight:650;font-variant-emoji:text}
.shortcut .icon{color:var(--purple);background:var(--lilac)}
.complete .label{color:var(--sub);font-weight:400}
.complete .icon{color:var(--success);background:var(--mint)}
.reward{font-size:15px;color:var(--sub);font-variant-numeric:tabular-nums;text-align:right;max-width:42%;overflow-wrap:anywhere}
.earned,.p-change.good{color:var(--success)}
.reward.earned,.reward.negative,.running .hint{font-weight:600}
.problem,.negative{color:var(--red)}
.running .icon{color:var(--amber);background:var(--warm)}
.running .hint{color:var(--amber)}
form input,textarea,.primary{border-radius:12px;margin-top:7px}form label{display:block;font-size:16px;font-weight:550;margin:16px 0}
form input,textarea{font-weight:400;font-size:18px;border:1px solid var(--line)}textarea{min-height:100px;resize:vertical}
.primary{background:var(--accent);color:var(--paper);font-weight:650;margin-bottom:6px}
.link{background:none;color:var(--accent);font-weight:550}
.quick{display:flex;gap:4px}.quick button{font-size:14px;padding:0 4px}
form select{display:block;max-width:100%;width:100%;padding:12px 8px;margin:6px 0;border-radius:10px;border:1px solid var(--line);font:inherit;background:var(--paper);color:var(--fg)}
.logger-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:2px 0 12px;flex-wrap:wrap}
.logger-head h1{margin:0}
.logger-head .link{width:auto;padding:0 2px;margin-left:auto}
.progress-link{display:grid;grid-template-columns:auto auto;align-items:center;justify-items:end;column-gap:7px}
.progress-link>span:last-child{grid-column:2;white-space:nowrap}
.today-total{grid-column:1/-1;font-size:14px;color:var(--sub);font-weight:550;margin-bottom:3px}
.today-total strong{font-size:23px;letter-spacing:-.65px;line-height:1.1;color:var(--fg);font-weight:700;font-variant-numeric:tabular-nums}
.today-total.negative strong{color:var(--red)}
.week{display:flex;gap:2px;height:18px;align-items:end;grid-column:1}
.week i{position:relative;display:block;width:4px;background:var(--accent);border-radius:2px}
.week .negative{background:var(--red)}
.logged{display:block;color:var(--sub);font-size:14px;font-weight:400;margin-top:2px}
@media(max-width:365px){.week{display:none}.progress-link{font-size:16px}.list .row{gap:8px;padding:11px 10px}
 .icon{flex-basis:32px;height:32px}.reward{font-size:14px}.today-total strong{font-size:21px}}
@media(max-width:355px){.logger-head h1{font-size:27px}}
main{overflow-wrap:anywhere}input[type=date],input[type=time]{min-width:0;max-width:100%}
.progress{--tone:var(--accent);font-variant-numeric:tabular-nums}
.progress h1{margin:4px 0;overflow-wrap:anywhere;line-height:1.08}
.progress .p-long{align-items:flex-start;flex-direction:column;margin-bottom:10px}
.progress .p-long h1{font-size:28px}
.progress h3{margin:17px 0 10px;letter-spacing:-.4px}
.progress small,.progress .p-period,.p-change,.p-note{color:var(--sub);font-size:14px}
.progress .p-period{margin:3px 0 16px}
.progress button{display:block;text-align:left;min-height:44px;padding:0;color:var(--accent);font-weight:550;background:none}
.p-flex,.p-label{display:flex;align-items:center;justify-content:space-between;gap:8px}
.progress .p-switch{flex:none;display:flex;background:var(--line);padding:2px;border-radius:12px}
.progress .p-switch button{min-height:32px;width:42px;font-size:14px;border-radius:10px;text-align:center;color:var(--sub)}
.progress .p-switch button[aria-pressed=true]{color:var(--fg);background:var(--paper);box-shadow:0 1px 3px #0002}
.progress .p-tile,.p-panel{background:var(--paper);color:var(--fg);padding:15px;border-radius:18px;margin-bottom:10px}
.p-label{font-size:16px;letter-spacing:-.2px;overflow-wrap:anywhere}
.p-symbol{font-size:20px;color:var(--tone)}
.p-arrow{margin-left:auto;color:var(--sub);font-size:21px}
.p-info{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px;min-width:0}
.p-info strong{font-size:22px;letter-spacing:-.7px;font-weight:650;overflow-wrap:anywhere}
.p-change{white-space:nowrap}
.p-change.bad{color:var(--red)}
.progress .p-hero{background:linear-gradient(115deg,#083566,#0A4C91);color:#fff;--tone:#a6d3ff!important}
.p-hero .p-arrow,.p-hero .p-change{color:#e5f2ff}
.p-hero .p-info{display:grid}
.p-hero strong,.p-total{font-size:36px;letter-spacing:-1.6px}
.p-hero .p-symbol{font-size:24px}.p-hero .p-spark{height:62px;flex-basis:44%}
.p-spark{height:40px;flex:0 0 33%}
.p-note{margin-top:4px}
.p-plot{margin-top:16px;touch-action:pan-y}
.p-spark svg,.p-plot svg{display:block;width:100%;height:100%;overflow:visible}
.p-plot svg{height:auto}
.p-plot text{font-size:12px;fill:var(--sub)}
.p-track{height:8px;background:var(--bg);border-radius:6px;margin-top:6px}
.p-track:not(:last-child){margin-bottom:15px}
.p-track div{height:100%;background:var(--tone);border-radius:6px}
.p-panel .p-flex{font-size:15px}
.p-panel .p-flex strong{text-align:right}
.p-readout{border-top:1px solid var(--line);margin:10px -5px -9px;min-height:56px;gap:2px}
.p-readout button{font-size:24px;color:var(--tone);width:32px;text-align:center}
.p-readout button:disabled{opacity:.28}
.p-amount{display:grid;text-align:right}
.p-nav button,.p-offline button{width:auto}
.p-nav{margin-bottom:3px}
.p-period{margin:8px 0 14px;min-height:20px}
.p-period .p-status{font-size:12px}
.p-offline{margin:-9px 0 6px}
.p-compare{display:grid;grid-template-columns:minmax(0,1.4fr) repeat(2,minmax(0,1fr));gap:11px 6px;align-items:center;font-size:14px;text-align:right;color:var(--sub)}
.p-compare>:nth-child(3n+1){text-align:left}
.p-compare>strong{color:var(--fg)}
.p-compare>:nth-child(-n+3){font-size:12px;font-weight:600}
.p-stat{padding:12px 0}
.p-stat:first-child{padding-top:0}.p-stat:last-child{padding-bottom:0}
.p-stat+.p-stat{border-top:1px solid var(--line)}
.p-calendar{display:grid;grid-template-columns:repeat(7,1fr);align-content:center;gap:4px;text-align:center;height:100%}
.p-calendar small{font-size:12px}
.p-calendar button.p-day,.p-spark .p-day{background:var(--bg);color:var(--sub);font-size:14px;text-align:center;border-radius:9px}
.p-calendar button.p-day.yes,.p-spark .p-day.yes{background:var(--tone);color:var(--paper)}
.p-calendar button[aria-pressed=true]{outline:2px solid var(--fg);outline-offset:1px}
.p-spark .p-day{border-radius:3px;height:11px;background:var(--line)}
.p-spark .p-calendar{gap:2px}
@media(max-width:360px){.progress h1{font-size:26px}.p-spark{flex-basis:29%}.p-info strong{font-size:20px}.p-hero strong{font-size:29px}.p-panel .p-flex{font-size:14px}}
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
    configured: () => {
      const s = read(fm.joinPath(dir,'settings.json'));
      return !!(s?.webAppId && s.openHabitsSecret);
    },
    write(name,value) {
      if (!fm.fileExists(dir)) fm.createDirectory(dir,true);
      fm.writeString(fm.joinPath(dir,name),JSON.stringify(value));
    },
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

function candidateSettings(previous, input) {
  const parsed = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec\/?$/.exec(input.id);
  const webAppId = parsed ? parsed[1] : input.id;
  check(/^[A-Za-z0-9_-]+$/.test(webAppId),'Enter a valid Web App ID or /exec URL.');
  const secret = input.reuse && previous?.webAppId === webAppId ? previous.openHabitsSecret : input.secret;
  check(typeof secret === 'string' && secret.trim(),'Enter the secret for this Web App ID.');
  return {...previous,webAppId,openHabitsSecret:secret};
}

async function readServer(settings,key,data) {
  check(settings?.webAppId && /^[A-Za-z0-9_-]+$/.test(settings.webAppId) &&
    settings.openHabitsSecret,'Connect OpenHabits in Settings.');
  const request = new Request('https://script.google.com/macros/s/'+settings.webAppId+'/exec');
  request.method='POST';
  request.headers={'Content-Type':'application/json'};
  request.timeoutInterval=20;
  const now = new Date(), offset = -now.getTimezoneOffset();
  const zone = (offset < 0 ? '-' : '+') + pad(Math.floor(Math.abs(offset)/60)) + pad(Math.abs(offset)%60);
  const clientNow = new Date(+now+offset*60000).toUTCString().replace('GMT',zone);
  request.body=JSON.stringify({key,secret:settings.openHabitsSecret,clientNow,data});
  return request.loadJSON();
}

function guardTimerSwitch(store, previous, candidate) {
  if (!candidate || !previous?.webAppId || previous.webAppId === candidate.webAppId) return;
  const timers = store.read(TIMER_FILE) || {};
  const legacy = store.read(OLD_MENU_TIMERS) || {};
  const running = value => !!value && value !== "null";
  const busy = Object.keys(timers).some(k =>
    (k.endsWith("_startTime") && running(timers[k])) ||
    (k.endsWith("_pendingSeconds") && Number(timers[k]) >= 1)) ||
    Object.entries(legacy).some(([id,row]) =>
      !(id+"_startTime" in timers || id+"_pendingSeconds" in timers) &&
      (running(row?.started) || Number(row?.pendingSeconds) >= 1));
  if (busy) throw Error("Stop active timers and review pending time before changing deployments.");
}

function checkExitCalendar(name) {
  if (typeof FileManager === "undefined") return;
  const fm = FileManager.iCloud();
  const root = fm.bookmarkedPath("Shortcuts");
  const path = fm.joinPath(root, "OpenHabits/Calendar Alarms/settings.json");
  if (!fm.fileExists(path)) return;
  if (fm.isFileDownloaded && !fm.isFileDownloaded(path))
    throw Error("Download Calendar Alarms settings in Files to check automatic exits.");
  const settings = JSON.parse(fm.readString(path));
  if (settings.disabledCalendars?.some(title => String(title).trim() === name))
    throw Error("Enable “" + name + "” in Calendar Alarms settings for automatic exits.");
}

async function refreshMenu(store,previous,candidate,request=readServer) {
  guardTimerSwitch(store,previous,candidate);
  const cache = await request(candidate || previous,'config_snapshot');
  check(cache?.ok === true && cache.schemaVersion === 'lockouts_cache_v1' &&
    Number.isFinite(Date.parse(cache.generatedAtISO)) && Number.isFinite(Date.parse(cache.lastUpdated)) &&
    Array.isArray(cache.config?.blocks) && cache.metricState?.allByID && cache.virtualDay &&
    (cache.virtualDay.timezoneOffsetRFC2822 === '' || /^[+-]\d{4}$/.test(cache.virtualDay.timezoneOffsetRFC2822)),
    'Check your deployment and secret.');
  if (cache.loggerMenu) buildModel(cache,null,{},new Date());
  const current = store.read('settings.json');
  check(previous?.webAppId === current?.webAppId && previous?.openHabitsSecret === current?.openHabitsSecret,
    'Settings changed. Try again.');
  let old;
  try { old = store.read('lockoutCache.json'); } catch (error) {
    if (error.name !== 'SyntaxError') throw error;
  }
  guardTimerSwitch(store,previous,candidate);
  if (!candidate || candidate.webAppId === previous?.webAppId) {
    const next = Date.parse(cache.generatedAtISO);
    check(!(Date.parse(old?.generatedAtISO || old?.lastUpdated) > next || Date.parse(old?.lastRecordingISO) > next),
      'A newer snapshot is already on this phone.');
  }
  if (candidate) store.write('settings.json',candidate);
  try { store.write('lockoutCache.json',cache); }
  catch (e) { if (candidate) store.write('settings.json',previous || {}); throw e; }
  // Manual sync preserves the existing calendar setup warning. Background
  // refreshes and charts must never request Calendar permission.
  if (cache.config.blocks.length) {
    const name=cache.config.globals?.presetCalendarName || 'App Lockout Settings';
    try {
      const matches=(await Calendar.forEvents()).filter(c=>c.title===name);
      if (matches.length!==1 || !matches[0].allowsContentModifications)
        return ' App protection needs one writable calendar named “'+name+'”.';
    } catch (_) {return ' Check calendar access for Scriptable in Settings.';}
    try { checkExitCalendar(name); } catch (error) {return ' '+error.message;}
  }
  return '';
}

// Project only numeric history into the WebView. Missing days are always null.
function progressData(raw) {
  const series = a => Array.isArray(a) && a.length === 60 && a.every(x=>x===null || Number.isFinite(x));
  check(raw?.ok === true && raw.version === 1 && Number.isFinite(Date.parse(raw.generatedAtISO)) &&
    Array.isArray(raw.days) && raw.days.length === 60 && raw.days.every((d,i)=>
      /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && (!i || Date.parse(d)-Date.parse(raw.days[i-1])===86400000)) &&
    series(raw.totals) && Array.isArray(raw.metrics),'Progress unavailable. Check the web app version.');
  const ids = new Set();
  const metrics = raw.metrics.map(({id,name,kind,values,points})=>{
    check(typeof id==='string' && !!id && !ids.has(id) && typeof name==='string' &&
      ['sum','average','duration','days'].includes(kind) && series(values) && (!points || series(points)),
      'Invalid Progress response.');
    ids.add(id);
    return {id,name,kind,values,points};
  });
  const pins = Array.isArray(raw.pins) ? raw.pins.filter(p=>ids.has(p?.metricID)).map(p=>
    ({metricID:p.metricID,lowerBetter:p.lowerBetter===true})) : null;
  return {version:1,ok:true,generatedAtISO:raw.generatedAtISO,days:raw.days,totals:raw.totals,metrics,pins};
}

function progressStats(row,n) {
  function numbers(a) {return a.filter(Number.isFinite);}
  function sum(a) {return a.reduce((v,x)=>v+x,0);}
  function measure(a) {
    const present = numbers(a);
    if (row.kind==='days') return present.length;
    if (!present.length) return null;
    return row.kind==='average' ? sum(present)/present.length : sum(present);
  }
  const values=row.values.slice(-n), logged=numbers(values);
  const prior=row.values.slice(-2*n,-n), priorLogged=numbers(prior);
  const value=measure(values), previous=measure(prior);
  const scores=numbers(row.points?.slice(-n)||[]);
  return {values,value,previous,delta:value===null || previous===null ? null : value-previous,
    count:logged.length,previousCount:priorLogged.length,points:scores.length?sum(scores):null,
    previousAverage:priorLogged.length?sum(priorLogged)/priorLogged.length:null,
    average:logged.length?sum(logged)/logged.length:null,
    peak:logged.length?Math.max(...logged):null};
}

// Local device only, separate from the protection cache and scoped to one
// connection. A previous response cannot paint over a newly opened screen.
function progressFile() {
  const fm=FileManager.local();
  return {fm,path:fm.joinPath(fm.libraryDirectory(),LAUNCHER+' Progress.json')};
}
function cachedProgress(settings) {
  try {
    const {fm,path}=progressFile();
    if (fm.fileExists(path)) {
      const old=JSON.parse(fm.readString(path));
      if (old.deployment===settings.webAppId) return progressData(old.snapshot);
    }
  } catch (_) {}
  return null;
}
function menuWeek(settings,today) {
  const saved=cachedProgress(settings);
  if (!saved || Date.parse(saved.days[59])+86400000!==Date.parse(today)) return null;
  const week=saved.totals.slice(-7);
  return week.some(Number.isFinite) ? week : null;
}
async function openProgress(settings,page,update) {
  const cached=cachedProgress(settings);
  const token=Date.now()+'-'+Math.random();
  const encode=v=>JSON.stringify(v);
  const open=page('('+progressPage.toString()+')('+encode(cached)+','+encode(token)+','+progressStats.toString()+')');
  let active=true;
  const deliver=async data=>{
    if (!active) return;
    try { await update('window.receiveProgress?.('+encode(token)+','+encode(data)+');true'); }
    catch (_) {} // The user may already have left the screen.
  };
  const fresh=async()=>{
    try {
      const snapshot=progressData(await readServer(settings,'progress_snapshot'));
      if (!active) return;
      try {const {fm,path}=progressFile();fm.writeString(path,JSON.stringify({deployment:settings.webAppId,snapshot}));} catch (_) {}
      await deliver(snapshot);
    } catch (_) {await deliver(null);}
  };
  // Navigation stays live even while a slow refresh is outstanding.
  void fresh();
  const action=await open;
  active=false;
  if (action==='retry') return openProgress(settings,page,update);
  return action==='menu';
}

// Evaluated as a self-contained function without the connection or secret.
function progressPage(data,token,stats) {
  const root=document.getElementById('app');
  const colors=['#2b85dc','#9866d9','#dd8335','#d95a87','#159f8a'];
  const mark=['◷','◇','◫','☆','▦'];
  const state={days:14,id:null,day:59,all:false};
  let pending=true, offline=false, closed=false;
  const el=(tag,cls,text)=>{
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  };
  const btn=(title,fn,cls='p-btn')=>{
    const b=el('button',cls,title);
    b.type='button';
    let origin,dragged=false;
    b.onpointerdown=e=>{origin=[e.clientX,e.clientY];dragged=false;};
    b.onpointermove=e=>{if(origin && Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>10)dragged=true;};
    b.onpointercancel=()=>{dragged=true;};
    b.onclick=e=>{if(!closed && (!dragged||!e.detail))fn();};
    return b;
  };
  function leave(action) {
    if (closed) return;
    closed=true;
    delete window.receiveProgress;
    root.replaceChildren();
    completion(JSON.stringify(action));
  }
  const number=(v,p=1)=>v.toLocaleString(undefined,{minimumFractionDigits:p,maximumFractionDigits:p});
  function fmt(row,value,exact=false) {
    if(value===null)return '—';
    if(row.kind==='duration') {
      const s=Math.abs(value), minutes=exact?Math.floor(s/60):Math.round(s/60);
      const h=Math.floor(minutes/60);
      return (value<0?'−':'')+(s>0 && s<60?Math.round(s)+'s':
        (h?h+'h ':'')+String(minutes%60).padStart(h?2:1,'0')+'m'+(exact?' '+Math.floor(s%60)+'s':''));
    }
    if(row.kind==='days')return value+(value===1?' day':' days');
    return number(value,exact?2:1)+(row.id===null?' pts':'');
  }
  const date=(i,weekday=false)=>new Date(data.days[i]+'T12:00:00Z').toLocaleDateString(undefined,
    {timeZone:'UTC',month:'short',day:'numeric',weekday:weekday?'short':undefined});
  const period=i=>date(i)+' – '+date(i+state.days-1);
  function pins(){
    if(data.pins)return data.pins;
    const choices=[];
    // Prefer recently used metrics with a variety of chart types.
    for(const kind of ['duration','average','sum','days',null]) {
      for(const row of data.metrics){
        if(choices.length>=5)break;
        if((!kind||row.kind===kind) && row.values.slice(-30).some(Number.isFinite) &&
          !choices.some(p=>p.metricID===row.id)){
          choices.push({metricID:row.id});
          if(kind)break;
        }
      }
    }
    return choices;
  }
  function delta(row,m) {
    const v=m.delta;
    if (v===null)return el('span','p-change','');
    if(!v)return el('span','p-change','No change');
    const lower=pins().find(p=>p.metricID===row.id)?.lowerBetter;
    const color=(v>0)!==!!lower?' good':' bad';
    return el('span','p-change'+color,(v>0?'↑ ':'↓ ')+fmt(row,Math.abs(v)));
  }
  function series(row,m,large,select) {
    const values=m.values, n=values.length;
    const wrap=el('div',large?'p-plot':'p-spark');
    if(row.kind==='days'){
      const grid=el('div','p-calendar');
      if(!large)grid.style.gridTemplateColumns='repeat('+(n===30?15:7)+',1fr)';
      if(large){
        for(let i=0;i<7;i++){
          const day=new Date(data.days[60-n+i]+'T12:00:00Z');
          grid.append(el('small','',day.toLocaleDateString(undefined,{weekday:'short',timeZone:'UTC'})));
        }
      }
      values.forEach((v,i)=>{
        const idx=60-n+i;
        const cell=large?btn(Number(data.days[idx].slice(-2)),()=>select(idx),'p-day'):el('i','p-day');
        if(v!==null)cell.classList.add('yes');
        if(large){
          cell.setAttribute('aria-label',date(idx,true)+(v===null?' · No entry':' · Logged'));
          cell.setAttribute('aria-pressed',String(idx===state.day));
        }
        grid.append(cell);
      });
      wrap.append(grid);
      return wrap;
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    wrap.append(svg);
    const line=row.kind==='average'||(!large && row.id===null);
    const a=values.filter(Number.isFinite);
    const scale=row.kind==='duration'?3600:1;
    const lo=Math.min(0,...a)/scale, hi=Math.max(0,...a)/scale;
    const rough=(hi-lo||1)/4;
    const unit=Math.pow(10,Math.floor(Math.log10(rough)));
    const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(x=>x*unit>=rough)*unit;
    const min=Math.floor(lo/step)*step,max=Math.max(min+step,Math.ceil(hi/step)*step);
    const width=large?300:110,height=large?166:43;
    const top=large?10:4,bottom=height-(large?23:4),right=width-(large?39:0);
    const x=i=>(i+.5)*right/n,y=v=>bottom-(v/scale-min)*(bottom-top)/(max-min);
    const svgNode=(tag,attrs,label)=>{
      const node=document.createElementNS(svg.namespaceURI,tag);
      Object.keys(attrs).forEach(k=>node.setAttribute(k,attrs[k]));
      if(label!=null)node.textContent=label;
      svg.append(node);return node;
    };
    svg.setAttribute('viewBox','0 0 '+width+' '+height);
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    if(large){
      for(let v=min;v<max+step*.1;v+=step){
        const at=y(v*scale);
        svgNode('line',{x1:0,x2:right,y1:at,y2:at,stroke:'var(--line)','stroke-dasharray':'2 3'});
        svgNode('text',{x:width,y:at+4,'text-anchor':'end'},Number(v.toPrecision(4))+(scale===3600?'h':''));
      }
      const ticks=n===7?[0,1,2,3,4,5,6]:n===14?[0,3,6,9,13]:[0,7,14,21,29];
      for(const i of ticks)svgNode('text',{x:x(i),y:height-4,'text-anchor':'middle'},Number(data.days[60-n+i].slice(-2)));
    }
    let previous;
    const ink='var(--tone)';
    values.forEach((v,i)=>{
      const selected=state.day===60-n+i;
      if(v===null){
        previous=null;
        svgNode('line',{x1:x(i)-2,x2:x(i)+2,y1:y(0)-1,y2:y(0)-1,stroke:selected&&large?ink:'var(--line)','stroke-width':2});
      } else if(line) {
        if(previous)svgNode('line',{x1:previous[0],y1:previous[1],x2:x(i),y2:y(v),stroke:ink,'stroke-width':2,'stroke-linecap':'round'});
        svgNode('circle',{cx:x(i),cy:y(v),r:large?(selected?5:2.5):1.6,fill:ink});
        previous=[x(i),y(v)];
      } else {
        const w=Math.min(right/n*.69,24);
        svgNode('rect',{x:x(i)-w/2,y:Math.min(y(0)-2,y(v)),width:w,height:Math.max(2,Math.abs(y(v)-y(0))),rx:Math.min(w/3,4),fill:ink,opacity:large && !selected ? .43 : 1});
      }
    });
    if(large) {
      const index=state.day-60+n;
      if(line || values[index]===null)svgNode('line',{x1:x(index),x2:x(index),y1:top,y2:bottom,stroke:ink,opacity:.5});
      wrap.setAttribute('aria-label','Select a day on the chart');
      const track=e=>{
        const b=svg.getBoundingClientRect();
        const i=Math.max(0,Math.min(n-1,Math.floor((e.clientX-b.left)/b.width*width/right*n)));
        if(i!==state.day-60+n)select(60-n+i,true);
      };
      wrap.onpointerdown=e=>{ wrap.setPointerCapture(e.pointerId);track(e); };
      wrap.onpointermove=e=>{if(wrap.hasPointerCapture(e.pointerId))track(e);};
    }
    return wrap;
  }
  function draw(reset=false){
    if(closed)return;
    const pane=el('div','progress');
    const prev=()=>{if(state.id!==null || state.total || state.all){state.id=null;state.total=false;state.all=false;draw(true);}else leave('menu');};
    const back=btn('‹ Back',prev);
    const nav=el('div','p-flex p-nav');
    nav.append(back);
    if(state.id!==null || state.total || state.all)nav.append(btn('OpenHabits',()=>leave('menu')));
    pane.append(nav);
    root.replaceChildren(pane);
    if(reset)window.scrollTo(0,0);
    if(!data){
      pane.append(el('h1','','Progress'),el('p','',offline?'Progress could not refresh. Check your connection and deployment.':'Loading daily totals…'));
      if(offline)pane.append(btn('Try again',()=>leave('retry')));
      return;
    }
    const pinList=pins(), n=state.days;
    const total={id:null,name:'Total points',kind:'sum',values:data.totals};
    const row=state.total?total:data.metrics.find(m=>m.id===state.id);
    const header=el('div','p-flex'),ranges=el('div','p-switch');
    for(const d of [7,14,30]){
      const b=btn(d+'D',()=>{state.days=d;state.day=Math.max(state.day,60-d);draw();});
      b.setAttribute('aria-pressed',String(n===d));
      ranges.append(b);
    }
    const title=row?.name || (state.all?'All metrics':'Progress');
    if(title.length>15)header.classList.add('p-long');
    header.append(el('h1','',title),ranges);
    const periodLine=el('div','p-flex p-period');
    periodLine.append(el('span','',period(60-n)));
    if (pending) periodLine.append(el('small','p-status','Refreshing…'));
    pane.append(header,periodLine);
    if(offline){
      const line=el('div','p-flex p-offline');
      line.append(el('small','', 'Offline · Saved '+new Date(data.generatedAtISO).toLocaleString()),btn('Retry',()=>leave('retry')));
      pane.append(line);
    }
    const tone=(r,i)=>r.id===null?'var(--accent)':colors[(i<0?data.metrics.indexOf(r):i)%colors.length];
    function card(r,index) {
      const m=stats(r,n);
      const b=btn('',()=>{
        state.total=r.id===null; state.id=r.id;
        const last=m.values.findLastIndex(x=>x!==null);
        state.day=last<0?59:60-n+last;
        draw(true);
      },'p-tile'+(r.id===null?' p-hero':''));
      b.style.setProperty('--tone',tone(r,index));
      const label=el('div','p-label');
      label.append(el('strong','p-symbol',r.id===null?'✧':mark[index%mark.length]),el('span','',r.name),el('span','p-arrow','›'));
      const info=el('div','p-flex'),left=el('div','p-info');
      left.append(el('strong','',r.id===null && m.value!==null?number(m.value):fmt(r,m.value)),delta(r,m));
      info.append(left,series(r,m,false));
      b.append(label,info);
      return b;
    }
    if(!row){
      if(!state.all){
        pane.append(card(total,0));
        const h=el('div','p-flex');
        h.append(el('h3','','Pinned'),el('small','','vs prior '+n+' days'));
        pane.append(h);
        if(!pinList.length)pane.append(el('p','','Pin metrics under Logger Menu in the Config Editor.'));
      }
      const list=state.all?data.metrics:pinList.map(p=>data.metrics.find(m=>m.id===p.metricID)).filter(Boolean);
      list.forEach((item,i)=>pane.append(card(item,state.all?data.metrics.indexOf(item):i)));
      if(!state.all)pane.append(btn('All metrics  ›',()=>{state.all=true;draw(true);}));
      return;
    }
    const m=stats(row,n);
    pane.style.setProperty('--tone',tone(row,pinList.findIndex(p=>p.metricID===row.id)));
    const main=el('div','p-panel'),change=el('div','p-note');
    change.append(delta(row,m),el('span','',m.delta===null?'No comparison yet':' vs prior '+n+' days'));
    main.append(el('small','',row.kind==='average'?'Average':row.kind==='days'?'Days logged':row.kind==='duration'?'Total time':'Total points'===row.name?'Points earned':'Total'),
      el('div','p-total',fmt(row,m.value)),change);
    const plot=el('div'),readout=el('div','p-flex p-readout');
    function select(i,drag=false) {
      state.day=i;
      const value=row.values[i], score=row.points?.[i];
      const amount=el('div','p-amount');
      amount.append(el('strong','',value===null?'No entry':row.kind==='days'?'Logged':fmt(row,value,true)));
      if(Number.isFinite(score))amount.append(el('small','',(score>0?'+':'')+number(score,2)+' pts'));
      const prev=btn('‹',()=>select(i-1)),next=btn('›',()=>select(i+1));
      prev.disabled=i===60-n;next.disabled=i===59;
      prev.setAttribute('aria-label','Previous day');next.setAttribute('aria-label','Next day');
      readout.replaceChildren(prev,el('strong','',date(i,true)),amount,next);
      const graph=series(row,m,true,select);
      // Keep the pointer capture on the same element while scrubbing.
      if(drag)plot.firstChild.firstChild.replaceChildren(...graph.firstChild.childNodes);
      else plot.replaceChildren(graph);
    }
    select(state.day);
    main.append(plot,readout);
    pane.append(main,el('h3','','Comparison'));
    const box=el('div','p-panel'),peak=Math.max(Math.abs(m.value),Math.abs(m.previous),1e-9);
    [m.value,m.previous].forEach((v,i)=>{
      const l=el('div','p-flex'),track=el('div','p-track'),bar=el('div');
      l.append(el('span','',period(60-n*(i+1))),el('strong','',fmt(row,v)));
      bar.style.width=(v===null?0:100*Math.abs(v)/peak)+'%';
      if(i)bar.style.background='var(--sub)';
      track.append(bar);box.append(l,track);
    });
    if (row.kind!=='days') {
      const grid=el('div','p-compare');
      const pair=(label,v,prev)=>grid.append(el('span','',label),el('strong','',v),el('span','',prev));
      pair('','Last '+n+'D','Prior '+n+'D');
      pair('Days logged',m.count,m.previousCount);
      if(row.kind==='duration'||row.kind==='sum')pair('Avg. / logged day',fmt(row,m.average),fmt(row,m.previousAverage));
      box.append(grid);
    }
    pane.append(box);
    const summary=el('div','p-panel');
    function stat(label,value){
      const l=el('div','p-flex p-stat');
      l.append(el('span','',label),el('strong','',value));summary.append(l);
    }
    if(row.kind==='days')stat('Days logged',m.count+' of '+n);
    if(m.peak!==null && row.kind!=='days')stat('Highest · '+date(60-n+m.values.indexOf(m.peak)),fmt(row,m.peak));
    if(m.points!==null)stat('Points earned',number(m.points,2)+' pts');
    if(summary.children.length)pane.append(el('h3','','Summary'),summary);
  }
  window.receiveProgress=(id,fresh)=>{
    if(id!==token||closed)return;
    pending=false;offline=!fresh;
    if(fresh)data=fresh;
    draw();
  };
  draw(true);
}

async function launch(raw, tap) {
  let closed, view, dismissed = false;
  async function page(code) {
    if (dismissed) return null;
    try {
      if (!view) {
        view = new WebView();
        await view.loadHTML(pageHTML);
      }
      const chosen = view.evaluateJavaScript(code,true);
      if (!closed) closed = view.present(false).then(()=>{dismissed=true;return null;});
      const result = await Promise.race([chosen,closed]);
      return result ? JSON.parse(result) : null;
    } catch (error) {
      // Only an abandoned interactive page is safe to ignore. Writes and
      // lost callbacks are handled outside this function and never retried.
      if (dismissed || /web view was terminated by the system|web content process terminated/i.test(error.message)) {
        dismissed=true;
        return null;
      }
      throw error;
    }
  }
  const show = data => page('('+showPage.toString()+')('+JSON.stringify(data)+')');
  const settings = () => env.store.read('settings.json');
  const env = {
    now: () => new Date(), run: runShortcut, tap,
    preview: request=>readServer(settings(),'correction_preview',{request}),
    sync: ()=>refreshMenu(env.store,settings()),
    async settings() {
      const previous = settings();
      const setup = {id:previous?.webAppId || '', saved:!!previous?.openHabitsSecret};
      let reveal = false;
      while (!dismissed) {
        const input = await show({setup:reveal ? {...setup,revealed:previous.openHabitsSecret} : setup});
        if (!input) return false;
        reveal = input.reveal === true && setup.saved && input.id === previous?.webAppId;
        if (input.reveal) continue;
        try {
          const candidate = candidateSettings(previous,input);
          env.calendarWarning = await refreshMenu(env.store,previous,candidate);
          return true;
        } catch (error) {
          setup.id=input.id;
          setup.saved=!!previous?.openHabitsSecret && input.id===previous.webAppId;
          setup.message=/^Stop active timers/.test(error.message) ? error.message :
            'Could not verify this connection. Check the Web App ID, secret and network. Previous settings were kept.';
        }
      }
      return false;
    },
    async progress() {
      return openProgress(settings(),page,code=>view.evaluateJavaScript(code,false));
    },
    async choose(model, direct) {
      const items = (direct ? [direct] : model.items).map(row => ({
        id: row.item.id, action: row.item.action, name: row.name, prompts: row.prompts, points: row.points, move: row.move,
        complete: row.complete, running: row.running, logged: row.logged, pending: row.pending, pendingLabel: duration(row.pending || 0),
        previousLabel: row.unconfirmed ? duration(row.unconfirmed) : null
      }));
      const week = model.progress && model.clock ? menuWeek(settings(),model.clock.today) : null;
      return show({...model,week,metrics:undefined,items,direct:!!direct,tap});
    },
    review: review => show({review}),
    previewError: error => show({review:{error}})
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
