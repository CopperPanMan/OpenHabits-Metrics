const DEFAULTS = {
  blockedDomains: ['youtube.com', 'instagram.com', 'reddit.com', 'facebook.com'],
  unlockedUntil: 0,
  pendingUnlock: null,
  unlockCooldowns: {},
  illegalUnlockWaitSeconds: 30,
  legitimateUnlockWaitSeconds: 60,
  lockoutsServerUrl: '',
  lockoutsSecret: '',
  metricLogKey: 'record_metric_iOS',
  screenTimeDurationMetricID: '',
  illegalUnlockMetricID: '',
  screenTimeLoggingEnabled: false,
  notificationsEnabled: true
};

const SERVER_DECISION_KEYS = ['app_closer'];
const ACTIVE_SESSION_KEYS = ['activeScreenTimeSession', 'sessionCandidateToken'];
const SERVER_TIMEOUT_MS = 3000;

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const patch = {};

  Object.keys(DEFAULTS).forEach((key) => {
    if (existing[key] === undefined) {
      patch[key] = DEFAULTS[key];
    }
  });

  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }

  const expiry = await ensureUnlockedUntilExists();
  if (expiry > Date.now()) await chrome.alarms.create(EXPIRY_ALARM, { when: expiry });
  await ensureScreenTimeStateExists();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab.url || changeInfo.status !== 'loading') {
    return;
  }

  await handlePotentialSessionTransition(tabId, tab, { reason: 'tab_updated' });
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await getTabSafe(tabId);
  await handlePotentialSessionTransition(tabId, tab, { reason: 'tab_activated' });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await endScreenTimeSessionIfNeeded({ reason: 'tab_removed', tabId });
  await clearSessionCandidateIfMatches(tabId);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await endScreenTimeSessionIfNeeded({ reason: 'window_blurred' });
    return;
  }

  const activeTab = await getCurrentActiveTab();
  await handlePotentialSessionTransition(activeTab ? activeTab.id : null, activeTab, { reason: 'window_focused' });
});

