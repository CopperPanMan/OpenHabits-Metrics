// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: code;

const RUNTIME_VERSION = "2.0.0";

// Clock alarms are scheduled to whole minutes. Advance both the calendar
// event end and local access expiry so an alarm cannot precede local expiry.
const SESSION_END_ADVANCE_MINUTES = 1;
const MINUTE_MS = 60000;

const RULES = {
  legitimate_unlock: { wait: 60, minutes: 20 },
  penalty_unlock: { wait: 30, minutes: 10 }
};

function object(value, label) {
  if (typeof value === "string") {
    value = JSON.parse(value);
  }

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(`${label} must be a JSON object.`);
  }

  return value;
}

function date(value) {
  return typeof value === "string" && value.trim()
    ? Date.parse(value)
    : NaN;
}

function offsetMinutes(value) {
  const m = /^([+-])(\d{2})(\d{2})$/.exec(String(value));

  if (!m || +m[2] > 23 || +m[3] > 59) {
    throw new Error("Invalid timezone offset.");
  }

  return (m[1] === "-" ? -1 : 1) *
    (+m[2] * 60 + +m[3]);
}

function offset(now) {
  const n = -now.getTimezoneOffset();

  return (n < 0 ? "-" : "+") +
    String(Math.floor(Math.abs(n) / 60)).padStart(2, "0") +
    String(Math.abs(n) % 60).padStart(2, "0");
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

function storage() {
  const fm = FileManager.iCloud();
  let root;

  try {
    root = fm.bookmarkedPath("Shortcuts");
  } catch (_) {}

  if (!root && typeof FileManager.bookmarkedPath === "function") {
    try {
      root = FileManager.bookmarkedPath("Shortcuts");
    } catch (_) {}
  }

  if (!root) {
    throw new Error(
      "Create a Scriptable bookmark named Shortcuts " +
      "pointing to iCloud Drive/Shortcuts."
    );
  }

  const dir = fm.joinPath(
    fm.joinPath(root, "OpenHabits"),
    "OpenHabits Metrics"
  );

  return {
    read(name) {
      const path = fm.joinPath(dir, name);

      if (!fm.fileExists(path)) {
        return null;
      }

      // Do not wait for iCloud inside the short execution window.
      if (
        typeof fm.isFileDownloaded === "function" &&
        !fm.isFileDownloaded(path)
      ) {
        throw new Error(
          `${name} is not downloaded. Download it in Files.`
        );
      }

      const text = fm.readString(path);

      return text.trim() ? JSON.parse(text) : null;
    },

    write(name, value) {
      if (!fm.fileExists(dir)) {
        fm.createDirectory(dir, true);
      }

      fm.writeString(
        fm.joinPath(dir, name),
        JSON.stringify(value)
      );
    }
  };
}

function unlockState(s, now) {
  const old = s.read("lockouts.json");

  if (old !== null && old !== undefined) {
    if (
      !Number.isFinite(date(old.unlockedUntil)) ||
      !Number.isFinite(date(old.unlockWait)) ||
      typeof old.unlockType !== "string"
    ) {
      throw new Error(
        "Invalid lockouts.json. Repair the file before retrying."
      );
    }

    return old;
  }

  const past = new Date(+now - 60000).toISOString();

  // Initialize in memory; persist only when state changes.
  return {
    unlockedUntil: past,
    unlockWait: past,
    unlockType: ""
  };
}

function validateCache(raw) {
  const c = object(raw, "Cache");

  if (
    c.ok !== true ||
    c.schemaVersion !== "lockouts_cache_v1" ||
    !Number.isFinite(date(c.lastUpdated))
  ) {
    throw new Error("Invalid OpenHabits cache response.");
  }

  object(c.config, "Cache config");

  if (!Array.isArray(c.config.blocks)) {
    throw new Error("Cache config.blocks must be a list.");
  }

  object(c.metricState, "Metric state");
  object(c.metricState.allByID, "Metric entries");
  object(c.virtualDay, "Virtual day");

  if (c.virtualDay.timezoneOffsetRFC2822 !== "") {
    offsetMinutes(c.virtualDay.timezoneOffsetRFC2822);
  }

  return c;
}

function appOpen(s, now) {
  const state = unlockState(s, now);

  const remaining =
    date(state.unlockedUntil) - +now;

  if (remaining > 0) {
    const minutes = Math.ceil(remaining / 60000);

    return {
      route: "allow",
      notification:
        `Unlocked for ${minutes} more ` +
        `${minutes === 1 ? "minute" : "minutes"}.`
    };
  }

  const rule = Object.prototype.hasOwnProperty.call(
    RULES,
    state.unlockType
  )
    ? RULES[state.unlockType]
    : null;

  const elapsed = +now - date(state.unlockWait);

  if (rule && elapsed <= 300000) {
    if (elapsed < rule.wait * 1000) {
      state.unlockWait = now.toISOString();

      s.write("lockouts.json", state);

      return {
        route: "block",
        notification:
          "Early entry reset the timer. " +
          `Wait ${rule.wait} seconds before reopening the app.`
      };
    }

    const penalty = state.unlockType === "penalty_unlock";

    const sessionMinutes = rule.minutes - SESSION_END_ADVANCE_MINUTES;
    const deadline = Math.floor(
      (+now + sessionMinutes * MINUTE_MS) / MINUTE_MS
    ) * MINUTE_MS;

    state.unlockedUntil = new Date(deadline).toISOString();

    state.unlockType = "";

    s.write("lockouts.json", state);

    const end = new Date(
      state.unlockedUntil
    ).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit"
    });

    return {
      route: "allow",
      calendarEnd: state.unlockedUntil,
      calendarMinutes: sessionMinutes,
      penalty,
      notification:
        `${penalty ? "Penalty unlock. " : ""}` +
        `Unlocked until ${end}.`
    };
  }

  // Expired attempts fall through without clearing their fields.
  // Supply the existing evaluator's cache without Shortcut file I/O.
  const cache = validateCache(s.read("lockoutCache.json"));

  return {
    route: "evaluate",
    cacheJSON: JSON.stringify(cache)
  };
}

