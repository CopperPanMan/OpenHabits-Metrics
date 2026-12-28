# OpenHabits

One shortcut provides connection settings, sync, the Scriptable menu, direct metric logging, feedback and optional integrations. The [builder](../../tools/build_shortcut.py) creates the workflow from this checkout. The [input guide](../guides/build-your-own-shortcuts.md) describes what to pass from other shortcuts.

## Build and import on a Mac

Use a Mac with Shortcuts, Python 3 and iCloud sync enabled. The workflow uses Scriptable's iOS 27 **Run Script** action. Install Scriptable and [create its Shortcuts bookmark](../setup.md#prepare-scriptable) on the iPhone. The menu and vibration need phone testing.

**Side-by-side test**. Double-click [Install-OpenHabits-Test.command](../../tools/Install-OpenHabits-Test.command) in Finder. It builds **OpenHabits Test**, checks the property list, signs it with Apple's private sharing mode and opens the signed file in Shortcuts. Review and add it. Keep signed files private because they can include contact information. No credentials are embedded in the source.

Run **OpenHabits Test** with no input on the phone first. Keep that exact name. It installs **OpenHabits Test Runtime** and **OpenHabits Test Logger**, uses `loggerTimersTest.json`, and leaves the installed production scripts alone. It shares `settings.json`, `lockoutCache.json` and the live Sheet. Changing Settings changes the shared connection. A successful recording is real. Avoid overlapping production and test timers. To undo the test, remove only the test shortcut, test scripts and test timer file after resolving any pending time.

**Standard build**. From the repository root, use a new directory for each build. The private copy is for personal installation. Review the shortcut before sharing a separate release through iCloud.

```sh
build="$(mktemp -d)"
mkdir "$build/source"
python3 -B tools/build_shortcut.py "$build/source/OpenHabits.shortcut"
plutil -lint "$build/source/OpenHabits.shortcut"
shortcuts sign --mode people-who-know-me --input "$build/source/OpenHabits.shortcut" --output "$build/OpenHabits.shortcut"
open "$build/OpenHabits.shortcut"
```

A normal first launch installs **OpenHabits Runtime**, **OpenHabits Logger** and **lockouts**. The [bootstrap](../../Inline%20Scriptable/OpenHabits%20Bootstrap.js) is a build template. Use the generated workflow so the source bundle is present. On later manual launches it validates embedded scripts and backs up changed copies before replacing them. Rebuild after editing managed source.

## Native actions in order

Each row corresponds to one serialized action including **End If**. Names in backticks are variables or dictionary keys. Set **If there’s no input** to **Continue**. All saved-script calls use **OpenHabits Runtime** with JSON input and **Open when run** and **Show when run** off. For each HTTP call, select **POST**, set `Content-Type` to `application/json` and set **Request Body → File** to the specified body output. The Runtime serializes JSON and handles escaping.