chrome.idle.onStateChanged.addListener(async () => {
  const activeTab = await getCurrentActiveTab();
  await handlePotentialSessionTransition(activeTab ? activeTab.id : null, activeTab, { reason: 'idle_state_changed' });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    sendResponse({ ok: false, error: 'Invalid message.' });
    return false;
  }

  if (message.action === 'attempt_unlock') {
    handleUnlockAttempt(message.type, message.targetUrl, sender)
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.action === 'save_options') {
    saveOptions(message.payload)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.action === 'get_options') {
    getConfig()
      .then((cfg) => sendResponse({ ok: true, cfg }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.action === 'get_unlock_state') {
    getUnlockState()
      .then((unlockState) => sendResponse({ ok: true, unlockState }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  sendResponse({ ok: false, error: 'Unknown action.' });
  return false;
});

// The sheet owns the rules. Waits, grants and cooldowns belong to this Chrome profile.
let policyCache;
let unlockQueue = Promise.resolve();
const MINUTE = 60000;
const EXPIRY_ALARM = 'openhabits-unlock-end';

function fallbackOptions(cfg) {
  const metricID = String(cfg.illegalUnlockMetricID || '').trim();
  return [
    { id: 'legitimate', name: 'Legitimate Unlock', waitSeconds: parseUnlockWaitSeconds(cfg.legitimateUnlockWaitSeconds, 60),
      accessMinutes: 20, cooldownMinutes: 0, fallback: true },
    { id: 'illegal', name: 'Illegal Unlock', waitSeconds: parseUnlockWaitSeconds(cfg.illegalUnlockWaitSeconds, 30),
      accessMinutes: 10, cooldownMinutes: 0, fallback: true, metricID }
  ];
}

function parseUnlockOptions(snapshot, cfg) {
  const invalid = () => { throw Error('Check Temporary Unlocks in the OpenHabits Config Editor.'); };
  if (snapshot?.ok !== true || snapshot.schemaVersion !== 'lockouts_cache_v1' ||
      !snapshot.config || typeof snapshot.config !== 'object' || Array.isArray(snapshot.config)) invalid();
  const policy = snapshot.config.temporaryUnlocks;
  if (policy === undefined) return fallbackOptions(cfg);
  if (policy?.version !== 1 || !Array.isArray(policy.items)) invalid();
  const ids = new Set(), names = new Set();
  const validID = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id);
  const whole = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
  return policy.items.map(item => {
    const name = typeof item?.name === 'string' ? item.name.trim() : '';
    if (!name || /[\r\n]/.test(name) || names.has(name.toLowerCase()) || !validID(item.id) ||
        ids.has(item.id) || typeof item.enabled !== 'boolean' ||
        !whole(item.waitSeconds, 0, 86400) || !whole(item.accessMinutes, 2, 1440) ||
        !whole(item.cooldownMinutes, 0, 8e15 / MINUTE)) invalid();
    names.add(name.toLowerCase());
    ids.add(item.id);
    const { id, waitSeconds, accessMinutes, cooldownMinutes, onUnlock: hook } = item;
    const option = { id, name, waitSeconds, accessMinutes, cooldownMinutes };
    if (hook?.action === 'shortcut' && typeof hook.shortcut === 'string' && hook.shortcut.trim()) {
      option.phoneOnly = true;
    } else if (hook?.action === 'log') {
      const { metricID, value } = hook;
      if (!validID(metricID) || !Object.hasOwn(snapshot.metricState?.allByID || {}, metricID) ||
          snapshot.metricState.allByID[metricID]?.found !== true ||
          !(value === undefined || Number.isFinite(value) ||
            (typeof value === 'string' && value.trim() && !/^\s*=/.test(value)))) invalid();
      Object.assign(option, { metricID, value });
    } else if (hook !== undefined) invalid();
    return item.enabled ? option : null;
  }).filter(Boolean);
}

async function fetchUnlockOptions(cfg) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await postServerJson(cfg, 'config_snapshot', null, controller.signal);
    if (!response.ok) throw Error('Snapshot unavailable');
    return parseUnlockOptions(JSON.parse(await response.text()), cfg);
  } catch {
    throw Error('Could not load temporary unlocks. Check the server connection and unlock settings.');
  } finally {
    clearTimeout(timeout);
  }
}

async function unlockOptions(cfg) {
  if (!cfg.lockoutsServerUrl) return fallbackOptions(cfg);
  // Share one in-flight read across blocked tabs. Never persist the server response.
  const key = JSON.stringify([cfg.lockoutsServerUrl, cfg.lockoutsSecret, fallbackOptions(cfg)]);
  if (policyCache?.key === key && policyCache.until > Date.now()) return policyCache.promise;
  const entry = { key, until: Date.now() + MINUTE, promise: fetchUnlockOptions(cfg) };
  policyCache = entry;
  try {
    return await entry.promise;
  } catch (error) {
    if (policyCache === entry) policyCache = undefined;
    throw error;
  }
}

function remainingWait(option, pending, now) {
  if (!option.waitSeconds || pending?.rule !== JSON.stringify(option)) return null;
  const elapsed = now - pending.startedAt;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > option.waitSeconds * 1000 + 5 * MINUTE) return null;
  return Math.max(0, Math.ceil(option.waitSeconds - elapsed / 1000));
}

function cooldownEnd(cfg, id) {
  return Object.hasOwn(cfg.unlockCooldowns, id) ? cfg.unlockCooldowns[id] : 0;
}

async function getUnlockState() {
  const cfg = await getConfig();
  const options = await unlockOptions(cfg);
  const now = Date.now();
  return {
    active: cfg.unlockedUntil > now,
    items: options.map(option => ({
      id: option.id, name: option.name, waitSeconds: option.waitSeconds, accessMinutes: option.accessMinutes,
      cooldownMinutes: option.cooldownMinutes, phoneOnly: Boolean(option.phoneOnly), metricID: option.metricID,
      remainingSeconds: remainingWait(option, cfg.pendingUnlock, now),
      cooldownSeconds: Math.max(0, Math.ceil((cooldownEnd(cfg, option.id) - now) / 1000))
    }))
  };
}

function handleUnlockAttempt(id, targetUrl, sender) {
  const run = () => attemptUnlock(id, targetUrl, sender);
  unlockQueue = unlockQueue.then(run, run);
  return unlockQueue;
}

