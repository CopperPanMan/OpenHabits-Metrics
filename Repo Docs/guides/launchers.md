# QR codes, NFC and automations

Use **OpenHabits** once on an unlocked phone before setting up other launchers. After a configuration change, **Save and Apply** in the Sheet and choose **Sync OpenHabits** on the phone.

## QR codes

Open **QR Code Generator (Optional)** below **3. Finish and Copy** in the Config Editor.

1. Choose **Run an OpenHabits menu item**. Select the item by name, including any marked hidden. Timers offer **Toggle**, **Start**, **Stop** and **Restart and discard the active interval**. The last choice replaces an unfinished start time. Use it only at a known session boundary. Use **Launch a shortcut by name** to run another installed shortcut instead.
2. An item containing only timestamps, completions or fixed values automatically skips the form after sync. To freeze the batch at print time, choose **Embed fixed metric values in the QR code**. OpenHabits still uses its background Runtime. iOS may require unlocking or confirmation.
3. **Vibrate on scan** is on by default for OpenHabits logs, timers and configured shortcut items, including direct logs. Turn it off for a quiet code. The vibration signals receipt, even if a form still needs input or a later write fails. Sync and Settings skip vibration. Shortcuts launched by name manage their own feedback.
4. For the test build, open **Launch details** and enter **OpenHabits Test**. Leave this blank for the release build.
5. Choose **Generate QR Code**, then **Download PNG**. Test a scan on the intended phone before printing. A successful log affects the connected Sheet.

A normal code stores the menu item ID and type. It follows edits to the item after sync, including hiding, relabeling and reordering. Regenerate the code if you change the ID, type, receiver, timer command or vibration preference. Previously printed codes do not gain vibration automatically. Direct codes contain the actual metric IDs and values, so regenerate them when the fields or values change. Anyone with the code can read its input. Keep credentials and private data out of printed codes.

## NFC tags

An NFC tag is an automation trigger. Create a shortcut that supplies the input before assigning the automation.

1. In **Advanced → Trigger a menu item from a custom shortcut**, select a menu item and copy its command.
2. In Apple Shortcuts, create a shortcut and add **Text**. Paste the command. Add **Run Shortcut → OpenHabits** with the Text result as input. Name it for the activity.
3. In **Automation**, add the NFC trigger, scan the tag, and have the automation run the shortcut from step 2.

## Home Screen, widgets, and Siri

Add **OpenHabits** for the full menu. Use the [Home Screen logger](../shortcut-actions/Logger%20Template.md) or the small shortcut from step 2 for a specific item. For one icon that toggles a timer and also accepts explicit start and stop commands, use the [optional timer template](timers.md#optional-native-timer-template). An item that asks for input still requires a person to answer.

## Other automations

Use the same pattern for a time, app or location trigger. For unattended logging, pass a [complete metric array](build-your-own-shortcuts.md) directly to OpenHabits. Keep prompts out of unattended workflows.
