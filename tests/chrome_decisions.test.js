const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../Chrome Extension/background.js'), 'utf8');
function client(fetch, timers = {}) {
  const listener = { addListener() {} };
  const context = vm.createContext({ fetch, AbortController, setTimeout, clearTimeout, Intl, URL,
    chrome: { runtime: { onInstalled: listener, onStartup: listener, onMessage: listener },
      alarms: { onAlarm: listener, create: async () => {} },
      tabs: { onUpdated: listener, onActivated: listener, onRemoved: listener },
      windows: { onFocusChanged: listener }, idle: { onStateChanged: listener } }, ...timers });
  vm.runInContext(source, context);
  return context;
}
const cfg = { lockoutsServerUrl: 'https://example.invalid/exec', lockoutsSecret: 'private-secret' };
const response = data => ({ ok: true, text: async () => JSON.stringify(data) });
test('allowed decisions still permit access', async () => {
  assert.equal((await client(async () => response({ status: 'allowed' })).queryServerBlockDecision(cfg)).allowed, true);
});
test('transient connection failure retries and recovers', async () => {
  let calls = 0;
  const result = await client(async () => { if (++calls === 1) throw Error('offline'); return response({ status: 'allowed' }); }).queryServerBlockDecision(cfg);
  assert.equal(calls, 2); assert.equal(result.allowed, true);
});
test('persistent connection failure allows access, explains why and retries only once', async () => {
  let calls = 0;
  const result = await client(async () => { calls++; throw Error(cfg.lockoutsSecret); }).queryServerBlockDecision(cfg);
  assert.equal(calls, 2); assert.equal(result.allowed, true); assert.match(result.warning, /could not connect/);
  assert.ok(!result.warning.includes(cfg.lockoutsSecret));
});
for (const [status, calls] of [[503, 2], [429, 2], [403, 1]]) {
  test(`HTTP ${status} explains failure with ${calls} attempt(s)`, async () => {
    let count = 0;
    const result = await client(async () => { count++; return { ok: false, status }; }).queryServerBlockDecision(cfg);
    assert.equal(count, calls); assert.equal(result.allowed, true); assert.match(result.warning, new RegExp(String(status)));
  });
}
test('timeout aborts requests and displays a timeout explanation', async () => {
  let calls = 0, cleared = 0;
  const c = client(async (url, options) => new Promise((resolve, reject) => {
    calls++; options.signal.addEventListener('abort', () => reject(Error('aborted')));
  }), { setTimeout: (callback, milliseconds) => { assert.equal(milliseconds, 3000); queueMicrotask(callback); return 1; }, clearTimeout: () => cleared++ });
  const result = await c.queryServerBlockDecision(cfg);
  assert.equal(calls, 2); assert.equal(cleared, 2); assert.equal(result.allowed, true); assert.match(result.warning, /too long/);
});
test('text/plain authentication JSON displays the error and redacts the secret', async () => {
  const result = await client(async () => response({ ok: false, errors: ['Unauthorized request: ' + cfg.lockoutsSecret] })).queryServerBlockDecision(cfg);
  assert.equal(result.allowed, true); assert.match(result.warning, /Unauthorized/); assert.ok(!result.warning.includes(cfg.lockoutsSecret));
});
test('configuration errors are surfaced from debug.errors', async () => {
  const result = await client(async () => response({ status: 'error', debug: { errors: ['Invalid duration config'] } })).queryServerBlockDecision(cfg);
  assert.equal(result.allowed, true); assert.match(result.warning, /Invalid duration config/);
});
for (const body of ['<html>Sign in</html>', '{invalid']) {
  test(`unreadable response explains deployment checks: ${body}`, async () => {
    const result = await client(async () => ({ ok: true, text: async () => body })).queryServerBlockDecision(cfg);
    assert.equal(result.allowed, true); assert.match(result.warning, /unreadable response/);
  });
}
for (const data of [null, [], 42, {}, { status: 'unexpected' }]) {
  test(`invalid decision allows access with an explanation: ${JSON.stringify(data)}`, async () => {
    const result = await client(async () => response(data)).queryServerBlockDecision(cfg);
    assert.equal(result.allowed, true); assert.ok(result.warning.trim());
  });
}
for (const type of ['task_block', 'duration_block', 'firstXMinutesAfterTimestamp_block', 'time_block']) {
  test(`empty message for ${type} receives an explanation without retrying`, async () => {
    let calls = 0;
    const result = await client(async () => { calls++; return response({ status: 'blocked', block: { type, id: 'rule1' }, ui: { message: '  ', usedMinutes: 1, allowedNowMinutes: 0.5 } }); }).queryServerBlockDecision(cfg);
    assert.equal(calls, 1); assert.equal(result.allowed, false); assert.ok(result.message.trim());
    if (type === 'duration_block') assert.match(result.message, /1 minutes used; 0.5 minutes allowed/);
  });
}
test('configured block message is preserved', async () => {
  const result = await client(async () => response({ status: 'blocked', ui: { message: 'Finish your tasks first.' } })).queryServerBlockDecision(cfg);
  assert.equal(result.message, 'Finish your tasks first.');
});
test('missing URL explains how to configure the extension', async () => {
  const result = await client(() => { throw Error('must not fetch'); }).queryServerBlockDecision({});
  assert.equal(result.allowed, false); assert.match(result.message, /no server URL/);
});