function beginUnlock(s, now, type) {
  const state = unlockState(s, now);

  state.unlockType = type;
  state.unlockWait = now.toISOString();

  s.write("lockouts.json", state);

  const rule = RULES[type];

  return {
    notification:
      (type === "penalty_unlock"
        ? `${rule.wait}s timer started for penalty unlock.`
        : `${rule.wait}s timer started for legitimate unlock.`) +
      "\nValid for 5 minutes. Attempting early entry will reset the timer."
  };
}

function prepareCache(s, now, input) {
  let cache;

  try {
    cache = s.read("lockoutCache.json");
  } catch (e) {
    // Malformed JSON can be replaced.
    // An unavailable iCloud file must not be overwritten.
    if (e.name !== "SyntaxError") {
      throw e;
    }
  }

  let valid = false;

  try {
    validateCache(cache);
    valid = true;
  } catch (_) {}

  const current = offset(now);

  const age = valid
    ? +now - date(cache.lastUpdated)
    : NaN;

  const previous = valid
    ? cache.virtualDay.timezoneOffsetRFC2822
    : "";

  const hasInput =
    input !== undefined &&
    input !== null &&
    input !== "";

  const fresh =
    valid &&
    age >= 0 &&
    age <= 18000000 &&
    sameDay(new Date(cache.lastUpdated), now) &&
    previous === current;

  if (fresh && hasInput && input !== "fetch_new_cache") {
    const response = object(input, "Metric response");

    if (
      response.ok === false ||
      !Array.isArray(response.metricsByID)
    ) {
      throw new Error(
        "Metric response must contain metricsByID."
      );
    }

    let changed = false;
    const entries = cache.metricState.allByID;

    for (const item of response.metricsByID) {
      if (
        !item ||
        typeof item.metricID !== "string" ||
        item.status === "error" || item.found === false ||
        (item.errors != null && (!Array.isArray(item.errors) || item.errors.length > 0)) ||
        !Object.prototype.hasOwnProperty.call(
          entries,
          item.metricID
        )
      ) {
        continue;
      }

      const entry = entries[item.metricID];

      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry)
      ) {
        continue;
      }

      if (item.value !== undefined && item.value !== null && item.value !== "" &&
          String(entry.value) !== String(item.value)) {
        entry.value = item.value;
        changed = true;
      }
      const reminder = cache.reminderState?.byID?.[item.metricID];
      if (reminder && typeof reminder === "object" && !Array.isArray(reminder) &&
          typeof item.complete === "boolean" && reminder.complete !== item.complete) {
        reminder.complete = item.complete;
        changed = true;
      }
    }

    // One write for all changed metrics.
    // Preserve the snapshot's original lastUpdated.
    if (changed) {
      s.write("lockoutCache.json", cache);
    }

    return {
      cacheOK: 1,
      updatedState: changed ? 1 : ""
    };
  }

  // Preserve the existing throttle, including forced refreshes.
  if (valid && age >= 0 && age <= 15000) {
    return {
      cacheOK: fresh ? 1 : 0,
      updatedState: ""
    };
  }

  const settings = s.read("settings.json");

  if (
    !settings ||
    typeof settings.webAppId !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(settings.webAppId) ||
    typeof settings.openHabitsSecret !== "string" ||
    !settings.openHabitsSecret.trim()
  ) {
    throw new Error(
      "OpenHabits settings missing or invalid. " +
      "Open OpenHabits and check Settings."
    );
  }

  const result = {
    cacheOK: 0,
    updatedState: "",
    url:
      `https://script.google.com/macros/s/${settings.webAppId}/exec`,
    secret: settings.openHabitsSecret,
    clientNow: new Date(
      +now + offsetMinutes(current) * 60000
    )
      .toUTCString()
      .replace("GMT", current)
  };

  if (valid && previous && previous !== current) {
    const hours = (
      offsetMinutes(previous) -
      offsetMinutes(current)
    ) / 60;

    result.notification =
      "OpenHabits updating cache for new timezone " +
      `(UTC ${current}, ${hours >= 0 ? "+" : ""}${hours}h).`;
  }

  return result;
}

