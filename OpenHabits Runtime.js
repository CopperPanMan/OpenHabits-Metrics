// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: code;

const RUNTIME_VERSION = "2.2.2";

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

// Optional v1 configuration lives in the existing config_snapshot. A missing
// section keeps the original menu, durations and installed penalty helper.
function temporaryUnlocks(s) {
  const cache = s.read("lockoutCache.json");
  if (cache?.config?.temporaryUnlocks === undefined) return null;
  const policy = validateCache(cache).config.temporaryUnlocks;
  if (policy?.version !== 1 || !Array.isArray(policy.items)) throw new Error("Sync temporary unlock settings.");
  const names = new Set(), ids = new Set();
  const whole = (n, min) => Number.isSafeInteger(n) && n >= min;
  return policy.items.map(item => {
    const name = typeof item?.name === "string" ? item.name.trim() : "";
    if (!name || /[\r\n]/.test(name) || names.has(name.toLowerCase()) ||
        typeof item.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(item.id) ||
        ids.has(item.id) || typeof item.enabled !== "boolean" ||
        !whole(item.waitSeconds, 0) || item.waitSeconds > 86400 || !whole(item.accessMinutes, 2) || item.accessMinutes > 1440 ||
        !whole(item.cooldownMinutes, 0) || item.cooldownMinutes * MINUTE_MS > 8e15) throw new Error("Check temporary unlock settings and sync.");
    names.add(name.toLowerCase());
    ids.add(item.id);
    let shortcut = "", input = "";
    const hook = item.onUnlock;
    if (hook !== undefined) {
      if (hook?.action === "log") {
        const id = hook.metricID;
        if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id) ||
            !Object.prototype.hasOwnProperty.call(cache.metricState.allByID,id) ||
            cache.metricState.allByID[id]?.found !== true ||
            !(hook.value === undefined || Number.isFinite(hook.value) ||
              (typeof hook.value === "string" && hook.value.trim() && !/^\s*=/.test(hook.value)))) {
          throw new Error("Check the unlock metric and sync.");
        }
        shortcut = "OpenHabits";
        input = JSON.stringify([hook.value === undefined ? [id] : [id,hook.value]]);
      } else if (hook?.action === "shortcut" && typeof hook.shortcut === "string" &&
          hook.shortcut.trim() && !/^(allowed|locked|openhabits|openhabits test)$/i.test(hook.shortcut.trim())) {
        shortcut = hook.shortcut.trim();
      } else throw new Error("Check the On unlock action and sync.");
    }
    return {id:item.id,name,enabled:item.enabled,wait:item.waitSeconds,minutes:item.accessMinutes,
      cooldown:item.cooldownMinutes,shortcut,input};
  });
}

function unlockClock(ms) {
  return new Date(ms).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"});
}

function optionLabel(option) {
  return option.name + " · " + (option.wait ? "Wait " + option.wait + "s" : "Instant") +
    " · Up to " + option.minutes + " min";
}

function nextUnlockTime(state, id) {
  if (!Object.prototype.hasOwnProperty.call(state.cooldowns || {}, id)) return 0;
  const entry = state.cooldowns[id];
  if (!Number.isFinite(date(entry))) throw new Error("Invalid unlock cooldown.");
  return date(entry);
}

function unlockMenu(s, now, state = unlockState(s, now), options = temporaryUnlocks(s)) {
  const choices = [], notes = [];
  if (date(state.unlockedUntil) > +now) {
    notes.push("Already unlocked until " + unlockClock(date(state.unlockedUntil)) + ".");
  } else if (!options) {
    choices.push("Unlock after 60 seconds", "Penalty unlock after 30 seconds");
  } else {
    for (const option of options) {
      if (!option.enabled) continue;
      const next = nextUnlockTime(state,option.id);
      if (next > +now) notes.push(option.name + " available at " + unlockClock(next) + ".");
      else choices.push(optionLabel(option));
    }
  }
  const message = notes.join("\n");
  return {choices, prompt:["Temporary Unlocks",message].filter(Boolean).join("\n"),
    notification:choices.length ? "" : message || "No temporary unlocks enabled."};
}

function requestUnlock(s, now, label) {
  const state = unlockState(s, now);
  const options = temporaryUnlocks(s);
  const current = unlockMenu(s, now, state, options);
  if (!current.choices.includes(label)) {
    return {notification:current.notification || "That option is unavailable. Reopen Allowed."};
  }
  if (!options) return beginUnlock(s, now, label === current.choices[0] ? "legitimate_unlock" : "penalty_unlock");
  const rule = options.find(item => item.enabled && optionLabel(item) === label);
  if (!rule) return {notification:"Settings changed. Reopen Allowed."};
  // Taking a request replaces an earlier pending choice. A grant is only
  // consumed on app_open, never while navigating Allowed.
  state.unlockType = "configured_v1";
  state.unlockWait = now.toISOString();
  state.pendingOption = rule;
  s.write("lockouts.json", state);
  const instruction = rule.wait ? "Wait " + rule.wait + " seconds before reopening. Early entry restarts the wait." :
    "Open a protected app now.";
  return {notification:rule.name + ". " + instruction + " Claim within 5 minutes once ready."};
}

