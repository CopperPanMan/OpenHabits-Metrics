# OpenHabits Runtime 2.1.2

## Responsibility boundary

[OpenHabits](shortcut-actions/OpenHabits.md) provides the embedded installer, vibration, native writes, notifications, optional Calendar Alarm Engine call and final output. The build embeds the managed Scriptable files so setup needs no repository download. **OpenHabits Logger** owns the foreground menu, connection form, timer display and callbacks. Foreground Settings and menu Sync read a snapshot directly. Preview and Progress are also foreground reads. Confirmed changes still use Shortcuts. **OpenHabits Runtime** handles request parsing, local files, timer changes, recording acknowledgments, cache policy and feedback. **lockouts** evaluates rules without file, network or calendar access.

### Unified shortcut requests

The shortcut wraps input as `{op:"begin",input:...}`. Native actions construct the internal `record_response` and `snapshot_response` dictionaries. The previous `configure` operation remains available to installed builds. Shortcuts receives a dictionary describing the next step and passes the opaque `context` string back unchanged with each reply. Use the URL and JSON body from the current step. Keep request bodies and internal state private.

- `menu` opens a Scriptable URL and ends the native run. A menu log starts a separate call with the complete batch and a vibration flag. A QR command can request one vibration before opening the logger. Its form submission then skips vibration. A plain direct array and ordinary external commands are silent.
- `timer` input resolves a synced timer item and uses the normal `record` or completion path. It never opens the logger. Native Shortcuts runs optional hooks from the configured item before sending a recording.
- `record` sends `record_metric_iOS`. Runtime validates each ID, patches confirmed values or requests a full snapshot, and prepares notifications and optional Notion work. It retains the original result including `completionScope` for Calendar Alarms.
- `sync` requests `config_snapshot` when permitted by the refresh throttle. A settings change verifies the candidate connection before changing the stored settings.
- Return only `result`. A background refresh returns numeric `cacheOK`. A recording returns the first server response. A network failure can stop Shortcuts before any callback, so never repeat an additive write automatically.

Create a Scriptable bookmark named `Shortcuts` pointing to `iCloud Drive/Shortcuts`.
State paths are under `OpenHabits/OpenHabits Metrics`: `settings.json`,
`lockouts.json`, `lockoutCache.json`, `timerStates.json`, `loggerTimers.json`, and the runtime-owned `presetRegistry.json`. The installer writes scripts into
Scriptable Documents, never into that state folder. Runtime calls never wait
for an iCloud download; unavailable files return a block/error notification.

## Commands

Use a Text action for a command. When an operation needs additional input, use
a native List with the command as item 1 and the original value as later items.
No JSON envelope, Base64, or `ok` flag is required. Run in App is Off.

| Parameter | Output |
| --- | --- |
| `app_open` or `["app_open", Shortcut Input]` | `route`: allow, block, or evaluate; notification when appropriate; a new grant also returns calendarEnd/calendarMinutes/penalty; evaluation returns cacheJSON and a versioned presetPolicy marker |
| `["app_open", "task_block"]` | Read/validate cache and carry managed preset policy; skip unlock-state processing and forecast refresh |
| `["evaluator_input", OpenResult, PresetTitle]` | Serialized JSON `{cache, presetOverride}` for the separate lockouts script; the effective preset includes the persistent deletion hold; titles are escaped safely |
| `begin_legitimate` | Persist the unlock request; return complete notification text |
| `begin_penalty` | Persist the unlock request; return complete notification text |
| `["cache_prepare", Shortcut Input]` | Numeric cacheOK plus URL/secret/clientNow for native POST when fetching; otherwise updatedState is 1 for a changed patch or empty text |
| `["cache_commit", ServerResponse]` | Validate and save a snapshot; cacheOK: 1 on success or cacheOK: 0 plus notification on rejection |
| `["timer_ack", MetricID, SubmittedSeconds, RecordResponse]` | Validate this metric's write acknowledgement, re-read timerStates.json, and subtract only submitted seconds; acknowledged: 1/0 plus notification when unconfirmed |

The main entry point catches local errors and returns `route: block` plus a
notification. Native action errors/timeouts can terminate before any result;
there is no additional native error-handling ladder. The snapshot's `ok` field
is an existing server contract, not a runtime success flag.

## Lockout calendar and optional blocker

Use `{"op":"app_open_v2","input":"","expiry":"1"}` from [Locked](shortcut-actions/Locked.md). Only the internal retry uses input `task_block`. For an evaluation, pass the returned `evaluatorInput` JSON directly to **lockouts**. Runtime reads the current preset from the configured calendar itself. Setup and manual sync check for one writable calendar when block rules exist. Background refresh and ordinary logging skip the check.

The current build also sends `installedShortcutNames` as one name per line from Get My Shortcuts. Runtime uses the list locally for exact matching on the first grant. The list is never saved or posted. `unlockAction` is `none`, `run` or `run_with_input`. An absent optional action is silent. Only a configured name missing from the list adds a warning.

