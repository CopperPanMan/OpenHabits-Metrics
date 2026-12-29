# Allowed

Run **Allowed** directly to choose a temporary unlock. **Locked** also calls it with a message when normal rules allow access. That path keeps the blocking-app and screen-time helpers and skips the chooser.

The iCloud link in [setup](../setup.md) contains the original fixed menu. To use [configurable unlocks](../guides/ios-lockouts.md#temporary-unlocks), update **OpenHabits** first so it installs this release's **OpenHabits Runtime**. Then edit your existing **Allowed** using the table below or build a fresh copy. Keep your personal Stop Session action at step 3. Update [Locked](Locked.md) before choosing **Customize unlocks**.

## All 29 actions

Names in the last column are magic-variable labels. Both **Run Script** actions use Scriptable's saved script **OpenHabits Runtime** with JSON input, **Run in App** and **Show When Run** off. For a manual build, make both dictionary fields Text, and use the indicated magic variables directly.

| # | Action | Input and output |
| --- | --- | --- |
| 1 | Text | Shortcut Input as Text → InputText |
| 2 | If | InputText is not blank |
| 3 | Comment | Optional. Stop your blocking session here. Keep your own app's Stop Session action if used. |
| 4 | Show Notification | InputText, sound off |
| 5 | Text | `Start Screen Time Timer` → TimerName |
| 6 | Get My Shortcuts | All shortcuts → InstalledShortcuts |
| 7 | If | Names of InstalledShortcuts contains TimerName |
| 8 | Run Shortcut | TimerName, no input |
| 9 | End If | Ends step 7 |
| 10 | Stop This Shortcut | Ends the ordinary access path |
| 11 | End If | Ends step 2 |
| 12 | Dictionary | `op` = `unlock_menu` → MenuRequest |
| 13 | Run Script | OpenHabits Runtime with MenuRequest → MenuRaw |
| 14 | Get Dictionary from Input | MenuRaw → Menu |
| 15 | Get Dictionary Value | `notification` from Menu → Unavailable |
| 16 | If | Unavailable is not blank |
| 17 | Show Notification | Unavailable, sound off |
| 18 | Stop This Shortcut | No eligible options or already unlocked |
| 19 | End If | Ends step 16 |
| 20 | Get Dictionary Value | `prompt` from Menu → Prompt |
| 21 | Get Dictionary Value | `choices` from Menu → Choices. Leave as a list. |
| 22 | Choose from List | Choices, prompt Prompt, Select Multiple off → Choice |
| 23 | If | Choice is not blank |
| 24 | Dictionary | `op` = `begin_unlock` and `choice` = Choice as Text → UnlockRequest |
| 25 | Run Script | OpenHabits Runtime with UnlockRequest → UnlockRaw |
| 26 | Get Dictionary from Input | UnlockRaw → Unlock |
| 27 | Get Dictionary Value | `notification` from Unlock → Notice |
| 28 | Show Notification | Notice, sound off |
| 29 | End If | Ends step 23 |

Canceling the list leaves the previous state alone. There is no native **Wait** action. Close the protected app, wait as directed, then open it to claim access. Only **Locked** receives the one-time grant, schedules the expiry event and runs the optional metric or shortcut.

For screen-time tracking, **Start Screen Time Timer** should supply `start_overwrite` to the updated timer for a new session. The helper takes no input. Keep ordinary `start` for calls that may repeat within a session. See the [start/stop helper readouts](Toggle%20Timer%20Template.md#screen-time-helper-readouts).

## Build on a Mac

From the repository root, generate the source and a separate signed file in a fresh folder. The builder uses the production **OpenHabits Runtime**. The `--test` and `--timer-id` flags are separate builds.

```sh
build="$(mktemp -d)"
mkdir "$build/source"
python3 -B tools/build_shortcut.py --allowed "$build/source/Allowed.shortcut"
plutil -lint "$build/source/Allowed.shortcut"
shortcuts sign --mode people-who-know-me --input "$build/source/Allowed.shortcut" --output "$build/Allowed.shortcut"
open "$build/Allowed.shortcut"
```

Keep the old shortcut until you have copied any personal actions and tested the new one. **Locked** must call the final shortcut named **Allowed**.
