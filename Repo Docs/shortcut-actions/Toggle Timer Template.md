# Toggle Timer Template

Use this optional shortcut for a dedicated Home Screen icon, Siri phrase or automation. Each copy calls [OpenHabits](OpenHabits.md) with a **Menu Item ID**. The starter item `work` tracks the metric `time_working`. Tapping the icon toggles the same timer as the menu or a QR code. Direct timer commands bypass the foreground logger.

## Build and import on a Mac

Install and run **OpenHabits** first. From the repository root, substitute your timer's Menu Item ID for `work`. Use the signed copy only for personal installation. It can contain contact information.

```sh
build="$(mktemp -d)"
mkdir "$build/source"
python3 -B tools/build_shortcut.py --timer-id work "$build/source/Toggle Timer Template.shortcut"
plutil -lint "$build/source/Toggle Timer Template.shortcut"
shortcuts sign --mode people-who-know-me --input "$build/source/Toggle Timer Template.shortcut" --output "$build/Toggle Timer Template.shortcut"
open "$build/Toggle Timer Template.shortcut"
```

For side-by-side testing, the [test installer](OpenHabits.md#build-and-import-on-a-mac) builds **Toggle Timer Test** with the receiver **OpenHabits Test**. Run the matching receiver once with no input on the iPhone before the first timer command. The test uses independent timer state and the same connected Sheet.

## Native actions in order

Set **If there’s no input** to **Continue**. To reuse an existing shortcut and its icon, edit its actions in place. First save a copy of any custom device actions you want to keep. See [timer setup](../guides/timers.md) for moving those actions into hooks.

| # | Action | Input or setting | Output |
| --- | --- | --- | --- |
| 1 | Text | `work` or your Menu Item ID | `TimerMenuID` |
| 2 | Text | `OpenHabits` | `Receiver` |
| 3 | Text | Shortcut Input as text | `TimerInput` |
| 4 | Text | `toggle` | `DefaultCommand` |
| 5 | Set Variable | `DefaultCommand` | `Command` |
| 6 | If | `TimerInput` has any value | |
| 7 | Set Variable | `TimerInput` | `Command` |
| 8 | End If | | |
| 9 | Dictionary | `action` = `timer`, `id` = `TimerMenuID`, `command` = `Command` | `TimerRequest` |
| 10 | Run Shortcut | `Receiver` with `TimerRequest` as text | `TimerResult` |
| 11 | Stop and Output | `TimerResult` as a dictionary | |

Blank input toggles. Pass `start`, `stop` or `toggle` as plain text for an explicit operation. Use `start_overwrite` only to discard an unfinished interval and start again. OpenHabits saves time, calls configured device shortcuts, submits the duration and handles the reply. Do not add a second write or an acknowledgement to this template.

## Screen-time helper readouts

Configure a timer item for an additive screen-time duration. Duplicate the template as **Toggle Screen Time Timer** and set its first Text to the item's ID. If you kept a different shortcut name, select it in both helpers.

| Helper | 1. Text | 2. Run Shortcut |
| --- | --- | --- |
| Start Screen Time Timer | `start_overwrite` | Toggle Screen Time Timer with Text as input |
| Stop Screen Time Timer | `stop` | Toggle Screen Time Timer with Text as input |

See [screen-time setup](../guides/ios-lockouts.md#add-a-screen-time-allowance) for the allowed-session and app-close triggers. Keep ordinary `start` when callers may repeat a request for the same session.

## Verify on the device

- Start from the icon. Check that the menu offers to stop the timer. Send `start` again and verify that the start time stays the same.
- After a measured interval, stop from the same icon or a QR code. Check the Sheet for one addition and repeat `stop` to check that nothing else is added.
- On a disposable timer, try `start_overwrite` while running. Only the interval after the overwrite should count. Any completed pending time must be preserved.
- Check optional hooks on the phone. A timer command should run the matching hook once per state change. A review should never rerun a hook.