function attachStorage(c, state) {
  c.chrome.storage = { local: {
    get: async keys => Object.fromEntries(keys.filter(key => key in state).map(key => [key, state[key]])),
    set: async patch => Object.assign(state, patch),
    remove: async keys => keys.forEach(key => delete state[key])
  } };
}

test('an outage permits navigation and a recovered server enforces its next decision', async () => {
  let offline = true;
  const c = client(async (url, options) => {
    if (JSON.parse(options.body).key !== 'app_closer') return response({ ok: true });
    if (offline) throw Error('offline');
    return response({ status: 'blocked', ui: { message: 'Finish your tasks.' } });
  });
  const state = { ...cfg, unlockedUntil: Date.now() - 1000, notificationsEnabled: true,
    screenTimeLoggingEnabled: true, screenTimeDurationMetricID: 'desktop_time' };
  attachStorage(c, state);
  const redirects = [], notices = [];
  c.chrome.tabs.update = async (id, patch) => redirects.push(patch.url);
  c.chrome.notifications = { create: notice => notices.push(notice.message) };
  c.chrome.runtime.getURL = path => 'chrome-extension://example/' + path;
  c.isStableActiveTab = async () => true;
  const tab = { id: 1, windowId: 1, url: 'https://youtube.com/watch', active: true };
  await c.handlePotentialSessionTransition(1, tab);
  assert.equal(redirects.length, 0);
  assert.equal(notices.length, 1);
  assert.equal(state.activeScreenTimeSession.decisionUnavailable, true);
  await c.handlePotentialSessionTransition(1, tab);
  assert.equal(notices.length, 1, 'repeat outage warnings are rate-limited');
  offline = false;
  await c.handlePotentialSessionTransition(1, tab);
  assert.equal(redirects.length, 1);
  assert.match(redirects[0], /blocked.html/);
  assert.match(decodeURIComponent(redirects[0]), /Finish your tasks/);
});

test('metric logging times out without retrying an ambiguous recording', async () => {
  let calls = 0, cleared = 0;
  const c = client(async (url, options) => new Promise((resolve, reject) => {
    calls++;
    options.signal.addEventListener('abort', () => reject(Error('aborted')));
  }), { setTimeout: (callback, milliseconds) => { assert.equal(milliseconds, 3000); queueMicrotask(callback); return 1; }, clearTimeout: () => cleared++ });
  await c.sendMetricIfConfigured('desktop_time', cfg, '00:01:00');
  assert.equal(calls, 1);
  assert.equal(cleared, 1);
});

const quick = { id: 'quick', name: 'Quick', enabled: true, waitSeconds: 0, accessMinutes: 2, cooldownMinutes: 10 };
const standard = { ...quick, id: 'standard', name: 'Standard', waitSeconds: 120, accessMinutes: 10, cooldownMinutes: 30 };
function snapshot(items) {
  return { ok: true, schemaVersion: 'lockouts_cache_v1', config: items === undefined ? {} : { temporaryUnlocks: { version: 1, items } },
    metricState: { allByID: { points: { found: true } } } };
}
function unlockClient(items, record) {
  let time = Date.parse('2026-11-08T03:00:10Z');
  const requests = [], redirects = [], alarms = [];
  const state = { ...cfg, notificationsEnabled: false, illegalUnlockMetricID: 'legacy' };
  const c = client(async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.key === 'config_snapshot') return response(snapshot(items));
    return record ? record(options) : response({ ok: true });
  }, { Date: class extends Date { static now() { return time; } } });
  attachStorage(c, state);
  c.chrome.tabs.update = async (id, patch) => redirects.push(patch.url);
  c.chrome.alarms.create = async (name, data) => alarms.push(data.when);
  return { c, state, requests, redirects, alarms, advance: ms => time += ms,
    attempt: (id, target = 'https://youtube.com') => c.handleUnlockAttempt(id, target, { tab: { id: 1 } }) };
}