function configuredGrant(s, now, state) {
  const pending = state.pendingOption;
  const rule = temporaryUnlocks(s)?.find(item => item.enabled && item.id === pending?.id);
  const elapsed = +now - date(state.unlockWait);
  const clear = () => { state.unlockType = ""; delete state.pendingOption; };
  if (!rule || Object.keys(rule).some(k => rule[k] !== pending[k]) || elapsed < 0 ||
      elapsed > rule.wait * 1000 + 300000 || nextUnlockTime(state,rule.id) > +now) {
    clear();
    s.write("lockouts.json",state);
    return null;
  }
  if (elapsed < rule.wait * 1000) {
    state.unlockWait = now.toISOString();
    s.write("lockouts.json",state);
    return {route:"block",notification:"Early entry reset the timer. Wait " + rule.wait + " seconds before reopening."};
  }
  // Editor minutes already mean the maximum usable time. Use the same
  // minute boundary for local reentry, the Clock alarm and the cooldown.
  const end = (Math.floor(+now / MINUTE_MS) + rule.minutes) * MINUTE_MS;
  state.unlockedUntil = new Date(end).toISOString();
  clear();
  state.cooldowns = Object.fromEntries(Object.entries(state.cooldowns || {}).filter(([,v]) => date(v) > +now));
  if (rule.cooldown) state.cooldowns[rule.id] = new Date(end + rule.cooldown * MINUTE_MS).toISOString();
  s.write("lockouts.json",state);
  return {route:"allow",calendarEnd:state.unlockedUntil,calendarMinutes:rule.minutes,
    penalty:false,unlockShortcut:rule.shortcut,unlockInput:rule.input,
    notification:rule.name + " until " + unlockClock(end) + "."};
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

  if (state.unlockType === "configured_v1") {
    const grant = configuredGrant(s, now, state);
    if (grant) return grant;
  }

  const rule = Object.prototype.hasOwnProperty.call(
    RULES,
    state.unlockType
  )
    ? RULES[state.unlockType]
    : null;

  const elapsed = +now - date(state.unlockWait);

  if (rule && elapsed <= 300000 && !temporaryUnlocks(s)) {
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
      unlockShortcut: "", unlockInput: "",
      penalty,
      notification:
        `${penalty ? "Penalty unlock. " : ""}` +
        `Unlocked until ${end}.`
    };
  }

  // Expired attempts fall through without clearing their fields.
  // Supply the existing evaluator's cache without Shortcut file I/O.
  return evaluationPlan(s, now);
}

function evaluationPlan(s, now) {
  const cache = validateCache(s.read("lockoutCache.json"));
  if (!trackingWindowCurrent(cache, now)) {
    // Never grant a task block from the previous tracking window. Locked
    // already requests a fresh snapshot before retrying a blocked task.
    for (const block of cache.config.blocks) {
      if (block.type !== "task_block") continue;
      for (const id of block.typeSpecific?.task_block_IDs || []) delete cache.metricState.allByID[id];
    }
  }
  return {
    route: "evaluate",
    cacheJSON: JSON.stringify(cache)
  };
}

