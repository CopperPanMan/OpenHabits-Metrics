# OpenHabits

One shortcut provides connection settings, sync, the Scriptable menu, direct metric logging, feedback and optional integrations. The [builder](../../tools/build_shortcut.py) creates the workflow from this checkout. The [input guide](../guides/build-your-own-shortcuts.md) describes what to pass from other shortcuts.

## Build and import on a Mac

Use a Mac with Shortcuts, Python 3 and iCloud sync enabled. The workflow uses Scriptable's iOS 27 **Run Script** action. Install Scriptable and [create its Shortcuts bookmark](../setup.md#prepare-scriptable) on the iPhone. The menu and vibration need phone testing.

**Side-by-side test** Double-click [Install-OpenHabits-Test.command](../../tools/Install-OpenHabits-Test.command) in Finder. It builds **OpenHabits Test**, checks the property list, signs it with Apple's private sharing mode and opens the signed file in Shortcuts. Review and add it. Keep signed files private because they can include contact information. No credentials are embedded in the source.

If the shortcut is already installed, choose **Replace** for **OpenHabits Test** only. A numbered duplicate would call back to the old shortcut. The installer also prepares the optional **Toggle Timer Test** for the `work` menu item. Open its signed copy in Finder after importing the main test shortcut.

Run **OpenHabits Test** with no input on the phone first. Keep that exact name. It installs **OpenHabits Test Runtime** and **OpenHabits Test Logger**, uses `timerStatesTest.json` (with `loggerTimersTest.json` as the previous test state), and leaves the installed production scripts alone. It shares `settings.json`, `lockoutCache.json` and the live Sheet. Changing Settings changes the shared connection. A successful recording is real. Avoid overlapping production and test timers. To undo the test, remove only the test shortcuts, test scripts and test timer file after resolving any pending time.

### Standard build

For app protection, build **OpenHabits**, [Locked](Locked.md) and [Allowed](Allowed.md) from the same checkout. The two optional builds below use the same private signing procedure as OpenHabits. Install the three under their exact names. On iPhone, set up OpenHabits and sync before enabling your app-open automation. Users of a separate blocking app can keep a private [OpenHabits Blocker](OpenHabits%20Blocker.md). The main workflows use no personal app actions, calendar selections or import questions.

From the repository root, use a new directory for each build. The private copy is for personal installation. Review the shortcut before sharing a separate release through iCloud.