function commitCache(s, response) {
  let cache;

  try {
    cache = validateCache(response);
  } catch (_) {
    return {
      cacheOK: 0,
      notification:
        "Error: unable to access Google Drive at this time. " +
        "Invalid OpenHabits cache response. Previous cache retained."
    };
  }

  s.write("lockoutCache.json", cache);

  return {cacheOK: 1};
}

function acknowledgeTimer(s, metricID, submittedSeconds, response) {
  const kept = {acknowledged: 0, notification:
    "Duration kept locally. Recording was not confirmed; check the Sheet before submitting again."};
  const seconds = Number(submittedSeconds);
  if (typeof metricID !== "string" || !metricID.trim() || !["number", "string"].includes(typeof submittedSeconds) ||
      String(submittedSeconds).trim() === "" || !Number.isFinite(seconds) || seconds < 0)
    return kept;
  let record;
  try { record = object(response, "Timer recording response"); } catch (_) { return kept; }
  if (record.ok !== true || !Array.isArray(record.metricsByID) || !record.metricsByID.some(item =>
    item && item.metricID === metricID && (item.status === "written" || item.status === "late_overwritten") &&
    item.found !== false && (item.errors === undefined || (Array.isArray(item.errors) && item.errors.length === 0)))) return kept;
  // Read the latest state only after acknowledgement; preserve other timers and
  // any time added after this submission. No HTTP retry or cache download here.
  const state = object(s.read("timerStates.json"), "Timer state");
  const key = `${metricID}_pendingSeconds`;
  const pending = Number(state[key]);
  if (!Object.prototype.hasOwnProperty.call(state, key) || !["number", "string"].includes(typeof state[key]) ||
      String(state[key]).trim() === "" || !Number.isFinite(pending) || pending < 0)
    return kept;
  state[key] = Math.max(0, pending - seconds);
  s.write("timerStates.json", state);
  return {acknowledged: 1, remainingPending: state[key], notification: ""};
}

function dispatch(raw, s, now) {
  const list = Array.isArray(raw) ? raw : [raw];

  const command = typeof list[0] === "string"
    ? list[0].trim()
    : "";

  switch (command) {
    case "app_open": {
      // The recursive task-block pass only reevaluates the cache.
      // It neither refreshes the cache nor processes unlock state.
      if (list[1] === "task_block") {
        const cache = validateCache(
          s.read("lockoutCache.json")
        );

        return {
          route: "evaluate",
          cacheJSON: JSON.stringify(cache)
        };
      }

      return appOpen(s, now);
    }

    case "evaluator_input": {
      const result = object(list[1], "App-open result");
      const cache = validateCache(result.cacheJSON);

      const title = typeof list[2] === "string"
        ? list[2]
        : "";

      return JSON.stringify({
        cache,
        presetOverride: title || null
      });
    }

    case "begin_legitimate":
      return beginUnlock(s, now, "legitimate_unlock");

    case "begin_penalty":
      return beginUnlock(s, now, "penalty_unlock");

    case "cache_prepare":
      return prepareCache(s, now, list[1]);

    case "cache_commit":
      return commitCache(s, list[1]);

    case "timer_ack":
      return acknowledgeTimer(s, list[1], list[2], list[3]);

    default:
      throw new Error("Unknown OpenHabits Runtime command.");
  }
}