async function attemptUnlock(id, targetUrl, sender) {
  const cfg = await getConfig();
  if (!Number.isInteger(sender?.tab?.id) || typeof targetUrl !== 'string' ||
      !isHttpUrl(targetUrl) || !matchBlockedDomain(targetUrl, cfg.blockedDomains)) {
    return { ok: false, error: 'Reopen the protected site.' };
  }
  const option = (await unlockOptions(cfg)).find(item => item.id === id);
  const now = Date.now();
  if (!option || option.phoneOnly || cooldownEnd(cfg, id) > now || cfg.unlockedUntil > now) {
    return { ok: false, error: 'This option is unavailable. Reopen the site.' };
  }
  const remaining = remainingWait(option, cfg.pendingUnlock, now);
  if (option.waitSeconds && remaining !== 0) {
    await chrome.storage.local.set({ pendingUnlock: { rule: JSON.stringify(option), startedAt: now } });
    return { ok: true, status: remaining === null ? 'timer_started' : 'too_early', waitSeconds: option.waitSeconds };
  }

  const unlockedUntil = (option.fallback ? now : Math.floor(now / MINUTE) * MINUTE) + option.accessMinutes * MINUTE;
  const unlockCooldowns = Object.fromEntries(Object.entries(cfg.unlockCooldowns).filter(([, end]) => end > now));
  if (option.cooldownMinutes) unlockCooldowns[id] = unlockedUntil + option.cooldownMinutes * MINUTE;
  await chrome.storage.local.set({ unlockedUntil, pendingUnlock: null, unlockCooldowns });
  await chrome.alarms.create(EXPIRY_ALARM, { when: unlockedUntil });
  // Do not block the redirect or retry an ambiguous write.
  if (option.metricID) void sendMetricIfConfigured(option.metricID, cfg, option.value);
  void notify(option.name + ' until ' + new Date(unlockedUntil).toLocaleTimeString() + '.');
  await chrome.tabs.update(sender.tab.id, { url: targetUrl });
  return { ok: true, status: 'unlock_granted', unlockedUntil };
}

async function checkUnlockExpiry() {
  const cfg = await getConfig();
  if (cfg.unlockedUntil > Date.now()) {
    await chrome.alarms.create(EXPIRY_ALARM, { when: cfg.unlockedUntil });
    return;
  }
  const tab = await getCurrentActiveTab();
  if (isTrackedDistractingTab(tab, cfg)) await handlePotentialSessionTransition(tab.id, tab, { reason: 'unlock_expired' });
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === EXPIRY_ALARM) return checkUnlockExpiry();
});
chrome.runtime.onStartup.addListener(checkUnlockExpiry);

function parseUnlockWaitSeconds(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  const rounded = Math.round(parsed);
  if (rounded < 1) {
    return fallback;
  }

  return rounded;
}
async function saveOptions(payload) {
  const blockedDomains = parseDomainList(payload.blockedDomains);

  await chrome.storage.local.set({
    blockedDomains,
    lockoutsServerUrl: String(payload.lockoutsServerUrl || '').trim(),
    lockoutsSecret: String(payload.lockoutsSecret || '').trim(),
    metricLogKey: String(payload.metricLogKey || '').trim() || DEFAULTS.metricLogKey,
    screenTimeDurationMetricID: String(payload.screenTimeDurationMetricID || '').trim(),
    illegalUnlockMetricID: String(payload.illegalUnlockMetricID || '').trim(),
    illegalUnlockWaitSeconds: parseUnlockWaitSeconds(payload.illegalUnlockWaitSeconds, DEFAULTS.illegalUnlockWaitSeconds),
    legitimateUnlockWaitSeconds: parseUnlockWaitSeconds(payload.legitimateUnlockWaitSeconds, DEFAULTS.legitimateUnlockWaitSeconds),
    screenTimeLoggingEnabled: Boolean(payload.screenTimeLoggingEnabled),
    notificationsEnabled: Boolean(payload.notificationsEnabled)
  });
}