test('ordered choices share one authenticated snapshot, skip disabled items and never grant phone-only actions', async () => {
  const phone = { ...quick, id: 'call', name: 'Call', onUnlock: { action: 'shortcut', shortcut: 'Private name' } };
  const { c, attempt, requests, state } = unlockClient([standard, phone, { ...quick, enabled: false }]);
  const [menu] = await Promise.all([c.getUnlockState(), c.getUnlockState()]);
  assert.deepEqual(Array.from(menu.items, x => x.id), ['standard','call']);
  assert.equal(menu.items[1].phoneOnly, true);
  assert.doesNotMatch(JSON.stringify(menu), /Private name|private-secret|metricState/);
  for (const id of ['call','quick','unknown','constructor']) assert.equal((await attempt(id)).ok, false);
  assert.equal((await attempt('standard','https://youtube.com.invalid')).ok, false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].secret, cfg.lockoutsSecret);
  assert.equal(requests[0].key, 'config_snapshot');
  assert.equal(state.unlockedUntil, undefined);
});

test('one click grants up to two minutes once, expiry rechecks the site and cooldown begins at expiry', async () => {
  const { c, attempt, requests, state, advance, alarms, redirects } = unlockClient([quick, standard]);
  const results = await Promise.all([attempt('quick'), attempt('quick')]);
  assert.equal(results.filter(x => x.ok).length, 1);
  assert.equal(state.unlockedUntil, Date.parse('2026-11-08T03:02:00Z'));
  assert.deepEqual(alarms, [state.unlockedUntil]);
  assert.equal(redirects.length, 1);
  const tab = { id: 1, url: 'https://youtube.com/watch' };
  await c.handlePotentialSessionTransition(1, tab);
  assert.equal(requests.length, 1, 'navigating or granting without a hook never records');
  advance(110000);
  c.getCurrentActiveTab = async () => tab;
  let checked;
  c.handlePotentialSessionTransition = async id => { checked = id; };
  await c.checkUnlockExpiry();
  assert.equal(checked, tab.id);
  assert.equal((await attempt('quick')).ok, false);
  const menu = await c.getUnlockState();
  assert.equal(menu.items[0].cooldownSeconds, 600);
  assert.equal(menu.items[1].cooldownSeconds, 0);
  advance(600000);
  assert.equal((await attempt('quick')).status, 'unlock_granted');
});

test('early claims restart waits, a changed rule invalidates them, and five minutes start after waiting', async () => {
  const rules = [{ ...standard, waitSeconds: 420 }];
  const { attempt, advance, c } = unlockClient(rules);
  assert.equal((await attempt('standard')).status, 'timer_started');
  advance(300000);
  assert.equal((await attempt('standard')).status, 'too_early');
  assert.equal((await c.getUnlockState()).items[0].remainingSeconds, 420);
  rules[0].accessMinutes = 15;
  advance(421000);
  assert.equal((await attempt('standard')).status, 'timer_started');
  advance(721000);
  assert.equal((await attempt('standard')).status, 'timer_started');
  advance(421000);
  assert.equal((await attempt('standard')).status, 'unlock_granted');
});

test('only a missing policy gives the old local choices, with no implicit metrics', async () => {
  const { attempt, advance, c, requests } = unlockClient();
  assert.equal((await c.getUnlockState()).items.length, 2);
  assert.equal((await attempt('illegal')).status, 'timer_started');
  advance(31000);
  assert.equal((await attempt('illegal')).status, 'unlock_granted');
  assert.deepEqual(requests.slice(1).map(r => r.data), [[['legacy']]]);
  for (const items of [[], [{ ...quick, enabled: false }]]) {
    const d = unlockClient(items);
    assert.equal((await d.c.getUnlockState()).items.length, 0);
    assert.equal((await d.attempt('illegal')).ok, false);
  }
});

test('failed or malformed snapshots never re-enable local unlocks', async () => {
  for (const bad of [null, { ok:false }, {...snapshot([]),config:{temporaryUnlocks:null}}, snapshot([quick,quick]),
    snapshot([{ ...quick, waitSeconds:-1 }]), snapshot([{...quick, onUnlock:{action:'log',metricID:'missing'}}]),
    snapshot([{...quick, onUnlock:{action:'log',metricID:'points',value:'=1'}}])]) {
    const { c, attempt, state } = unlockClient([]);
    c.fetch = async () => response(bad);
    await assert.rejects(attempt('legitimate'), /Could not load/);
    assert.equal(state.pendingUnlock, undefined);
  }
});

test('an explicit zero is logged exactly once without holding up the redirect or retrying', async () => {
  let fail;
  const { attempt, requests, redirects } = unlockClient([{ ...quick, onUnlock: {action:'log',metricID:'points',value:0} }],
    () => new Promise((resolve, reject) => { fail = reject; }));
  assert.equal((await attempt('quick')).status, 'unlock_granted');
  assert.deepEqual(redirects, ['https://youtube.com']);
  fail(Error('timeout'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 2);
  assert.equal(requests[1].key, 'record_metric_iOS');
  assert.deepEqual(requests[1].data, [['points',0]]);
});