// Runtime-owned state, separate from settings.json (which Insights rewrites).
const PRESET_REGISTRY_FILE = "presetRegistry.json";
const PRESET_REGISTRY_SCHEMA = "openhabits_preset_registry_v1";
const PRESET_REMOVAL_WAIT_MS = 2 * MINUTE_MS;
const DEFAULT_PRESET_CALENDAR = "App Lockout Settings";

function localDayKey(now) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function localMidnight(now, days = 0) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
}

function presetRegistry(s) {
  const registry = s.read(PRESET_REGISTRY_FILE);
  if (registry == null) return { schemaVersion: PRESET_REGISTRY_SCHEMA, lastForecastKey: "", days: {} };
  if (registry.schemaVersion !== PRESET_REGISTRY_SCHEMA || typeof registry.lastForecastKey !== "string") {
    throw new Error("Invalid presetRegistry.json. Repair the file before retrying.");
  }
  object(registry.days, "Preset registry days");
  for (const [day, entry] of Object.entries(registry.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !entry ||
        !(entry.expected === null || (typeof entry.expected === "string" && entry.expected.trim())) ||
        !(entry.missingSince === null || Number.isFinite(date(entry.missingSince))) ||
        typeof entry.cleared !== "boolean" ||
        (entry.cleared && (entry.expected !== null || entry.missingSince !== null))) {
      throw new Error("Invalid presetRegistry.json. Repair the file before retrying.");
    }
  }
  return registry;
}

function presetCalendarName(cache) {
  return String((cache.config.globals || {}).presetCalendarName || DEFAULT_PRESET_CALENDAR);
}

async function readPresetEvents(name, start, end) {
  const accessError = () => new Error('Warning: Scriptable could not read your calendars. Check calendar access for Scriptable in Settings, then try again.');
  let calendars;
  try {
    calendars = (await Calendar.forEvents()).filter(calendar => calendar.title === name);
  } catch (_) {
    throw accessError();
  }
  if (!calendars.length) {
    throw new Error(`Warning: No calendar named '${name}' was found. Create it in Calendar, then add your presets as all-day events, one per day. If it already exists, allow Scriptable access to it in Settings.`);
  }
  if (calendars.length > 1) {
    throw new Error(`Warning: More than one calendar is named '${name}'. Rename the extra calendars so only one uses this name.`);
  }
  try {
    return await CalendarEvent.between(start, end, calendars);
  } catch (_) {
    throw accessError();
  }
}

function presetOnDay(events, day) {
  const end = localMidnight(day, 1);
  const titles = [...new Set(events.filter(event => event.isAllDay && +event.startDate < +end && +event.endDate > +day)
    .map(event => String(event.title || "").trim()).filter(Boolean))];
  if (titles.length > 1) throw new Error(`Use one all-day preset per day (${localDayKey(day)}).`);
  return titles[0] || null;
}

async function preparePresetRegistry(s, now, cache, readEvents) {
  const registry = presetRegistry(s);
  const today = localDayKey(now);
  const name = presetCalendarName(cache);
  const key = `${today}|${offset(now)}|${name}`;
  if (registry.lastForecastKey === key) return;
  const events = await readEvents(name, localMidnight(now), localMidnight(now, 8));
  // Validate the whole forecast before changing persistent state.
  const forecast = Array.from({ length: 8 }, (_, i) => {
    const day = localMidnight(now, i);
    return [localDayKey(day), presetOnDay(events, day)];
  });
  for (const [day, expected] of forecast) {
    const old = registry.days[day];
    if (expected && !(old && old.cleared)) {
      // Today's live observation is resolved by evaluator_input. A daily
      // refresh must not reset a removal countdown or resurrect a tombstone.
      if (day !== today || !old) registry.days[day] = { expected, missingSince: null, cleared: false };
    } else if (!old) registry.days[day] = { expected: null, missingSince: null, cleared: false };
    // An absent forecast event never erases an already known expectation.
  }
  for (const day of Object.keys(registry.days)) if (day < today) delete registry.days[day];
  registry.lastForecastKey = key;
  s.write(PRESET_REGISTRY_FILE, registry);
}