function parseDomainList(raw) {
  if (!raw) {
    return [];
  }

  const parsed = String(raw)
    .split(/\n|,/) 
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .map((domain) => domain.replace(/^https?:\/\//, '').replace(/\/$/, ''));

  return Array.from(new Set(parsed));
}

async function getConfig() {
  const cfg = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return {
    ...DEFAULTS,
    ...cfg,
    blockedDomains: Array.isArray(cfg.blockedDomains) ? cfg.blockedDomains : DEFAULTS.blockedDomains
  };
}

function matchBlockedDomain(url, blockedDomains) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (blockedDomains || []).find((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch (error) {
    return null;
  }
}

function isHttpUrl(url) {
  return url.startsWith('http://') || url.startsWith('https://');
}

async function ensureUnlockedUntilExists() {
  const { unlockedUntil } = await chrome.storage.local.get(['unlockedUntil']);
  if (!unlockedUntil) {
    const now = Date.now();
    await chrome.storage.local.set({ unlockedUntil: now });
    return now;
  }
  return Number(unlockedUntil);
}

async function ensureScreenTimeStateExists() {
  const existing = await chrome.storage.local.get(ACTIVE_SESSION_KEYS);
  const patch = {};

  if (existing.activeScreenTimeSession === undefined) {
    patch.activeScreenTimeSession = null;
  }

  if (existing.sessionCandidateToken === undefined) {
    patch.sessionCandidateToken = 0;
  }

  if (Object.keys(patch).length > 0) {
    await chrome.storage.local.set(patch);
  }
}

async function handlePotentialSessionTransition(tabId, tab, details) {
  const cfg = await getConfig();
  const effectiveTab = tab || await getTabSafe(tabId);

  if (await shouldKeepCurrentSession(cfg, effectiveTab)) {
    return;
  }

  await endScreenTimeSessionIfNeeded({ reason: (details && details.reason) || 'transition', tabId: effectiveTab && effectiveTab.id }, cfg);

  if (!effectiveTab || !isTrackedDistractingTab(effectiveTab, cfg)) {
    await clearSessionCandidateIfMatches(effectiveTab && effectiveTab.id);
    return;
  }

  const now = Date.now();
  const unlockedUntil = await ensureUnlockedUntilExists();
  if (now < unlockedUntil) {
    const remainingMin = Math.ceil((unlockedUntil - now) / 60000);
    notify(`Lockouts: ${remainingMin}m remaining in current unlock session.`);
    return;
  }

  const stableBeforeDecision = await isStableActiveTab(effectiveTab.id, cfg);
  if (!stableBeforeDecision) {
    return;
  }

  const candidateToken = await createSessionCandidate(effectiveTab.id, effectiveTab.url);
  const serverDecision = await queryServerBlockDecision(cfg);
  const tabStillStable = await isStableCandidateStillCurrent(candidateToken, effectiveTab.id, effectiveTab.url, cfg);

  if (!tabStillStable) {
    return;
  }

  if (!serverDecision.allowed) {
    const message = serverDecision.message || 'Access blocked because the server could not provide a lockout decision. Try opening the site again.';
    const redirect = chrome.runtime.getURL(`blocked.html?target=${encodeURIComponent(effectiveTab.url)}&message=${encodeURIComponent(message)}`);
    await chrome.tabs.update(effectiveTab.id, { url: redirect });
    await clearSessionCandidate(candidateToken);
    return;
  }

  if (serverDecision.warning) await reportServerWarning(serverDecision.warning);
  await startScreenTimeSessionIfEligible(effectiveTab, cfg, candidateToken, Boolean(serverDecision.warning));
}

async function shouldKeepCurrentSession(cfg, tab) {
  const session = await getActiveScreenTimeSession();
  if (!session) {
    return false;
  }

  // A fail-open session must check again on the next navigation/activation.
  if (session.decisionUnavailable) return false;

  if (!cfg.screenTimeLoggingEnabled) {
    return false;
  }

  return isSameTrackedSessionTab(session, tab) && await isStableActiveTab(session.tabId, cfg);
}

function isSameTrackedSessionTab(session, tab) {
  if (!session || !tab) {
    return false;
  }

  return session.tabId === tab.id && session.url === tab.url;
}

async function getActiveScreenTimeSession() {
  const { activeScreenTimeSession } = await chrome.storage.local.get(['activeScreenTimeSession']);
  return activeScreenTimeSession || null;
}

async function createSessionCandidate(tabId, url) {
  const { sessionCandidateToken } = await chrome.storage.local.get(['sessionCandidateToken']);
  const nextToken = Number(sessionCandidateToken || 0) + 1;
  await chrome.storage.local.set({
    sessionCandidateToken: nextToken,
    pendingScreenTimeCandidate: { token: nextToken, tabId, url }
  });
  return nextToken;
}

async function clearSessionCandidate(token) {
  const { pendingScreenTimeCandidate } = await chrome.storage.local.get(['pendingScreenTimeCandidate']);
  if (!pendingScreenTimeCandidate || pendingScreenTimeCandidate.token !== token) {
    return;
  }
  await chrome.storage.local.remove(['pendingScreenTimeCandidate']);
}

async function clearSessionCandidateIfMatches(tabId) {
  const { pendingScreenTimeCandidate } = await chrome.storage.local.get(['pendingScreenTimeCandidate']);
  if (!pendingScreenTimeCandidate || pendingScreenTimeCandidate.tabId !== tabId) {
    return;
  }
  await chrome.storage.local.remove(['pendingScreenTimeCandidate']);
}

async function isStableCandidateStillCurrent(candidateToken, tabId, url, cfg) {
  const { pendingScreenTimeCandidate } = await chrome.storage.local.get(['pendingScreenTimeCandidate']);
  if (!pendingScreenTimeCandidate || pendingScreenTimeCandidate.token !== candidateToken) {
    return false;
  }

  if (pendingScreenTimeCandidate.tabId !== tabId || pendingScreenTimeCandidate.url !== url) {
    return false;
  }

  return isStableActiveTab(tabId, cfg);
}

async function startScreenTimeSessionIfEligible(tab, cfg, candidateToken, decisionUnavailable = false) {
  await clearSessionCandidate(candidateToken);

  if (!cfg.screenTimeLoggingEnabled || !cfg.screenTimeDurationMetricID) {
    return;
  }

  if (!await isStableActiveTab(tab.id, cfg)) {
    return;
  }

  const session = {
    tabId: tab.id,
    windowId: tab.windowId,
    url: tab.url,
    startedAt: Date.now(),
    decisionUnavailable
  };

  await chrome.storage.local.set({ activeScreenTimeSession: session });
}

async function endScreenTimeSessionIfNeeded(details, cfgOverride) {
  const session = await getActiveScreenTimeSession();
  if (!session) {
    return;
  }

  const cfg = cfgOverride || await getConfig();
  await chrome.storage.local.set({ activeScreenTimeSession: null });

  if (!cfg.screenTimeLoggingEnabled || !cfg.screenTimeDurationMetricID) {
    return;
  }

  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - Number(session.startedAt || Date.now())) / 1000));
  if (elapsedSeconds > 0) {
    void sendMetricIfConfigured(cfg.screenTimeDurationMetricID, cfg, secondsToDuration(elapsedSeconds));
  }
}