| # | Action | Input or setting | Output |
| --- | --- | --- | --- |
| 1 | Text | Shortcut Input as text | `InputText` |
| 2 | Dictionary | `op` = `begin`, `input` = `InputText` | `InitialRequest` |
| 3 | Set Variable | `InitialRequest` | `Request` |
| 4 | Text | Literal `v1:` followed by `InputText` | `SetupCheck` |
| 5 | Match Text | `^v1:\s*(?:\{\s*"action"\s*:\s*"settings"\s*\})?\s*$` in `SetupCheck` | `ManualOrSettings` |
| 6 | If | `ManualOrSettings` has any value | |
| 7 | Run Script | Inline JavaScript with embedded bundle | `BootstrapRaw` |
| 8 | Get Dictionary from Input | `BootstrapRaw` | `Bootstrap` |
| 9 | Get Dictionary Value | `needsSetup` from `Bootstrap` | `needsSetup` |
| 10 | Text | Literal `skip` | `SetupFlag` |
| 11 | Set Variable | `SetupFlag` | `Setup` |
| 12 | If | `needsSetup` is true | |
| 13 | Set Variable | `SetupCheck` | `Setup` |
| 14 | End If | | |
| 15 | If | `SetupCheck` is not `v1:` | |
| 16 | Set Variable | `SetupCheck` | `Setup` |
| 17 | End If | | |
| 18 | If | `Setup` is not `skip` | |
| 19 | Get Dictionary Value | `webAppId` from `Bootstrap` | `CurrentID` |
| 20 | Ask for Input | Web App ID as text, default `CurrentID` | `WebAppID` |
| 21 | Ask for Input | Secret as text. Blank reuses only the same deployment's secret | `Secret` |
| 22 | Dictionary | `op` = `configure`, `webAppId` = `WebAppID`, `secret` = `Secret` | `SetupRequest` |
| 23 | Set Variable | `SetupRequest` | `Request` |
| 24 | End If | | |
| 25 | End If | | |
| 26 | Run Script | `Request` | `PreparedRaw` |
| 27 | Get Dictionary from Input | `PreparedRaw` | `Prepared` |
| 28 | Set Variable | `Prepared` | `State` |
| 29 | Get Dictionary Value | `route` from `State` | `route` |
| 30 | If | `route` is `menu` | |
| 31 | Get Dictionary Value | `menuURL` from `State` | `menuURL` |
| 32 | Open URLs | `menuURL` | |
| 33 | Stop This Shortcut | Foreground logger takes over | |
| 34 | End If | | |
| 35 | If | `route` is `record` | |
| 36 | Get Dictionary Value | `vibrate` from `State` | `vibrate` |
| 37 | If | `vibrate` is true | |
| 38 | Vibrate Device | Once on a menu log or Save | |
| 39 | End If | | |
| 40 | Get Dictionary Value | `url` from `State` | `recordURL` |
| 41 | Get Dictionary Value | `recordBody` from `State` | `recordBody` |
| 42 | Get Contents of URL | `recordURL` with `recordBody` | `recordReply` |
| 43 | Text | `recordReply` | `recordText` |
| 44 | Get Dictionary Value | `context` from `State` | `recordContext` |
| 45 | Dictionary | `op` = `record_response`, `context` = `recordContext`, `response` = `recordText` | `recordRequest` |
| 46 | Run Script | `recordRequest` | `recordResultRaw` |
| 47 | Get Dictionary from Input | `recordResultRaw` | `recordResult` |
| 48 | Set Variable | `recordResult` | `State` |
| 49 | End If | | |
| 50 | Get Dictionary Value | `needsSnapshot` from `State` | `needsSnapshot` |
| 51 | If | `needsSnapshot` is true | |
| 52 | Get Dictionary Value | `url` from `State` | `snapshotURL` |
| 53 | Get Dictionary Value | `snapshotBody` from `State` | `snapshotBody` |
| 54 | Get Contents of URL | `snapshotURL` with `snapshotBody` | `snapshotReply` |
| 55 | Text | `snapshotReply` | `snapshotText` |
| 56 | Get Dictionary Value | `context` from `State` | `snapshotContext` |
| 57 | Dictionary | `op` = `snapshot_response`, `context` = `snapshotContext`, `response` = `snapshotText` | `snapshotRequest` |
| 58 | Run Script | `snapshotRequest` | `snapshotResultRaw` |
| 59 | Get Dictionary from Input | `snapshotResultRaw` | `snapshotResult` |
| 60 | Set Variable | `snapshotResult` | `State` |
| 61 | End If | | |
| 62 | Get Dictionary Value | `runCalendarCleanup` from `State` | `runCalendarCleanup` |
| 63 | If | `runCalendarCleanup` is true | |
| 64 | Get My Shortcuts | Use their names for the check below | `Installed` |
| 65 | Text | `Calendar Alarm Engine` | `EngineName` |
| 66 | If | `Installed` names contain `EngineName` | |
| 67 | Get Dictionary Value | `recordResponse` from `State` | `recordResponse` |
| 68 | Run Shortcut | `EngineName` with `recordResponse` as a dictionary | |
| 69 | End If | | |
| 70 | End If | | |
| 71 | Get Dictionary Value | `notification` from `State` | `notification` |
| 72 | Text | `notification` | `Notice` |
| 73 | If | `Notice` is not an empty text value | |
| 74 | Show Notification | `Notice` with sound off | |
| 75 | End If | | |
| 76 | Get Dictionary Value | `updateNotion` from `State` | `updateNotion` |
| 77 | If | `updateNotion` is true | |
| 78 | Get Dictionary Value | `url` from `State` | `notionURL` |
| 79 | Get Dictionary Value | `notionBody` from `State` | `notionBody` |
| 80 | Get Contents of URL | `notionURL` with `notionBody` | `notionReply` |
| 81 | End If | | |
| 82 | Get Dictionary Value | `result` from `State` | `result` |
| 83 | Stop and Output | `result` as a dictionary. If nowhere to output, do nothing | |

## What to verify on iPhone

1. Run twice without input. Verify setup happens once, then the menu opens. Check scrolling, **Cancel**, automatic dismissal and vibration. iOS can return to Scriptable after a callback.
2. Confirm **Sync OpenHabits** fetches a fresh snapshot, including hidden entries. Call `fetch_new_cache` from a custom shortcut and inspect numeric `cacheOK`. Neither refresh should call Calendar Alarm Engine.
3. Test a direct log and a group with a prompt. Check for one batch per Save. Use a test Sheet for repeatable checks. Confirm a timer start makes no recording and stopping retains time until confirmation.
4. With integrations enabled, inspect the original response and completion cleanup. Confirm any Notion update preserves the recording result. A failed native network action may end the shortcut early. Check the Sheet before retrying.

For an upgrade, change existing **Run Shortcut → Insights** logging targets to **OpenHabits**. Replace background **Update Lockout Cache** calls with **OpenHabits** plus `fetch_new_cache`. A bare run now opens the menu. Keep previous helpers until every calling shortcut and automation has moved. No separate vibration shortcut is required.