async function managedEvaluatorInput(result, title, s, now, readEvents) {
  const cache = validateCache(result.cacheJSON);
  const registry = presetRegistry(s);
  const today = localDayKey(now);
  const name = presetCalendarName(cache);
  // Existing Locked supplies today's native Calendar title. Verify an empty
  // result through Scriptable, so denied access is never interpreted as a deletion.
  // Read the configured calendar ourselves when it differs from Locked's default.
  let current = typeof title === "string" ? title.trim() : "";
  if (!current || name !== DEFAULT_PRESET_CALENDAR) {
    const events = await readEvents(name, localMidnight(now), localMidnight(now, 1));
    current = presetOnDay(events, localMidnight(now));
  }
  const before = JSON.stringify(registry);
  let entry = registry.days[today] || { expected: null, missingSince: null, cleared: false };
  let notice = "";
  if (current) {
    // Preset changes are immediate; a real event also cancels deletion hold.
    entry = { expected: current, missingSince: null, cleared: false };
  } else if (entry.expected) {
    if (!entry.missingSince) entry.missingSince = now.toISOString();
    const remaining = PRESET_REMOVAL_WAIT_MS - (+now - date(entry.missingSince));
    if (remaining <= 0) entry = { expected: null, missingSince: null, cleared: true };
    else notice = `Preset ${entry.expected} was removed. Its rules remain for ${Math.ceil(remaining / 1000)} seconds. Use Allowed for a temporary unlock. `;
  }
  registry.days[today] = entry;
  if (JSON.stringify(registry) !== before) s.write(PRESET_REGISTRY_FILE, registry);
  if (!entry.expected) cache.config.blocks = [];
  if (notice) {
    for (const block of cache.config.blocks) {
      block.onBlock = { ...block.onBlock, message: notice + ((block.onBlock || {}).message || "Access blocked.") };
    }
  }
  return JSON.stringify({ cache, presetOverride: entry.expected });
}

// Preserve the synchronous command helpers for existing consumers. The actual
// Scriptable entry point adds versioned calendar policy to evaluation results.
async function dispatchManaged(raw, s, now, readEvents = readPresetEvents) {
  if (typeof raw === "string" && raw.trim().startsWith("{")) raw = JSON.parse(raw);
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.op) return openHabitsRequest(raw, s, now);
  const list = Array.isArray(raw) ? raw : [raw];
  const command = typeof list[0] === "string" ? list[0].trim() : "";
  if (command === "evaluator_input") {
    const result = object(list[1], "App-open result");
    if (result.presetPolicy === PRESET_REGISTRY_SCHEMA) {
      return managedEvaluatorInput(result, list[2], s, now, readEvents);
    }
  }
  const result = dispatch(raw, s, now);
  if (command === "app_open" && result.route === "evaluate") {
    if (list[1] !== "task_block") await preparePresetRegistry(s, now, validateCache(result.cacheJSON), readEvents);
    result.presetPolicy = PRESET_REGISTRY_SCHEMA;
  }
  return result;
}

// The native shortcut builds these envelopes. External Shortcut Input is only
// parsed inside begin(). It cannot choose an endpoint or resume a request.
const LOGGER_SCRIPT = "OpenHabits Logger";

function done(result, notification = "") {
  return {route:"done", result, notification, needsSnapshot:false,
    runCalendarCleanup:false, updateNotion:false, vibrate:false};
}

function problem(message) {
  return done({ok:false, cacheOK:0, updatedState:"", metricsByID:[], errors:[message]}, message);
}

function connection(s, candidate) {
  const settings = candidate || s.read("settings.json");
  if (!settings || typeof settings.webAppId !== "string" ||
      !/^[A-Za-z0-9_-]+$/.test(settings.webAppId) ||
      typeof settings.openHabitsSecret !== "string" || !settings.openHabitsSecret.trim()) {
    throw new Error("Open OpenHabits and check Settings.");
  }
  return {url:"https://script.google.com/macros/s/" + settings.webAppId + "/exec",
    secret:settings.openHabitsSecret};
}