Use expiry `1` when Calendar Alarm Engine is installed, otherwise `0`. On the first grant only, Runtime saves the timed event in the same calendar and returns `runEngine: true` after success. A failed write preserves local expiry and warns the user. Older `app_open` clients keep their existing event handling. [OpenHabits Blocker](shortcut-actions/OpenHabits%20Blocker.md) is an optional local shortcut with two Text commands, `block` and `allow`.

## Expected-preset registry

The managed entry point (`dispatchManaged`) reads the configured Apple Calendar
(default **App Lockout Settings**) and stores `openhabits_preset_registry_v1` in
`presetRegistry.json`. It leaves setup settings and the downloaded cache intact.
No native Shortcut actions or links change. The underlying synchronous command
helpers retain their legacy contract; the phone entry point marks its evaluation
results with `presetPolicy: openhabits_preset_registry_v1`.

On ordinary `app_open` evaluations, the forecast covers local today plus seven
future days. It refreshes once per local date/calendar/offset combination, using
all-day event occurrences (including recurring and multi-day events). Missing
forecast events do not erase known expectations. Use one all-day preset per day;
conflicting titles or an unreadable/ambiguous calendar produce a failure. Runtime
1.2.1 distinguishes a missing calendar (create it and add all-day preset events),
duplicate calendar names (rename the extras), and calendar-access errors (check
Scriptable permissions in Settings). A calendar hidden by permissions can also
appear missing; the missing-calendar message includes that check.

`evaluator_input` uses Locked’s existing current-day title for the default
calendar. An empty title is verified through Scriptable; a custom configured
calendar is always queried directly. Today's missing expected preset starts a
persistent two-minute hold. Repeated openings and forecast refreshes do not reset
it. A successful calendar read after the wait clears only today's expectation;
a tombstone prevents forecast refresh from restoring it. A present event takes
effect immediately and cancels any hold. Block messages show the remaining wait.
With no expectation, evaluation uses an in-memory copy with no blocks, following
the ordinary Allowed flow. Chrome and the server keep their existing semantics.

Temporary sessions and pending unlock requests are processed before any calendar
or registry I/O. Recursive task-block passes retain managed policy and can confirm
today's state without another weekly scan. Errors never clear an expectation;
unavailable iCloud state follows the existing block/error path. Approve calendar
permissions once with the phone unlocked. Expectations begin with the first
successful observation; the runtime cannot detect events deleted before then.

Penalty notifications omit the numeric cost. The optional **Log Screen Time Lock
Off** logger determines the actual deduction; the recommended configurable value
is `-2` points per grant.

## Configurable temporary unlocks

