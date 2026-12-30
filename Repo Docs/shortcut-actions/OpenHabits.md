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
| 9 | End If | | |
| 10 | Run Script | `Request` | `PreparedRaw` |
| 11 | Get Dictionary from Input | `PreparedRaw` | `Prepared` |
| 12 | Set Variable | `Prepared` | `State` |
| 13 | Get Dictionary Value | `vibrate` from `State` | `vibrate` |
| 14 | If | `vibrate` is true | |
| 15 | Vibrate Device | Once on a menu log, Save or opted-in QR scan, before opening a form or sending a recording | |
| 16 | End If | | |
| 17 | Get Dictionary Value | `route` from `State` | `route` |
| 18 | If | `route` is `menu` | |
| 19 | Get Dictionary Value | `menuURL` from `State` | `menuURL` |
| 20 | Open URLs | `menuURL` | |
| 21 | Stop This Shortcut | Foreground logger takes over | |
| 22 | End If | | |
| 23 | Get Dictionary Value | `timerHook` from `State` | `timerHook` |
| 24 | If | `timerHook` is not empty | |
| 25 | Get My Shortcuts | Use the names | `HookShortcuts` |
| 26 | If | `HookShortcuts` names contain `timerHook` | |
| 27 | Get Dictionary Value | `timerInput` from `State` | `timerInput` |
| 28 | Run Shortcut | `timerHook` with `timerInput` as JSON text | |
| 29 | Otherwise | | |
| 30 | Show Notification | Missing timer shortcut and its name. Sound off | |
| 31 | End If | | |
| 32 | End If | | |
| 33 | If | `route` is `record` | |
| 34 | Get Dictionary Value | `url` from `State` | `recordURL` |
| 35 | Get Dictionary Value | `recordBody` from `State` | `recordBody` |
| 36 | Get Contents of URL | `recordURL` with `recordBody` | `recordReply` |
| 37 | Text | `recordReply` | `recordText` |
| 38 | Get Dictionary Value | `context` from `State` | `recordContext` |
| 39 | Dictionary | `op` = `record_response`, `context` = `recordContext`, `response` = `recordText` | `recordRequest` |
| 40 | Run Script | `recordRequest` | `recordResultRaw` |
| 41 | Get Dictionary from Input | `recordResultRaw` | `recordResult` |
| 42 | Set Variable | `recordResult` | `State` |
| 43 | End If | | |
| 44 | Get Dictionary Value | `needsSnapshot` from `State` | `needsSnapshot` |
| 45 | If | `needsSnapshot` is true | |
| 46 | Get Dictionary Value | `url` from `State` | `snapshotURL` |
| 47 | Get Dictionary Value | `snapshotBody` from `State` | `snapshotBody` |
| 48 | Get Contents of URL | `snapshotURL` with `snapshotBody` | `snapshotReply` |
| 49 | Text | `snapshotReply` | `snapshotText` |
| 50 | Get Dictionary Value | `context` from `State` | `snapshotContext` |
| 51 | Dictionary | `op` = `snapshot_response`, `context` = `snapshotContext`, `response` = `snapshotText` | `snapshotRequest` |
| 52 | Run Script | `snapshotRequest` | `snapshotResultRaw` |
| 53 | Get Dictionary from Input | `snapshotResultRaw` | `snapshotResult` |
| 54 | Set Variable | `snapshotResult` | `State` |
| 55 | End If | | |
| 56 | Get Dictionary Value | `runCalendarCleanup` from `State` | `runCalendarCleanup` |
| 57 | If | `runCalendarCleanup` is true | |
| 58 | Get My Shortcuts | Use their names for the check below | `Installed` |
| 59 | Text | `Calendar Alarm Engine` | `EngineName` |
| 60 | If | `Installed` names contain `EngineName` | |
| 61 | Get Dictionary Value | `recordResponse` from `State` | `recordResponse` |
| 62 | Run Shortcut | `EngineName` with `recordResponse` as a dictionary | |
| 63 | End If | | |
| 64 | End If | | |
| 65 | Get Dictionary Value | `notification` from `State` | `notification` |
| 66 | Text | `notification` | `Notice` |
| 67 | If | `Notice` is not an empty text value | |
| 68 | Show Notification | `Notice` with sound off | |
| 69 | End If | | |
| 70 | Get Dictionary Value | `updateNotion` from `State` | `updateNotion` |
| 71 | If | `updateNotion` is true | |
| 72 | Get Dictionary Value | `url` from `State` | `notionURL` |
| 73 | Get Dictionary Value | `notionBody` from `State` | `notionBody` |
| 74 | Get Contents of URL | `notionURL` with `notionBody` | `notionReply` |
| 75 | End If | | |
| 76 | Get Dictionary Value | `result` from `State` | `result` |
| 77 | Stop and Output | `result` as a dictionary. If nowhere to output, do nothing | |

