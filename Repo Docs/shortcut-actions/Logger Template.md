# Logger Template

Use this optional four-action shortcut for a Home Screen icon, widget, Siri phrase or automation. Duplicate it, rename the copy and change only the first **Text** action. Find the **Menu Item ID** in the item's **Advanced** section under **Logger Menu**. The starter configuration uses `water` for the glass-of-water group. Hidden items also work.

| # | Action | Input or setting | Output |
| --- | --- | --- | --- |
| 1 | Text | `water` or your own Menu Item ID | `LoggerMenuID` |
| 2 | Text | `OpenHabits` | `Receiver` |
| 3 | Dictionary | Text `action` = `log`, Text `id` = the `LoggerMenuID` variable | `LogRequest` |
| 4 | Run Shortcut | `Receiver` with `LogRequest` as text. Turn off Show When Run. | |

After installing and syncing [OpenHabits](OpenHabits.md), tap the icon. If all values are known, the shortcut sends the synced batch directly. If the group asks for input, fill out the Scriptable form and choose **Save**. Cancel leaves the whole group unchanged. For a single icon that starts and stops a timer use [Toggle Timer Template](Toggle%20Timer%20Template.md).

## Build on a Mac

From the repository root, replace `water` with the ID you want. Keep the signed file private. It may include contact information.

```sh
build="$(mktemp -d)"
mkdir "$build/source"
python3 -B tools/build_shortcut.py --logger-id water "$build/source/Logger Template.shortcut"
plutil -lint "$build/source/Logger Template.shortcut"
shortcuts sign --mode people-who-know-me --input "$build/source/Logger Template.shortcut" --output "$build/Logger Template.shortcut"
open "$build/Logger Template.shortcut"
```

For a separate test receiver, build with `--test --logger-id water` after installing **OpenHabits Test**. A saved test recording still goes to the connected Sheet. An existing [metric-array shortcut](Metric%28s%29%20Logger%20Template.md) can keep its name, icon and custom actions.