function secondsToDuration(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':');
}

function isTrackedDistractingTab(tab, cfg) {
  if (!tab || !tab.url || !isHttpUrl(tab.url)) {
    return false;
  }

  return Boolean(matchBlockedDomain(tab.url, cfg.blockedDomains));
}

async function getCurrentActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tabs && tabs.length ? tabs[0] : null;
}

async function getTabSafe(tabId) {
  if (tabId == null) {
    return null;
  }

  try {
    return await chrome.tabs.get(tabId);
  } catch (error) {
    return null;
  }
}

async function isStableActiveTab(tabId, cfg) {
  if (tabId == null) {
    return false;
  }

  const [tab, idleState, lastFocused] = await Promise.all([
    getTabSafe(tabId),
    chrome.idle.queryState(60),
    chrome.windows.getLastFocused()
  ]);

  if (!tab || !tab.active || !tab.windowId || lastFocused.id !== tab.windowId || !lastFocused.focused) {
    return false;
  }

  if (idleState !== 'active') {
    return false;
  }

  return isTrackedDistractingTab(tab, cfg);
}

async function queryServerBlockDecision(cfg) {
  if (!cfg.lockoutsServerUrl) {
    return { allowed: false, message: 'Access blocked because no server URL is configured. Open extension options and enter your Apps Script /exec URL.' };
  }

  const decisionKeys = getServerDecisionKeys();
  for (const decisionKey of decisionKeys) {
    let result = await fetchServerDecisionForKey(cfg, decisionKey);
    if (result.retryable) {
      result = await fetchServerDecisionForKey(cfg, decisionKey);
    }
    if (!result.shouldFallback) {
      return {
        allowed: result.allowed,
        message: result.message,
        warning: result.warning
      };
    }
  }

  return unavailableServerDecision('The server could not provide a lockout decision. Check the extension connection settings.');
}

function getServerDecisionKeys() {
  return SERVER_DECISION_KEYS;
}

function getClientTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch (error) {
    return '';
  }
}

async function postServerJson(cfg, key, data, signal) {
  const payload = {
    key,
    data,
    secret: cfg.lockoutsSecret || ''
  };

  if (SERVER_DECISION_KEYS.includes(key) || key === 'config_snapshot') {
    payload.timezone = getClientTimezone();
  }

  const headers = {
    'Content-Type': 'application/json'
  };

  if (cfg.lockoutsSecret) {
    headers['OpenHabits-Secret'] = cfg.lockoutsSecret;
  }

  return fetch(cfg.lockoutsServerUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal
  });
}