The [editor](guides/ios-lockouts.md#temporary-unlocks) stores an optional `lockouts.temporaryUnlocks` object. The existing snapshot carries it in `cache.config.temporaryUnlocks`. No extra server requests are needed to decide access. [Allowed](shortcut-actions/Allowed.md) sends `{"op":"unlock_menu","includeDismiss":"1"}`, presents `choices` with `prompt` and exits silently on **Dismiss**. Only an unlock selection sends `{"op":"begin_unlock","choice":"…"}` using the exact chosen text. These are direct Runtime calls. They are never interpreted as commands from a public OpenHabits input.

```json
{
  "version": 1,
  "items": [
    {"id":"quick","enabled":true,"name":"Quick Unlock","waitSeconds":0,"accessMinutes":2,"cooldownMinutes":10,"onUnlock":{"action":"log","metricID":"unlock_count","value":1}},
    {"id":"standard","enabled":true,"name":"Standard Unlock","waitSeconds":120,"accessMinutes":10,"cooldownMinutes":30,"onUnlock":{"action":"shortcut","shortcut":"Write a reason"}}
  ]
}
```

Omit `onUnlock` for no action. A metric must exist. Supply a fixed number, text or `HH:MM:SS` duration, and omit `value` for a timestamp. Both the Config Editor and Sheet validate the policy. The editor supplies Quick Unlock and Standard Unlock on creation or import when this section is missing. It preserves an explicit empty list, which disables new grants. Existing snapshots without the section retain their previous behavior until the next configuration update. Older Allowed builds omit `includeDismiss` and continue receiving only grantable choices.

- Recheck availability on selection, store the rule in `lockouts.json`, then recheck the same rule against the snapshot on app opening. An early attempt resets the wait. A changed rule, disabled option or unclaimed request more than five minutes past the wait falls through to normal evaluation. A recursive `task_block` check never consumes a request.
- On a grant, persist `unlockedUntil = floor_to_minute(now) + accessMinutes`. The two-minute minimum avoids a very short session. Cooldowns are keyed by option ID across protected apps. They run from the shared `calendarEnd` boundary. No option extends an active session.
- On this first grant only, [Locked](shortcut-actions/Locked.md) gets `penalty: false`, `unlockShortcut` and `unlockInput`. These are empty strings for no action, a shortcut name and empty input for a custom shortcut, or `OpenHabits` and a direct JSON batch for a metric. Save the expiry event before the optional action. A failed downstream step leaves the local deadline in place. Active reentry omits `calendarEnd` and never retries that action.

## Earlier session end and immediate reentry

For the original menu only, waits remain 30 seconds for penalty and 60 seconds for legitimate unlocks. An
attempt is valid through exactly five minutes; later attempts fall through
without clearing fields. Early entry restarts the complete wait. Granting clears
unlockType. Only penalty grants request the optional penalty logger.

New grants now use the same earlier, whole-minute timestamp for both persisted
`unlockedUntil` and returned `calendarEnd`:

```text
deadline = floor_to_minute(now + nominal_duration - 1 minute)
```

Penalty is nominally 9 minutes instead of 10, legitimate 19 instead of 20. Since
the Clock alarm is minute-based, actual access may be up to 59.999 seconds less
than 9/19 minutes. `calendarMinutes` describes that nominal duration; use
`calendarEnd` for the actual event end. The notification formats the actual
deadline. No extra -1-minute offset belongs in the alarm notes.

Reentry returns `route: "allow"` without a new `calendarEnd`. It reuses the existing deadline and skips both the expiry event and any one-time grant action.

Example: a legitimate grant at 12:00:37 previously expired locally at 12:20:37,
while the corresponding Clock time was 12:20. The new shared deadline is 12:19:00.
At or after that time the temporary unlock no longer grants entry. Normal rules
are reevaluated, so an app may still be allowed if its configured rules permit it.
Existing sessions already stored in lockouts.json keep their existing deadline;
the change applies to new grants. Installed Clock alarms must be created/synced
by the native Shortcut, and previously created events are not rewritten.

## Cache behavior retained

- No input requests a full refresh, even with a fresh cache.
- Metric patches require a snapshot from today, at most five hours old, not
  future-dated, with the device's current RFC 2822 offset.
- `fetch_new_cache` bypasses patching but retains the 15-second refresh throttle,
  including on timezone changes. A throttled change emits no notification yet.
- Offsets use signed minutes, supporting half-hour and quarter-hour timezones.
- Patches affect known metric entries, preserve lastUpdated, accept zero/false,
  skip missing/null/empty values, and write once after all changes. Explicit Boolean
  completion also patches the matching reminder entry, even if the value is unchanged.
  Failed entries cannot patch either value or completion.
- Native POST sends JSON `key: config_snapshot`, `secret`, and RFC 2822 clientNow.
- Rejected HTML, malformed JSON, incorrect schemas, or incomplete snapshots do
  not replace the last known cache. Snapshot validation includes config.blocks.
- Task blocks act before fetching. Recursive task_block evaluation neither
  fetches again nor processes an unlock attempt.

OpenHabits returns a refresh status dictionary for `fetch_new_cache`. Calendar
Alarms Actions uses numeric `cacheOK` to reject failed refreshes rather than trust
stale completion. A standalone sync skips Calendar Alarm Engine. After a confirmed log
or correction for the current tracking day, a snapshot generated within 90
seconds can authorize task cleanup. The runtime filters to the edited IDs
with confirmed completion and supplies the effective tracking window.
A missing clock, stale snapshot or failed refresh leaves the saved edit intact
and skips cleanup.

## Missed deadlines

A successful response can contain `late_no_write` for a due-by metric. This is a confirmed skip. It leaves the stored value, points, cache and alarms alone. The logger and runtime continue processing other entries in the batch. Missing, duplicate or errored rows still require review. A skipped entry never acknowledges a timer.

## Timer acknowledgement

The [timer template](shortcut-actions/Toggle%20Timer%20Template.md), direct commands and the logger send the same timer requests. Runtime resolves each Menu Item ID to a configured duration metric. Caller input cannot supply a hook or override the target metric.

- `timerStates.json` uses metric-prefixed `_startTime` (RFC 2822 or the text `null`) and `_pendingSeconds` keys. When neither key exists, Runtime can read an earlier menu interval from `loggerTimers.json`. New writes go to the shared file. Test builds use `timerStatesTest.json` and `loggerTimersTest.json`.
- Starting stores the start time. Stopping saves elapsed seconds before any hook or request. A new submission also saves its amount and a ticket under `_openHabitsReceipt`. Runtime passes those values through the recording context. It requires a matching ticket and amount, `ok: true` and exactly one matching, error-free `written` or `late_overwritten` result. It subtracts only the confirmed amount and preserves the current start time, other timers and any remaining seconds.
- A timeout, malformed reply, `kept_first` or stale acknowledgement cannot clear the stopped interval. Further stops accumulate locally until the user reviews the Sheet. Review can confirm the previously submitted amount or send missing time. A stale review or a review while running is rejected. There is no automatic retry.
- Installed older native timers may still send `timer_ack` with the original List contract. The new template delegates storage and recording to OpenHabits. Concurrent iCloud file writes are not transactional.

## Installation and verification

Use the [build instructions](shortcut-actions/OpenHabits.md). A manual run checks the embedded scripts and backs up changed files. Later direct calls skip installation. For the test build, names and timer state are isolated but connection settings and the snapshot are shared.

Verify both unlock types on the phone, including an attempt just after expiry. Exercise a timer stop, a grouped log, a refused write, sync and Calendar cleanup. Check Shortcuts permissions, Scriptable extension lifetime and iCloud availability on real devices.
