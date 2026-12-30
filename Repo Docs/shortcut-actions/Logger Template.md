# Make a Home Screen logger

Create a shortcut on your iPhone or Mac. In the Config Editor, open **Advanced → Trigger a menu item from a custom shortcut**, select the menu item and copy its command. For the starter water group, the shortcut needs two actions.

| # | Action | Input or setting |
| --- | --- | --- |
| 1 | Text | `{"action":"log","id":"water"}` or the command you copied |
| 2 | Run Shortcut | Choose **OpenHabits** and pass the **Text** from step 1 as input |

Name the shortcut, choose an icon and use **Add to Home Screen**. Duplicate it and edit the first action for other items. The ID comes from the menu item's **Advanced** section in **Logger Menu**. Hidden items work too.

After installing and syncing [OpenHabits](OpenHabits.md), tap the icon. A group with only timestamps, completions or fixed values goes straight to native recording. When a value is needed, the Scriptable form opens. Choose **Save** to send the whole group or **Cancel** to leave it unchanged.

For a fixed array of metric IDs see [the metric logger example](Metric%28s%29%20Logger%20Template.md). For one icon that starts and stops a timer, use [Toggle Timer Template](Toggle%20Timer%20Template.md).