## Home Screen icons

Use the [Home Screen logger](Logger%20Template.md) for a fixed log or a form. Direct fixed logs start the native request without opening the menu.

## Timer behavior

[Toggle Timer Template](Toggle%20Timer%20Template.md), QR codes and the foreground menu all send the same timer command. Runtime resolves the menu item locally, saves the transition and returns an optional configured hook for native execution. A start, an explicit no-op or a stop with uncertain prior time skips HTTP. A normal stop saves the interval before the hook and only clears it after a matching acknowledgment. Direct commands stay in Shortcuts unless a hook itself opens an app.

## Foreground and historical recordings

On first use and in **Settings**, Scriptable shows one connection form. **Test & Save** verifies the web app and refreshes the local snapshot. The eye briefly reveals the secret on request. The field starts masked and hides the value again after 20 seconds, when leaving the screen or when changing the Web App ID. **Sync OpenHabits** in the menu returns to the updated list. The background commands still use native POST actions. [Progress](../guides/progress.md) reads history only when opened.

| Step | Native actions above | Behavior |
| --- | --- | --- |
| Open menu | 1–22 | Manual launch updates the embedded scripts. Choose **Log Retroactively** in Scriptable. |
| Preview | In Scriptable | Read `correction_preview` in the foreground. Review the actual timestamp and resolved tracking day. Cancel or dismiss to stop. |
| Confirm | 1–12, 33–43 | Send `correction_apply` with the original inputs, resolved day and one-use token. |
| Refresh | 44–55 | Request the current snapshot only after a confirmed correction. |
| Check tasks | 56–64 | Forward newly confirmed completions for the current day only. Skip older days, erasures and failed refreshes. |
| Finish | 65–77 | Show and return the saved correction. Timer hooks and Notion writes stay off. |

See [correction setup and device checks](../guides/corrections.md). No changes are required to personal timer or metric shortcuts.

## What to verify on iPhone

1. Run twice without input. Verify setup happens once, then the menu opens. Check scrolling, **Cancel**, automatic dismissal and vibration. iOS can return to Scriptable after a callback.
2. Confirm **Sync OpenHabits** fetches a fresh snapshot, including hidden entries. Call `fetch_new_cache` from a custom shortcut and inspect numeric `cacheOK`. Neither refresh should call Calendar Alarm Engine.
3. Test a direct log and a group with a prompt. Check for one batch per Save. Use a test Sheet for repeatable checks. Confirm a timer start makes no recording and stopping retains time until confirmation.
4. With integrations enabled, inspect the original response and completion cleanup. Confirm any Notion update preserves the recording result. A failed native network action may end the shortcut early. Check the Sheet before retrying.
5. Use **Toggle Timer Test** to start the `work` timer, then stop it from **OpenHabits Test**. Check that only the test timer changed. Try an enabled and a silent timer QR code and a direct fixed-value QR code. Verify one vibration on enabled scans and none for an ordinary automation.

For an upgrade, change existing **Run Shortcut → Insights** logging targets to **OpenHabits**. Replace background **Update Lockout Cache** calls with **OpenHabits** plus `fetch_new_cache`. A bare run now opens the menu. Keep previous helpers until every calling shortcut and automation has moved. No separate vibration shortcut is required.