function beginUnlock(s, now, type) {
  if (temporaryUnlocks(s)) return {notification:"Update Allowed to use your configured temporary unlocks."};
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

function trackingWindowCurrent(cache, now) {
  const v = cache.virtualDay;
  if (v?.enabled && !(Date.parse(v.windowStartISO) <= +now && +now < Date.parse(v.windowEndISO))) return false;
  const clock = cache.correctionClock;
  const stamp = Date.parse(cache.generatedAtISO || cache.lastUpdated);
  if (!clock?.timezone || !Number.isFinite(clock.extension)) return true;
  try {
    const format = new Intl.DateTimeFormat("en-US", {timeZone:clock.timezone,year:"numeric",month:"numeric",day:"numeric"});
    const day = t => format.format(new Date(+t - clock.extension * 3600000));
    return day(stamp) === day(now);
  } catch (_) { return false; }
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

  const currentDay = valid && trackingWindowCurrent(cache, now) &&
    (cache.correctionClock?.timezone || sameDay(new Date(cache.lastUpdated), now));
  const fresh =
    currentDay &&
    age >= 0 &&
    age <= 18000000 &&
    (previous === current || (previous === "" && cache.config.globals?.cacheTimezoneMode === "script"));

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
    const evaluated = Date.parse(response.completionScope?.evaluatedAtISO);
    const entries = cache.metricState.allByID;

    for (const item of response.metricsByID) {
      if (
        !item ||
        typeof item.metricID !== "string" ||
        item.status === "error" || item.status === "late_no_write" || item.found === false ||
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

      const itemStamp = Date.parse(entry.recordedAtISO || cache.generatedAtISO);
      if (Number.isFinite(evaluated) && evaluated < itemStamp) continue;
      const clear = item.status === "late_overwritten" && item.complete === false;
      if (clear || (item.value != null && item.value !== "" &&
          (String(entry.value) !== String(item.value) ||
           (item.status === "written" && String(entry.displayValue) !== String(item.value))))) {
        entry.value = clear ? "" : item.value;
        entry.rawValue = entry.value;
        entry.displayValue = String(entry.value);
        changed = true;
      }
      if (Number.isFinite(evaluated) && evaluated > (itemStamp || 0)) {
        entry.recordedAtISO = response.completionScope.evaluatedAtISO;
        changed = true;
      }
      const score = cache.loggerMenu?.scores?.[item.metricID];
      if (score && typeof score === "object" && Number.isFinite(item.metricPointsToday) &&
          score.earned !== item.metricPointsToday) {
        score.earned = item.metricPointsToday;
        changed = true;
      }
      const reminder = cache.reminderState?.byID?.[item.metricID];
      if (reminder && typeof reminder === "object" && !Array.isArray(reminder) &&
          typeof item.complete === "boolean" && reminder.complete !== item.complete) {
        reminder.complete = item.complete;
        changed = true;
      }
    }

    // The header and every overlapping group should reflect the same reply.
    const latest = Date.parse(cache.lastRecordingISO || cache.generatedAtISO);
    if (Number.isFinite(evaluated) && evaluated > (latest || 0)) {
      cache.lastRecordingISO = response.completionScope.evaluatedAtISO;
      changed = true;
    }
    if (cache.loggerMenu && Number.isFinite(response.todayPoints) && !(evaluated < latest)) {
      for (const reminder of Object.values(cache.reminderState?.byID || {})) {
        if (reminder && typeof reminder === "object" && reminder.todayPoints !== response.todayPoints) {
          reminder.todayPoints = response.todayPoints;
          changed = true;
        }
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

  // Never throttle a confirmed recording or a change of tracking day.
  if (currentDay && (!hasInput || input === "fetch_new_cache") && age >= 0 && age <= 15000) {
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

function checkSnapshotOrder(s, snapshot) {
  let prior;
  try { prior = s.read("lockoutCache.json"); }
  catch (error) { if (error.name !== "SyntaxError") throw error; return; }
  try { validateCache(prior); } catch (_) { return; }
  const stamp = Date.parse(snapshot.generatedAtISO || snapshot.lastUpdated);
  if (!Number.isFinite(stamp) || Date.parse(prior.generatedAtISO || prior.lastUpdated) > stamp ||
      Date.parse(prior.lastRecordingISO) > stamp)
    throw Error("A newer snapshot is already on this phone.");
}

function commitCache(s, response) {
  let cache;

  try {
    cache = validateCache(response);
    checkSnapshotOrder(s,cache);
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
        return evaluationPlan(s, now);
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

    case "unlock_menu":
      return unlockMenu(s, now);

    case "begin_unlock":
      return requestUnlock(s, now, list[1]);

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

function calendarAccessError() {
  return new Error("Scriptable could not read your calendars. Check calendar access for Scriptable in Settings, then sync OpenHabits.");
}

async function lockoutCalendar(name, writable = false) {
  let calendars;
  try {
    calendars = (await Calendar.forEvents()).filter(calendar => calendar.title === name);
  } catch (_) {
    throw calendarAccessError();
  }
  if (!calendars.length) {
    throw new Error(`Warning: No calendar named '${name}' was found. Create it in Calendar, then add your presets as all-day events, one per day. If it already exists, allow Scriptable access to it in Settings.`);
  }
  if (calendars.length > 1) {
    throw new Error(`Warning: More than one calendar is named '${name}'. Rename the extra calendars so only one uses this name.`);
  }
  const calendar = calendars[0];
  if (writable && calendar.allowsContentModifications !== true) {
    throw new Error(`Choose a writable calendar in Blocks → Advanced Block Settings. Check access to '${name}' and sync again.`);
  }
  return calendar;
}

async function readPresetEvents(name, start, end) {
  const calendar = await lockoutCalendar(name);
  try {
    return await CalendarEvent.between(start, end, [calendar]);
  } catch (_) {
    throw calendarAccessError();
  }
}

// Calendar access is optional for the logger. A setup warning must never turn
// a successful snapshot into a failure or interrupt a background task refresh.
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
async function checkLockoutCalendar(plan, s) {
  try {
    const cache = validateCache(s.read("lockoutCache.json"));
    if (cache.config.blocks.length) {
      const name = presetCalendarName(cache);
      await lockoutCalendar(name,true);
      checkExitCalendar(name);
    }
  } catch (error) {
    plan.notification = [plan.notification, "App protection: " + error.message].filter(Boolean).join("\n");
  }
  return plan;
}

// Locked already supplies the on-device list. Match whole names and use the
// existing receiver during a staged upgrade, including older Locked builds.
function calendarActionsReceiver(installed) {
  const names = Array.isArray(installed) ? installed : String(installed ?? "").split(/\r\n?|\n/);
  return names.some(x => String(x).trim() === "Calendar Alarms") ? "Calendar Alarms" : "Calendar Alarms Actions";
}
async function saveUnlockExpiry(s, now, deadline, installed) {
  const name = presetCalendarName(validateCache(s.read("lockoutCache.json")));
  checkExitCalendar(name);
  const calendar = await lockoutCalendar(name, true);
  const event = new CalendarEvent();
  event.calendar = calendar;
  event.title = "Apps Unlocked";
  event.isAllDay = false;
  event.startDate = now;
  event.endDate = new Date(deadline);
  event.notes = JSON.stringify([{
    alarmName: "Apps Unlocked Ends", status: "ON", reference: "end", offsetMin: 0,
    silenceAlarm: true, shortcutsOnTrigger: [{
      name: calendarActionsReceiver(installed),
      input: [JSON.stringify({action:"open", operation:"home_screen"})]
    }]
  }]);
  try {
    await event.save();
  } catch (_) {
    throw new Error(`Couldn't save the exit event in '${name}'. Check Scriptable calendar access.`);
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

// Only the portable Locked shortcut uses this operation. Keep the old
// app_open/evaluator_input contract free of event writes for installed copies.
async function portableAppOpen(request, s, now, readEvents) {
  const retry = request.input === "task_block";
  const result = dispatch(["app_open", retry ? "task_block" : ""], s, now);
  if (result.route === "evaluate") {
    const cache = validateCache(result.cacheJSON);
    if (!cache.config.blocks.length) {
      return {route:"evaluate", evaluatorInput:JSON.stringify({cache, presetOverride:null})};
    }
    if (!retry) await preparePresetRegistry(s, now, cache, readEvents);
    // Never trust the automation input as a preset or calendar identifier.
    return {route:"evaluate", evaluatorInput:await managedEvaluatorInput(result, "", s, now, readEvents)};
  }
  if (result.route === "allow") {
    result.runEngine = false;
    // Keep this decision in Scriptable. Shortcuts can coerce a false flag
    // or an empty value when reading a dictionary. Only a new grant with an
    // exact, nonempty installed name can request a Run Shortcut action.
    const name = result.calendarEnd ? result.unlockShortcut?.trim() : "";
    result.unlockAction = "none";
    if (name) {
      const installed = request.installedShortcutNames;
      // Old Locked builds check the name themselves. The new list is local
      // to this request and is never included in the cache or a server call.
      if (installed !== undefined && !String(installed).split(/\r\n?|\n/).includes(name)) {
        result.notification += "\nMissing unlock shortcut: " + name;
      } else {
        result.unlockShortcut = name;
        result.unlockAction = result.unlockInput ? "run_with_input" : "run";
      }
    }
    // Retain the previous fields for devices partway through iCloud sync.
    result.runUnlockShortcut = result.unlockAction !== "none";
    result.hasUnlockInput = result.unlockAction === "run_with_input";
  }
  if (result.route === "allow" && result.calendarEnd && String(request.expiry) === "1") {
    // appOpen has already committed the grant. An active session never gets
    // another calendarEnd, so reopening cannot duplicate the event or hooks.
    try {
      await saveUnlockExpiry(s, now, result.calendarEnd, request.installedShortcutNames);
      result.runEngine = true;
    } catch (error) {
      result.notification += "\nNo automatic exit. " + error.message;
    }
  }
  return result;
}

// Preserve the synchronous command helpers for existing consumers. The actual
// Scriptable entry point adds versioned calendar policy to evaluation results.
async function dispatchManaged(raw, s, now, readEvents = readPresetEvents) {
  if (typeof raw === "string" && raw.trim().startsWith("{")) raw = JSON.parse(raw);
  if (raw?.op === "app_open_v2") return portableAppOpen(raw, s, now, readEvents);
  if (raw?.op === "unlock_menu") {
    const menu = unlockMenu(s, now);
    // Only a chooser with a local exit branch may display Dismiss.
    // Keep it out of the grantable options checked by requestUnlock.
    if (String(raw.includeDismiss) === "1" && menu.choices.length) {
      menu.choices.unshift("Dismiss");
    }
    return menu;
  }
  if (raw?.op === "begin_unlock") return requestUnlock(s, now, raw.choice);
  if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.op) {
    const plan = openHabitsRequest(raw, s, now);
    if (plan.route === "sync" && !plan.needsSnapshot && plan.result.cacheOK === 1) {
      const manual = raw.op === "snapshot_response"
        ? !object(raw.context, "Sync context").background
        : raw.op === "begin" && String(raw.input).trim() !== "fetch_new_cache";
      if (manual) return checkLockoutCalendar(plan, s);
    }
    return plan;
  }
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

// The existing native template uses these two keys per metric. Both menu
// and background calls use them. Older menu-only entries are read until the
// first transition for that metric. Never merge two independently timed spans.
const TIMER_FILE = "timerStates.json";
const OLD_MENU_TIMERS = "loggerTimers.json";

function timerDuration(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

function timerRecord(s, id) {
  const file = object(s.read(TIMER_FILE) ?? {}, "Timer state");
  const startKey = id + "_startTime", pendingKey = id + "_pendingSeconds";
  const receiptKey = id + "_openHabitsReceipt";
  const legacy = !(startKey in file || pendingKey in file) ? s.read(OLD_MENU_TIMERS)?.[id] : null;
  const rawStart = file[startKey] ?? legacy?.started;
  const started = rawStart == null || rawStart === "" || rawStart === "null" ? null : date(rawStart);
  const rawPending = file[pendingKey] ?? legacy?.pendingSeconds ?? 0;
  const pending = Number(rawPending);
  if ((started !== null && !Number.isFinite(started)) ||
      !["string", "number"].includes(typeof rawPending) || String(rawPending).trim() === "" ||
      !Number.isFinite(pending) || pending < 0 || pending > Number.MAX_SAFE_INTEGER) {
    throw new Error("Invalid timer state");
  }
  // A native template can clear pending time independently of the menu.
  const receipt = file[receiptKey];
  const unconfirmed = Number(receipt?.seconds ?? legacy?.unconfirmed ?? 0);
  const current = unconfirmed > 0 && unconfirmed <= pending && Number.isSafeInteger(unconfirmed);
  return {
    started, pending, unconfirmed:current ? unconfirmed : 0, ticket:receipt?.ticket || "",
    save(start, remaining, uncertain, ticket) {
      file[startKey] = start == null ? "null" : new Date(start).toUTCString().replace("GMT", "+0000");
      file[pendingKey] = remaining;
      if (remaining >= 1) file[receiptKey] = {seconds:uncertain, ticket};
      else delete file[receiptKey];
      s.write(TIMER_FILE, file);
    }
  };
}

function timerItem(s, menuID) {
  const menu = s.read("lockoutCache.json")?.loggerMenu;
  if (menu?.version !== 1 || !Array.isArray(menu.items) || !Array.isArray(menu.metrics)) return null;
  const matches = menu.items.filter(i => i?.id === menuID);
  const item = matches[0];
  if (matches.length !== 1 || item.action !== "timer" || typeof item.metricID !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(item.metricID)) return null;
  const metrics = menu.metrics.filter(m => m?.metricID === item.metricID);
  if (metrics.length !== 1 || metrics[0].dataType !== "duration") return null;
  return {item, name:item.name?.trim() || metrics[0].displayName || item.metricID};
}

// A matching receipt prevents a late HTTP reply or stale review from
// consuming a different interval, even when the two durations are identical.
function timerTicket(now) {
  return now.getTime().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function timerSubmission(s, now, id, seconds, ticket, details) {
  const plan = beginRequest([[id, timerDuration(seconds)]], s, now);
  plan.context = JSON.stringify({...JSON.parse(plan.context), timer:{id,seconds,ticket,details}});
  return plan;
}

function beginTimer(cmd, s, now) {
  const target = timerItem(s, cmd.id);
  if (!target) return problem("Unknown timer. Check the menu item ID and sync OpenHabits.");
  const {item,name} = target;
  const id = item.metricID;
  let current;
  try { current = timerRecord(s, id); }
  catch (_) { return problem("Cannot read timer state. Check " + TIMER_FILE + " in Files."); }
  const running = current.started !== null;
  const pending = Math.floor(current.pending);
  if (cmd.action === "timer_review") {
    if (running || !pending || cmd.seconds !== pending || cmd.ticket !== current.ticket ||
        !["submit","confirmed"].includes(cmd.review)) {
      return problem("Timer changed. Reopen OpenHabits to review pending time.");
    }
    const ticket = timerTicket(now);
    if (cmd.review === "confirmed") {
      if (!current.unconfirmed) return problem("No submitted interval to confirm.");
      current.save(null, current.pending - current.unconfirmed, 0, ticket);
      return done({ok:true}, pending > current.unconfirmed ?
        "Time confirmed. Review the remaining interval in OpenHabits." : "Pending time confirmed.");
    }
    const plan = timerSubmission(s, now, id, pending, ticket, {metricID:id,displayName:name,action:"review"});
    current.save(null, current.pending, pending, ticket);
    return plan;
  }

  const command = cmd.command;
  if (!["start", "stop", "toggle", "start_overwrite"].includes(command)) {
    return problem("Choose a valid timer command.");
  }
  if ((running && command === "start") || (!running && command === "stop")) {
    return {...done({ok:true,timer:{metricID:id,action:"unchanged",running}}),vibrate:cmd.vibrate === true};
  }

  const starting = !running || command === "start_overwrite";
  const start = starting ? +now : current.started;
  const elapsedSeconds = starting ? 0 : Math.floor((+now - start) / 1000);
  if (elapsedSeconds < 0) return problem("Timer start is in the future. Check the device clock.");
  const details = {metricID:id, displayName:name, action:starting ? "start" : "stop",
    startTime:new Date(start).toISOString(), endTime:starting ? null : now.toISOString(), elapsedSeconds};
  const remaining = current.pending + elapsedSeconds;
  const submit = !starting && !pending && elapsedSeconds > 0;
  const ticket = submit || !current.ticket ? timerTicket(now) : current.ticket;
  // Save first, before native hooks, prompts or HTTP. Never retry an
  // uncertain additive write automatically, including on a later stop.
  current.save(starting ? start : null, remaining, submit ? elapsedSeconds : current.unconfirmed, ticket);
  let plan;
  if (submit) {
    try { plan = timerSubmission(s, now, id, elapsedSeconds, ticket, details); }
    catch (_) { plan = problem("Time retained. Check Settings and review pending time."); }
  } else {
    const notice = starting ? name + " started." : pending ?
      "Time retained. Review pending time in OpenHabits before submitting." : "No elapsed seconds.";
    plan = done({ok:true,timer:details,pendingSeconds:remaining}, notice);
  }

  // Only a synced menu item can supply a hook. Never execute a name from
  // Shortcut Input or a QR code.
  const hook = starting ? item.onStart : item.onStop;
  if (typeof hook === "string" && hook.trim() &&
      !["openhabits","openhabits test"].includes(hook.trim().toLowerCase())) {
    plan.timerHook = hook.trim();
    plan.timerInput = JSON.stringify(details);
  }
  plan.vibrate = cmd.vibrate === true;
  return plan;
}

function settleTimer(s, timer, reply, now) {
  const {id,seconds,ticket} = timer;
  const rows = reply.metricsByID.filter(row => row?.metricID === id);
  const row = rows[0];
  if (reply.ok !== true || rows.length !== 1 || row.found === false ||
      !["written", "late_overwritten"].includes(row.status) ||
      (row.errors != null && (!Array.isArray(row.errors) || row.errors.length))) return false;
  const current = timerRecord(s,id);
  if (!ticket || current.ticket !== ticket || current.unconfirmed !== seconds ||
      current.pending < seconds) return false;
  current.save(current.started, current.pending - seconds, 0, timerTicket(now));
  return true;
}

function done(result, notification = "") {
  return {route:"done", result, notification, needsSnapshot:false,
    runCalendarCleanup:false, updateNotion:false, vibrate:false, timerHook:""};
}

function problem(message) {
  return done({ok:false, cacheOK:0, updatedState:"", metricsByID:[], errors:[message]}, message);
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
    context:JSON.stringify({state, snapshotURL:prepared.url, ...extra})};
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

// Use the same effective-day rule as the Sheet. A correction can clear a
// task only after a fresh, successful snapshot confirms that specific metric.
function correctedCompletions(cache, correction, now) {
  const {timezone, extension} = cache.correctionClock || {};
  const generated = Date.parse(cache.generatedAtISO);
  if (!timezone || !Number.isFinite(extension) || !Number.isFinite(generated) ||
      generated > +now + 30000 || +now - generated > 90000) return;
  const format = new Intl.DateTimeFormat("en-US", {timeZone:timezone, year:"numeric", month:"2-digit", day:"2-digit"});
  const day = ms => {
    const p = Object.fromEntries(format.formatToParts(new Date(ms - extension * 3600000)).map(x => [x.type,x.value]));
    return [p.year,p.month,p.day].join("-");
  };
  if (day(generated) !== correction.day || day(+now) !== correction.day) return;
  const metricsByID = correction.ids.flatMap(metricID => {
    const r = cache.reminderState?.byID?.[metricID];
    return r?.found === true && r.complete === true ? [{metricID,found:true,complete:true}] : [];
  });
  if (!metricsByID.length) return;
  const vd = cache.virtualDay;
  const completionScope = {timezone, evaluatedAtISO:cache.generatedAtISO};
  if (vd.enabled) {
    if (vd.dayKey !== correction.day || !(Date.parse(vd.windowStartISO) <= generated &&
        Date.parse(vd.windowEndISO) > generated)) return;
    completionScope.windowStartISO = vd.windowStartISO;
    completionScope.windowEndISO = vd.windowEndISO;
  } else if (extension) {
    // Find the two boundaries by local date, including days with a DST change.
    const boundary = (lo, hi, target) => {
      while (hi - lo > 1) {
        const mid = Math.floor((hi + lo) / 2);
        if (day(mid) < target) lo = mid;
        else hi = mid;
      }
      return new Date(hi).toISOString();
    };
    const span = 36 * 3600000;
    completionScope.windowStartISO = boundary(generated - span, generated, correction.day);
    const next = new Date(Date.parse(correction.day) + 86400000).toISOString().slice(0,10);
    completionScope.windowEndISO = boundary(generated, generated + span, next);
  }
  return {ok:true, metricsByID, completionScope};
}

function finishSnapshot(s, req, now) {
  const {state, background, candidate, correction, snapshotURL} = object(req.context, "Sync context");
  const record = state.route !== "sync";
  let status;
  try {
    const snapshot = validateCache(req.response);
    if (!Number.isFinite(Date.parse(snapshot.generatedAtISO))) throw new Error("Missing snapshot date.");
    if (!candidate && snapshotURL && connection(s).url !== snapshotURL)
      throw Error("Connection changed.");
    const synced = snapshot;
    if (candidate) {
      // Verify the candidate before replacing either local file.
      const previous = s.read("settings.json");
      guardTimerSwitch(s,previous,candidate);
      if (previous?.webAppId === candidate.webAppId) checkSnapshotOrder(s,synced);
      s.write("settings.json", {...previous, ...candidate});
      try { s.write("lockoutCache.json", synced); }
      catch (error) { s.write("settings.json", previous || {}); throw error; }
    } else {
      checkSnapshotOrder(s,synced);
      s.write("lockoutCache.json", synced);
    }
    if (record && correction && state.result?.applied === true && state.result.day === correction.day) {
      try {
        const report = correctedCompletions(synced, correction, now);
        if (report) {
          state.recordResponse = report;
          state.runCalendarCleanup = true;
        }
      } catch (_) {
        // Optional alarm cleanup cannot invalidate a confirmed Sheet edit.
        state.notification += " Check task alarms in Calendar Alarms.";
      }
    }
    const count = synced.loggerMenu?.items?.length;
    status = {cacheOK:1, updatedState:"", refreshed:true};
    if (!record && !background) {
      state.notification = [state.notification, candidate ? "Settings updated." : "",
        count == null ? "Synced. Enable Logger Menu in the editor to add items." :
          "Synced " + count + " menu items."].filter(Boolean).join("\n");
    }
  } catch (error) {
    status = {cacheOK:0, updatedState:"", refreshed:false};
    const message = /^(Stop active timers|A newer snapshot)/.test(error.message) ? error.message :
      "Sync failed. Check your connection and settings.";
    state.notification = [state.notification, message].filter(Boolean).join("\n");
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
  if (cmd?.action === "settings" && Object.keys(cmd).length === 1) {
    return menuPlan(cmd);
  }
  if (cmd && !Array.isArray(cmd) && "vibrate" in cmd && typeof cmd.vibrate !== "boolean") {
    throw new Error("Vibrate must be a boolean.");
  }
  if (cmd?.action === "correction_preview" || cmd?.action === "correction_apply") {
    const {url,secret} = connection(s);
    const commit = cmd.action === "correction_apply";
    if (!cmd.request || (commit && !cmd.token)) return problem("Preview the correction first.");
    return {...done({}),route:"record",url,
      recordBody:JSON.stringify({key:cmd.action, secret, data:{request:cmd.request,token:cmd.token}}),
      context:JSON.stringify({correction:cmd.action,url, edit:commit &&
        ["log","correct"].includes(cmd.request.operation) && Array.isArray(cmd.request.entries)
          ? {day:cmd.request.day, ids:cmd.request.entries.map(e=>e[0])} : undefined})};
  }
  if (cmd?.action === "timer_review") {
    if (Object.keys(cmd).length !== 5 || typeof cmd.id !== "string" || typeof cmd.ticket !== "string") {
      throw new Error("Invalid review.");
    }
    return beginTimer(cmd, s, now);
  }
  if (Array.isArray(cmd) || cmd?.action === "submit") {
    if (!Array.isArray(cmd) && Object.keys(cmd).some(k => !["action","entries","vibrate"].includes(k))) {
      throw new Error("Unexpected submission option.");
    }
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
      !cmd.id.trim() || Object.keys(cmd).some(k => !["action","id","vibrate"].includes(k) &&
        !(cmd.action === "timer" && k === "command")))) throw new Error("Unknown menu command.");
  if (cmd?.action === "timer") return beginTimer(cmd, s, now);
  if (cmd?.action === "log") {
    // Resolve hidden and visible fixed items from the same synced menu.
    // A form, unknown item or unsynced preview still belongs to the logger.
    const menu = s.read("lockoutCache.json")?.loggerMenu;
    if (menu?.version === 1) {
      const items = menu.items.filter(x => x.id === cmd.id);
      const fields = items.length === 1 && items[0].action === "log" && items[0].fields;
      if (fields?.length) {
        const entries = fields.map(f => {
          const m = menu.metrics.find(x => x.metricID === f.metricID);
          if (!m) return null;
          if (m.dataType === "timestamp") return [m.metricID];
          if (m.inputMode === "completion") return [m.metricID,1];
          if (f.value === undefined) return null;
          if (m.dataType === "number" ? !Number.isFinite(f.value) :
              m.dataType === "duration" ? !/^-?\d{2,}:[0-5]\d:[0-5]\d$/.test(f.value) :
              m.dataType !== "text" || typeof f.value !== "string") throw new Error("Invalid preset.");
          return [m.metricID,f.value];
        });
        if (entries.every(Boolean)) return beginRequest({action:"submit",entries,vibrate:cmd.vibrate === true},s,now);
      }
    }
  }
  return menuPlan(cmd);
}

function menuPlan(cmd) {
  // Consume scan feedback once. The foreground form must never vibrate
  // again when it returns a completed batch.
  const target = cmd ? JSON.stringify({action:cmd.action,id:cmd.id}) : "";
  return {...done({}),route:"menu", vibrate:cmd?.vibrate === true,
    menuURL:"scriptable:///run/" + encodeURIComponent(LOGGER_SCRIPT) +
      "?request=" + encodeURIComponent("v1:" + target) + "&tap=1"};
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
    if ((delta > 0 || total > 0) && !/pts\s*=/.test(text)) text += " (" + (delta >= 0 ? "+" : "") + round(delta) + "pts = " + round(total) + ")";
    lines.push(text);
  }
  return [...new Set(lines)].join("\n");
}

function finishRecording(s, now, req) {
  const {entries, url, timer, correction, edit} = object(req.context, "Recording context");
  if (correction) {
    // Only the subsequent snapshot may authorize completion cleanup.
    const reply = object(req.response, "Correction response");
    if (reply.ok !== true || correction === "correction_preview") return done(reply);
    if (reply.applied !== true) return problem("Check the Sheet before retrying the correction.");
    const state = done(reply, "Saved correction for " + reply.day + ".");
    try {
      const active = connection(s);
      if (active.url !== url) throw new Error("Connection changed");
      return snapshotPlan(state, {...active, clientNow:new Date(+now + offsetMinutes(offset(now)) * 60000)
        .toUTCString().replace("GMT",offset(now))}, {correction:edit});
    } catch (_) {
      state.notification += " Sync OpenHabits to refresh your menu.";
      return state;
    }
  }
  let reply;
  try {
    reply = object(req.response, "Recording response");
    if (typeof reply.ok !== "boolean" || !Array.isArray(reply.metricsByID)) throw new Error();
  } catch (_) {
    return problem((timer ? "Time retained. " : "") + "Recording unconfirmed. Check the Sheet before retrying.");
  }
  const plan = done(reply, feedback(reply));
  if (timer) {
    let acknowledged = false;
    try { acknowledged = settleTimer(s, timer, reply, now); } catch (_) {}
    plan.result = {...reply, timer:{...timer.details, acknowledged}};
    if (!acknowledged) {
      plan.notification = [plan.notification, "Time unconfirmed. Check the Sheet and review pending time."]
        .filter(Boolean).join("\n");
    } else if (!/\d+\.\d+h\b/.test(plan.notification)) {
      const summary = timer.details.displayName + " · " + timerDuration(timer.seconds) +
        " recorded (" + (timer.seconds / 3600).toFixed(2) + "h).";
      plan.notification = [summary, plan.notification].filter(Boolean).join("\n");
    }
  }
  if (!reply.ok) {
    plan.notification ||= "Recording failed. Check the Sheet.";
    return plan;
  }
  // A confirmed deadline skip resolves this input without recording anything.
  const accepted = new Set();
  let skipped = 0;
  for (const [id] of entries) {
    const rows = reply.metricsByID.filter(m => m && m.metricID === id);
    const r = rows[0];
    if (rows.length !== 1 || r.found === false ||
        (r.errors != null && (!Array.isArray(r.errors) || r.errors.length))) continue;
    if (r.status === "late_no_write") skipped++;
    else if (["written","kept_first","late_overwritten"].includes(r.status)) accepted.add(id);
  }
  if (accepted.size + skipped !== entries.length) {
    plan.notification = [plan.notification, "Check the Sheet. Do not repeat confirmed entries."].filter(Boolean).join("\n");
  }
  if (!accepted.size) return plan;
  plan.runCalendarCleanup = true;
  plan.recordResponse = skipped ? {...reply,
    metricsByID:reply.metricsByID.filter(r => r?.status !== "late_no_write")} : reply;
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
        guardTimerSwitch(s,previous,candidate);
        connection(s, candidate);
        return requestSync(s, now, {candidate});
      }
      case "record_response": return finishRecording(s, now, request);
      case "snapshot_response": return finishSnapshot(s, request, now);
      default: return problem("Unknown OpenHabits operation.");
    }
  } catch (error) {
    return problem(/^Stop active timers/.test(error.message) ?
      error.message : "Check your OpenHabits input, settings and Shortcuts bookmark.");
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