function deniedServerDecision(message, retryable = false) {
  return { allowed: false, message, shouldFallback: false, retryable };
}

function unavailableServerDecision(message, retryable = false) {
  return { allowed: true, message: '', warning: `Website access allowed. ${message}`, shouldFallback: false, retryable };
}

async function reportServerWarning(message) {
  const now = Date.now();
  const { lastServerWarningAt } = await chrome.storage.local.get(['lastServerWarningAt']);
  if (now - Number(lastServerWarningAt || 0) < 60000) return;
  await chrome.storage.local.set({ lastServerWarningAt: now });
  await notify(message);
}

function serverDecisionMessage(data, cfg) {
  const errors = [].concat(
    Array.isArray(data.errors) ? data.errors : [],
    data.debug && Array.isArray(data.debug.errors) ? data.debug.errors : []
  ).filter(value => typeof value === 'string' && value.trim());
  let message = errors.join(' ');
  // Never expose the configured shared secret in a block-page URL.
  if (cfg.lockoutsSecret) {
    message = message.split(cfg.lockoutsSecret).join('[redacted]');
  }
  return message;
}

function ruleBlockMessage(data) {
  const ui = data.ui || {};
  const block = data.block || {};
  const supplied = [ui.message, block.message].find(value => typeof value === 'string' && value.trim());
  if (supplied) return supplied;
  if (block.type === 'task_block') {
    return 'Access blocked by a task rule: one or more required tasks are incomplete or could not be found.';
  }
  if (block.type === 'duration_block') {
    if (Number.isFinite(ui.usedMinutes) && Number.isFinite(ui.allowedNowMinutes)) {
      return `Access blocked by the screen-time rule: ${ui.usedMinutes} minutes used; ${ui.allowedNowMinutes} minutes allowed right now.`;
    }
    return 'Access blocked by a screen-time rule: the allowance available right now has been reached.';
  }
  if (block.type === 'firstXMinutesAfterTimestamp_block') {
    return 'Access blocked by a waiting-period rule following a recorded activity.';
  }
  return `Access blocked by a configured rule${block.id ? ` (${block.id})` : ''}. The server did not supply a detailed explanation.`;
}

async function fetchServerDecisionForKey(cfg, decisionKey) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS);
  try {
    const response = await postServerJson(cfg, decisionKey, null, controller.signal);
    if (!response.ok) {
      return unavailableServerDecision(
        `The lockouts server returned HTTP ${response.status}. Check the web app deployment.`,
        response.status === 429 || response.status >= 500
      );
    }

    const bodyText = await response.text();
    let data;
    try {
      // Apps Script authentication errors are JSON served as text/plain.
      data = JSON.parse(bodyText);
    } catch (error) {
      return unavailableServerDecision('The lockouts server returned an unreadable response. Check your Apps Script /exec URL and deployment access permissions.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return unavailableServerDecision('The lockouts server returned an invalid decision. Check the web app deployment.');
    }
    if (data.status === 'allowed') {
      return { allowed: true, message: '', shouldFallback: false };
    }
    if (data.status === 'blocked') {
      return deniedServerDecision(ruleBlockMessage(data));
    }
    const details = serverDecisionMessage(data, cfg);
    return unavailableServerDecision(details
      ? `The lockouts server reported an error: ${details}`
      : 'The lockouts server did not return a recognized decision. Check the web app deployment and configuration.');
  } catch (error) {
    return unavailableServerDecision(controller.signal.aborted
      ? 'The lockouts server took too long to respond.'
      : 'The extension could not connect to the lockouts server. Check your connection.', true);
  } finally {
    clearTimeout(timeout);
  }
}

async function sendMetricIfConfigured(metricID, cfg, value) {
  if (!cfg.lockoutsServerUrl || !metricID) {
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS);
  try {
    const tuple = value === undefined ? [metricID] : [metricID, value];
    await postServerJson(cfg, cfg.metricLogKey || DEFAULTS.metricLogKey, [tuple], controller.signal);
  } catch (error) {
    // best effort metric logging
  } finally {
    clearTimeout(timeout);
  }
}

async function notify(message) {
  const { notificationsEnabled } = await chrome.storage.local.get(['notificationsEnabled']);
  if (notificationsEnabled === false) {
    return;
  }

  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO6B2g0AAAAASUVORK5CYII=',
    title: 'Lockouts Client',
    message
  });
}