function snapshotPlan(state, prepared, extra = {}) {
  if (!prepared.url) return state;
  return {...state, needsSnapshot:true, url:prepared.url,
    snapshotBody:JSON.stringify({key:"config_snapshot", secret:prepared.secret, clientNow:prepared.clientNow}),
    context:JSON.stringify({state, ...extra})};
}

function requestSync(s, now, {background = false, candidate} = {}) {
  // A different connection must be validated against the new Sheet, even
  // when the previous connection has a fresh snapshot.
  const source = candidate ? {read:k => k === "settings.json" ? candidate : null} : s;
  const prepared = prepareCache(source, now, "fetch_new_cache");
  const plan = done({cacheOK:prepared.cacheOK, updatedState:prepared.updatedState || ""},
    prepared.notification || (!prepared.url && !background ? "No new snapshot. Wait 15 seconds and sync again." : ""));
  plan.route = "sync";
  return snapshotPlan(plan, prepared, {background, candidate});
}

function finishSnapshot(s, req) {
  const {state, background, candidate} = object(req.context, "Sync context");
  const record = state.route !== "sync";
  let status;
  try {
    const snapshot = validateCache(req.response);
    if (!snapshot.generatedAtISO) throw new Error("Missing snapshot date.");
    const synced = snapshot;
    if (candidate) {
      // Verify the candidate before replacing either local file.
      const previous = s.read("settings.json");
      s.write("settings.json", {...previous, ...candidate});
      try { s.write("lockoutCache.json", synced); }
      catch (error) { s.write("settings.json", previous || {}); throw error; }
    } else {
      commitCache(s, synced);
    }
    const count = synced.loggerMenu?.items?.length;
    status = {cacheOK:1, updatedState:"", refreshed:true};
    if (!record && !background) {
      state.notification = [state.notification, candidate ? "Settings updated." : "",
        count == null ? "Synced. Enable Logger Menu in the editor to add items." :
          "Synced " + count + " menu items."].filter(Boolean).join("\n");
    }
  } catch (_) {
    status = {cacheOK:0, updatedState:"", refreshed:false};
    state.notification = [state.notification, "Sync failed. Check your connection and settings."].filter(Boolean).join("\n");
  }
  // A failed secondary fetch cannot invalidate an acknowledged recording.
  if (!record) state.result = status;
  state.needsSnapshot = false;
  return state;
}

function beginRequest(raw, s, now) {
  const input = typeof raw === "string" ? raw.trim() : raw;
  if (input === "fetch_new_cache") return requestSync(s, now, {background:true});
  const empty = input == null || input === "";
  const cmd = empty ? null : typeof input === "string" ? JSON.parse(input) : input;
  if (!empty && (!cmd || typeof cmd !== "object")) throw new Error("Invalid input.");
  if (cmd?.action === "sync" && Object.keys(cmd).length === 1) return requestSync(s, now);
  if (Array.isArray(cmd) || cmd?.action === "submit") {
    const entries = Array.isArray(cmd) ? cmd : cmd.entries;
    if (!Array.isArray(entries) || !entries.length || entries.some(e =>
      !Array.isArray(e) || e.length < 1 || e.length > 2 ||
      typeof e[0] !== "string" || !e[0].trim() ||
      (e.length === 2 && typeof e[1] !== "string" && !Number.isFinite(e[1]))) ||
      new Set(entries.map(e=>e[0])).size !== entries.length) {
      throw new Error("Invalid metric batch.");
    }
    const {url,secret} = connection(s);
    return {...done({}),route:"record", url, vibrate:cmd.action === "submit" && cmd.vibrate === true,
      recordBody:JSON.stringify({key:"record_metric_iOS",secret,data:entries}),
      context:JSON.stringify({entries, url})};
  }
  if (cmd && (!["log","timer","shortcut"].includes(cmd.action) || typeof cmd.id !== "string" ||
      !cmd.id.trim() || Object.keys(cmd).length !== (cmd.action === "timer" ? 3 : 2) ||
      (cmd.action === "timer" && !["start","stop","toggle","start_overwrite"].includes(cmd.command)))) {
    throw new Error("Unknown menu command.");
  }
  return {...done({}),route:"menu", menuURL:"scriptable:///run/" + encodeURIComponent(LOGGER_SCRIPT) +
    "?request=" + encodeURIComponent("v1:" + (cmd ? JSON.stringify(cmd) : "")) + "&tap=1"};
}

