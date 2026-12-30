# OpenHabits API reference

For custom clients. Users of the provided shortcuts can start with [Setup](setup.md) and [Feature guides](features.md).

## Request shape

Send a JSON **POST** to your deployed `/exec` web app:

```json
{"key":"record_metric_iOS","secret":"YOUR_SECRET","data":[["glass_of_water",1]]}
```

`secret` (or `openHabitsSecret`) must match the required Apps Script property `OPENHABITS_SECRET` (legacy property name `openHabitsSecret` is also accepted). `key` and the secret can instead be supplied as URL query parameters. Apps Script does not expose custom request headers to `doPost(e)`; an `OpenHabits-Secret` header alone cannot authenticate a call. GET calls are intentionally unsupported.

Optional `timezone` takes an IANA timezone name. Optional `clientNow` takes an offset-bearing RFC 2822 timestamp, such as `Mon, 05 Oct 2026 14:30:00 +0530`; it supplies the client offset when no valid named timezone is supplied. Clients should send their actual current value. These support floating metric/block evaluation; they do not backdate an arbitrary recording.

## Historical recordings

POST `correction_preview` with `data` containing a `request` object. Send `correction_apply` only after reviewing the returned `preview`. Include the same request and the returned `token` side by side under `data`. Both calls require the ordinary secret. Tokens expire after five minutes or first use. If a response is lost, check the Sheet before trying again.

```json
{"key":"correction_preview","secret":"YOUR_SECRET","data":{"request":{"operation":"log","day":"2026-10-05","time":"19:20","entries":[["glass_of_water",1],["last_drank"]]}}}
```

Use `log`, `correct` or `remove`. For removal, supply ID-only tuples. The date is the tracking day. Supply `time` in 24-hour HH:MM for timestamps. See [correction semantics](guides/corrections.md). A successful apply returns `applied: true`, `day` and `pointsDelta`.

## Supported keys

| Key | Purpose | `data` |
| --- | --- | --- |
| `record_metric_iOS` | Write values and calculate points/streaks; no automatic Notion push | `[["metricID", value]]` or `[["metricID"]]` |
| `update_metric_notion` | Push completion/derived values to Notion without writing the metric again | Same metric-entry array as recording |
| `record_metric_notion` | Record a Notion-originated value and sync derived fields without echoing completion status | Same metric-entry array as recording |
| `positive_push_notification` | Return the first currently eligible what-next prompt | `null` |
| `current_metric_status` | Return an ordered array of completion booleans | `["metricA","metricB"]` |
| `app_closer` | Evaluate blocking rules; read-only on Sheets | `null`, or preset string such as `"workday"` |
| `app_closer_v2` | Alias of `app_closer` | Same as above |
| `progress_snapshot` | Read up to 60 completed tracking days for the [Progress dashboard](guides/progress.md) | `null` |
| `config_snapshot` | Return local lockout config, metric/cache state, and reminder records | `null` |
| `metric_state` | Return completion, value, schedule, points, and streak state for selected metrics | `"metricID"`, `["metricA","metricB"]`, or `{"metricIDs":["metricA"]}` |

Old personal helper keys and server `start_timer`/`stop_timer` metric types are not supported by the current dispatcher. Timer clients submit elapsed values to a duration metric; see [schema migration](metric-schema-migration.md).

A successful `progress_snapshot` returns version 1, `generatedAtISO`, `timezone`, 60 chronological `days`, daily `totals`, `metrics` and optional dashboard `pins`. Each metric has `id`, `name`, `kind`, daily `values` and optional `points`. Arrays align with `days`. Values are duration seconds, numbers or presence flags (1 for logged). Missing cells use JSON null. A null pins list enables automatic suggestions. To customize, set `loggerMenu.progress.pins` to an ordered list of objects with a configured `metricID` and optional Boolean `lowerBetter`.

Timestamp corrections can send `calendarDate` and `time` (HH:MM) in the tracking timezone. Preview returns `actual` and the resolved tracking `day`. Existing clients sending `day` retain tracking-day semantics. Use `day` for erasure and for groups without timestamps.

The optional [Logger Menu](guides/logger.md) adds `loggerMenu` to a successful `config_snapshot` when enabled. This versioned field includes ordered items, metric input metadata and the completion-order setting. The optional Boolean `loggerMenu.showPoints` defaults to true. When enabled, `loggerMenu.scores` maps scored metric IDs to their current rate including the multiplier (`rate`), today's points row (`earned`) and a Boolean deadline gate (`dueBy`). Duration rates are per rounded minute. The phone updates `earned` from confirmed `metricPointsToday` values. Without the menu the response is unchanged. [Shortcut inputs](guides/build-your-own-shortcuts.md) are handled on the phone and do not add API keys.

## Recording values and responses

Use JSON numbers for number metrics and strings for text/duration values. Number metrics require an explicit value, including `1` for completion recipes; omitted/null numbers are rejected. Timestamps record the current time without needing a value. Text and duration metrics require a value. Durations use `HH:MM:SS`. IDs must exist in the applied configuration and Sheet rows; public logging does not create missing rows.

```bash
curl -L "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec" \
  -H "Content-Type: application/json" \
  -d '{"key":"record_metric_iOS","secret":"YOUR_SECRET","data":[["time_working","00:10:00"]]}'
```

Recording responses contain `ok`, `messages`, an **array** named `metricsByID`, `errors`, `warnings`, and point totals (`pointsDelta`, `todayPoints`, `cumulativePoints`). Match each entry by its `metricID` and inspect its `status`/errors. Top-level `ok: true` can include failures for individual metrics. Successful statuses include `written` and `kept_first`; due-by and skipped conditions have their own statuses. Do not treat the presence of `metricsByID` as acknowledgement.

Successful recording batches also include optional `completionScope` metadata for Calendar Alarms consumers. `evaluatedAtISO` is the server evaluation time and `timezone` is the Apps Script timezone. When the normal `Lockouts.gs` day-boundary helpers are available, `windowStartISO` and `windowEndISO` identify the effective tracking day, including `lateExtensionHours`; the start is inclusive and the end is exclusive. These bounds follow the actual Sheet column used for recording, even when a floating metric uses a different client timezone for due-by checks. This permits early completion of an alarm later in that same effective day and completion after midnight before the late-extension boundary, without applying the result to a future day's occurrence.

Consumers must still check each metric's completion, status, and errors, and reject stale evaluation timestamps. Scope is omitted for failed batches and Notion-only updates. Main-only integrations may receive `{evaluatedAtISO, timezone}` without explicit bounds and should use it conservatively. Existing clients may ignore this additional response field; no new request fields or credentials are required.

A request can partially succeed. There is no recording idempotency key: retrying an additive entry after an ambiguous timeout may count it twice. Verify state before retrying.

`current_metric_status` returns `[true,false,...]` on success rather than a recording response object. Numeric zero is complete; numeric targets are not evaluated by this endpoint.

## Integration references

- [Lockouts server contract](lockouts-server.md): presets, rule ordering, tokens, and block responses.
- [Runtime contract](runtime.md): local caching, offsets, unlock state, and Scriptable commands.
- [Notion guide](guides/notion.md): connection properties and the separate native property-webhook format. A recognized Notion payload without an explicit key maps to `record_metric_notion`.
- [Insights](guides/insights.md): performance feedback when logging.
