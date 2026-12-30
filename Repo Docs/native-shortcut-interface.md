# Native Shortcut interface

## OpenHabits 2.2.1

The [native action table](shortcut-actions/OpenHabits.md) and [Runtime reference](runtime.md) define the unified workflow. For callers, use the [shortcut input guide](guides/build-your-own-shortcuts.md). Empty input launches setup or the logger. Direct metric arrays return the original recording dictionary. `fetch_new_cache` returns a status dictionary with numeric `cacheOK`. Only the native flow supplies a Runtime operation. Input from a QR code or automation is data inside `begin`.

The [two-action Home Screen logger](shortcut-actions/Logger%20Template.md) forwards `{"action":"log","id":"water"}`. Fixed items use native recording and prompted items use the Scriptable form. For portable Locked, `app_open_v2` returns `unlockAction` as text on access grants. Only `run` and `run_with_input` request a shortcut. The old Boolean fields remain available during upgrades.

The [optional timer template](shortcut-actions/Toggle%20Timer%20Template.md) forwards `{"action":"timer","id":"work","command":"toggle"}`. Runtime handles this in the background. A recorded stop returns the recording fields plus `timer` metadata and its `acknowledged` flag. An idempotent start or stop returns `timer.action` equal to `unchanged`. The optional Boolean `vibrate` on item commands and direct `submit` batches requests one native vibration before dispatch.

## Existing Scriptable calls

Runtime 2.1 retains the following 1.2.2 calls for installed app protection and native timer shortcuts.

Keep command names, List positions, response keys, types, and meanings stable. New inputs are optional with compatible defaults; extra output keys are allowed. Preserve the existing adapter when adding an incompatible command. The script version can advance without requiring native edits. Retain the POST/shared-secret server contract. Shortcuts sends writes. The foreground logger can request a preview, dashboard or manual refresh directly.

| Native call | Stable return |
| --- | --- |
| `app_open` / `["app_open", Shortcut Input]` | Dictionary with `route` Text (`allow`, `block`, `evaluate`), notification Text when appropriate, and existing grant/evaluation fields |
| `{"op":"app_open_v2","input":"","expiry":"1"}` | Portable Locked. Runtime supplies `evaluatorInput` for evaluation and `runEngine` after a successful expiry write. Use `task_block` input on retry and expiry `0` without Calendar Alarm Engine. |
| `["evaluator_input", OpenResult, PresetTitle]` | JSON Text for lockouts.js, including `cache` and `presetOverride` |
| `begin_legitimate` / `begin_penalty` | Dictionary with notification Text. These original requests are unavailable with a custom menu. |
| `unlock_menu` or `{"op":"unlock_menu"}` | Dictionary with `choices` (list of Text), `prompt` (Text) and `notification` (Text, empty when choices are available) |
| `["begin_unlock", Choice]` or `{"op":"begin_unlock","choice":"…"}` | Dictionary with notification Text. Supply a complete choice from the current list. |
| `["cache_prepare", original input]` | Dictionary retaining legacy `updatedState` (Number 1 or empty Text), plus numeric `cacheOK` 0/1; `url`, `secret`, and `clientNow` Text when native HTTP is required |
| `["cache_commit", native HTTP response]` | Dictionary with numeric `cacheOK` 0/1 and notification Text on rejection |
| `["timer_ack", metric ID, submitted seconds, recording response]` | Dictionary with numeric `acknowledged` 0/1, `remainingPending` Number on acknowledgement, and notification Text |

[Allowed](shortcut-actions/Allowed.md) sends both menu operations directly to Runtime. [Locked](shortcut-actions/Locked.md) checks `calendarEnd` for a new grant. Pass the installed names to Runtime as newline-separated text. Runtime checks the exact name locally and warns only for a configured shortcut that is missing. For `run`, pass the preceding Nothing action to `unlockShortcut`. For `run_with_input`, pass `unlockInput`. Skip other instructions. Existing active sessions have no new grant. See [temporary unlocks](runtime.md#configurable-temporary-unlocks).

Cache and recording responses accept Dictionary or JSON Text. Update Lockout Cache returns its entire selected status Dictionary; Calendar Alarms Actions reads numeric `cacheOK`. The old `updatedState` field remains supported inside Runtime results. `ok` and recording `writeToNotion` are Booleans, not numeric status fields. Preserve `metricsByID` capitalization and the first recording response as the final result.

Tests use saved examples from `tests/fixtures/native-shortcut-v1.json` to exercise existing List calls, legacy outputs, and response types. They complement behavioral tests for cache freshness, task completion, and timer state. Keep these fixtures as compatibility checks when editing code; change them only for an intentional, documented native migration. Calendar Alarms' matching baseline is documented in its companion PR. Native type conversion, device actions, and iOS scheduling still need phone verification.