function feedback(reply) {
  const lines = Array.isArray(reply.errors) ? reply.errors.slice() : [];
  for (const entry of reply.metricsByID) {
    if (entry?.status === "error" || entry?.errors?.length) {
      lines.push(...(Array.isArray(entry.errors) && entry.errors.length ? entry.errors :
        [(entry.metricID || "Metric") + " could not be recorded."]));
    }
  }
  if (Array.isArray(reply.messages) && reply.messages.length) {
    let text = reply.messages.join("\n");
    const delta = Number(reply.pointsDelta) || 0, total = Number(reply.todayPoints) || 0;
    const round = n => Math.round(n * 10) / 10;
    if (delta > 0 || total > 0) text += " (" + (delta >= 0 ? "+" : "") + round(delta) + "pts = " + round(total) + ")";
    lines.push(text);
  }
  return [...new Set(lines)].join("\n");
}

function finishRecording(s, now, req) {
  const {entries, url} = object(req.context, "Recording context");
  let reply;
  try {
    reply = object(req.response, "Recording response");
    if (typeof reply.ok !== "boolean" || !Array.isArray(reply.metricsByID)) throw new Error();
  } catch (_) {
    return problem("Recording unconfirmed. Check the Sheet before retrying.");
  }
  const plan = done(reply, feedback(reply));
  if (!reply.ok) {
    plan.notification ||= "Recording failed. Check the Sheet.";
    return plan;
  }
  const accepted = new Set();
  for (const [id] of entries) {
    const rows = reply.metricsByID.filter(m => m && m.metricID === id);
    const r = rows[0];
    if (rows.length === 1 && ["written","kept_first","late_overwritten"].includes(r.status) &&
        r.found !== false && (r.errors == null || (Array.isArray(r.errors) && !r.errors.length))) accepted.add(id);
  }
  if (accepted.size !== entries.length) {
    plan.notification = [plan.notification, "Check the Sheet. Do not repeat confirmed entries."].filter(Boolean).join("\n");
  }
  if (!accepted.size) return plan;
  plan.runCalendarCleanup = true;
  plan.recordResponse = reply;
  try {
    const active = connection(s);
    if (active.url !== url) throw new Error("Connection changed");
    if (reply.metricsByID.some(r => r && accepted.has(r.metricID) && r.writeToNotion === true)) {
      plan.updateNotion = true;
      plan.url = url;
      plan.notionBody = JSON.stringify({key:"update_metric_notion",secret:active.secret,
        data:entries.filter(([id]) => accepted.has(id))});
    }
    const prepared = prepareCache(s, now, {...reply,metricsByID:reply.metricsByID.filter(r=>r && accepted.has(r.metricID))});
    if (prepared.notification) plan.notification = [plan.notification,prepared.notification].filter(Boolean).join("\n");
    return snapshotPlan(plan, prepared);
  } catch (_) {
    plan.notification = [plan.notification,"Local update incomplete. Sync OpenHabits."].filter(Boolean).join("\n");
    return plan;
  }
}

function openHabitsRequest(request, s, now) {
  try {
    switch (request.op) {
      case "begin": return beginRequest(request.input, s, now);
      case "configure": {
        const webAppId = String(request.webAppId || "").trim();
        const previous = s.read("settings.json");
        const secret = request.secret || (webAppId === previous?.webAppId ? previous.openHabitsSecret : "");
        const candidate = {webAppId, openHabitsSecret:secret};
        connection(s, candidate);
        return requestSync(s, now, {candidate});
      }
      case "record_response": return finishRecording(s, now, request);
      case "snapshot_response": return finishSnapshot(s, request);
      default: return problem("Unknown OpenHabits operation.");
    }
  } catch (_) {
    return problem("Check your OpenHabits input, settings and Shortcuts bookmark.");
  }
}


async function main() {
  let result;

  try {
    result = await dispatchManaged(
      args.shortcutParameter,
      storage(),
      new Date()
    );
  } catch (error) {
    result = {
      route: "block",
      cacheOK: 0,
      updatedState: "",
      notification:
        `OpenHabits: ${error.message || String(error)}`
    };
  }

  Script.setShortcutOutput(result);
  Script.complete();
}

await main();