```sh
build="$(mktemp -d)"
mkdir "$build/source"
python3 -B tools/build_shortcut.py "$build/source/OpenHabits.shortcut"
plutil -lint "$build/source/OpenHabits.shortcut"
shortcuts sign --mode people-who-know-me --input "$build/source/OpenHabits.shortcut" --output "$build/OpenHabits.shortcut"
open "$build/OpenHabits.shortcut"

# Optional app protection
python3 -B tools/build_shortcut.py --locked "$build/source/Locked.shortcut"
python3 -B tools/build_shortcut.py --allowed "$build/source/Allowed.shortcut"
for name in Locked Allowed; do
  plutil -lint "$build/source/$name.shortcut" &&
  shortcuts sign --mode people-who-know-me --input "$build/source/$name.shortcut" --output "$build/$name.shortcut" &&
  open "$build/$name.shortcut"
done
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
| 29 | Get Dictionary Value | `vibrate` from `State` | `vibrate` |
| 30 | If | `vibrate` is true | |
| 31 | Vibrate Device | Once on a menu log, Save or opted-in QR scan, before opening a form or sending a recording | |
| 32 | End If | | |
| 33 | Get Dictionary Value | `route` from `State` | `route` |
| 34 | If | `route` is `menu` | |
| 35 | Get Dictionary Value | `menuURL` from `State` | `menuURL` |
| 36 | Open URLs | `menuURL` | |
| 37 | Stop This Shortcut | Foreground logger takes over | |
| 38 | End If | | |
| 39 | Get Dictionary Value | `timerHook` from `State` | `timerHook` |
| 40 | If | `timerHook` is not empty | |
| 41 | Get My Shortcuts | Use the names | `HookShortcuts` |
| 42 | If | `HookShortcuts` names contain `timerHook` | |
| 43 | Get Dictionary Value | `timerInput` from `State` | `timerInput` |
| 44 | Run Shortcut | `timerHook` with `timerInput` as JSON text | |
| 45 | Otherwise | | |
| 46 | Show Notification | Missing timer shortcut and its name. Sound off | |
| 47 | End If | | |
| 48 | End If | | |
| 49 | If | `route` is `record` | |
| 50 | Get Dictionary Value | `url` from `State` | `recordURL` |
| 51 | Get Dictionary Value | `recordBody` from `State` | `recordBody` |
| 52 | Get Contents of URL | `recordURL` with `recordBody` | `recordReply` |
| 53 | Text | `recordReply` | `recordText` |
| 54 | Get Dictionary Value | `context` from `State` | `recordContext` |
| 55 | Dictionary | `op` = `record_response`, `context` = `recordContext`, `response` = `recordText` | `recordRequest` |
| 56 | Run Script | `recordRequest` | `recordResultRaw` |
| 57 | Get Dictionary from Input | `recordResultRaw` | `recordResult` |
| 58 | Set Variable | `recordResult` | `State` |
| 59 | End If | | |
| 60 | Get Dictionary Value | `needsSnapshot` from `State` | `needsSnapshot` |
| 61 | If | `needsSnapshot` is true | |
| 62 | Get Dictionary Value | `url` from `State` | `snapshotURL` |
| 63 | Get Dictionary Value | `snapshotBody` from `State` | `snapshotBody` |
| 64 | Get Contents of URL | `snapshotURL` with `snapshotBody` | `snapshotReply` |
| 65 | Text | `snapshotReply` | `snapshotText` |
| 66 | Get Dictionary Value | `context` from `State` | `snapshotContext` |
| 67 | Dictionary | `op` = `snapshot_response`, `context` = `snapshotContext`, `response` = `snapshotText` | `snapshotRequest` |
| 68 | Run Script | `snapshotRequest` | `snapshotResultRaw` |
| 69 | Get Dictionary from Input | `snapshotResultRaw` | `snapshotResult` |
| 70 | Set Variable | `snapshotResult` | `State` |
| 71 | End If | | |
| 72 | Get Dictionary Value | `runCalendarCleanup` from `State` | `runCalendarCleanup` |
| 73 | If | `runCalendarCleanup` is true | |
| 74 | Get My Shortcuts | Use their names for the check below | `Installed` |
| 75 | Text | `Calendar Alarm Engine` | `EngineName` |
| 76 | If | `Installed` names contain `EngineName` | |
| 77 | Get Dictionary Value | `recordResponse` from `State` | `recordResponse` |
| 78 | Run Shortcut | `EngineName` with `recordResponse` as a dictionary | |
| 79 | End If | | |
| 80 | End If | | |
| 81 | Get Dictionary Value | `notification` from `State` | `notification` |
| 82 | Text | `notification` | `Notice` |
| 83 | If | `Notice` is not an empty text value | |
| 84 | Show Notification | `Notice` with sound off | |
| 85 | End If | | |
| 86 | Get Dictionary Value | `updateNotion` from `State` | `updateNotion` |
| 87 | If | `updateNotion` is true | |
| 88 | Get Dictionary Value | `url` from `State` | `notionURL` |
| 89 | Get Dictionary Value | `notionBody` from `State` | `notionBody` |
| 90 | Get Contents of URL | `notionURL` with `notionBody` | `notionReply` |
| 91 | End If | | |
| 92 | Get Dictionary Value | `result` from `State` | `result` |
| 93 | Stop and Output | `result` as a dictionary. If nowhere to output, do nothing | |

## Timer behavior

[Toggle Timer Template](Toggle%20Timer%20Template.md), QR codes and the foreground menu all send the same timer command. Runtime resolves the menu item locally, saves the transition and returns an optional configured hook for native execution. A start, an explicit no-op or a stop with uncertain prior time skips HTTP. A normal stop saves the interval before the hook and only clears it after a matching acknowledgment. Direct commands stay in Shortcuts unless a hook itself opens an app.

## Historical recordings

Rebuild the shortcut to embed the updated Logger and Runtime. The 93 actions above stay in the same order. The Scriptable menu gathers the tracking day, a metric or group, the operation and any inputs. It calls this shortcut twice only when the user confirms.

| Step | Native actions above | Behavior |
| --- | --- | --- |
| Open menu | 1–38 | Manual launch updates the embedded scripts. Choose **Log Retroactively** in Scriptable. |
| Preview | 1–28, 49–59 | Runtime prepares `correction_preview`. The existing POST and response actions pass the preview through unchanged. |
| Return | 92–93 | Output the preview dictionary to the existing WebView. Cancel or dismiss to stop. |
| Confirm | 1–28, 49–59 | Send `correction_apply` with the same request and its one-use token. |
| Refresh | 60–71 | Request the current snapshot only after a confirmed correction. |
| Check tasks | 72–80 | For a log or correction on the current tracking day, send only the edited metrics confirmed complete in the fresh snapshot to Calendar Alarm Engine. Skip older days, removals and failed refreshes. |
| Finish | 81–93 | Show and return the saved correction. Timer hooks and Notion writes stay off. |

See [correction setup and device checks](../guides/corrections.md). No changes are required to personal timer or metric shortcuts.

## What to verify on iPhone

1. Run twice without input. Verify setup happens once, then the menu opens. Check scrolling, **Cancel**, automatic dismissal and vibration. iOS can return to Scriptable after a callback.
2. Confirm **Sync OpenHabits** fetches a fresh snapshot, including hidden entries. Call `fetch_new_cache` from a custom shortcut and inspect numeric `cacheOK`. Neither refresh should call Calendar Alarm Engine.
3. Test a direct log and a group with a prompt. Check for one batch per Save. Use a test Sheet for repeatable checks. Confirm a timer start makes no recording and stopping retains time until confirmation.
4. With integrations enabled, inspect the original response and completion cleanup. Confirm any Notion update preserves the recording result. A failed native network action may end the shortcut early. Check the Sheet before retrying.
5. Use **Toggle Timer Test** to start the `work` timer, then stop it from **OpenHabits Test**. Check that only the test timer changed. Try an enabled and a silent timer QR code and a direct fixed-value QR code. Verify one vibration on enabled scans and none for an ordinary automation.

For an upgrade, change existing **Run Shortcut → Insights** logging targets to **OpenHabits**. Replace background **Update Lockout Cache** calls with **OpenHabits** plus `fetch_new_cache`. A bare run now opens the menu. Keep previous helpers until every calling shortcut and automation has moved. No separate vibration shortcut is required.
