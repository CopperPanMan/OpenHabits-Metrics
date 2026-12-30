# OpenHabits Metrics Setup

This guide connects your Sheet and shortcuts, then lets you try recording values and timing a session. Afterward, you can customize your metrics or [set up iOS app protection](guides/ios-lockouts.md).

**Use an AI to help you through setup.** You are encouraged to give an AI of your choice [a link to this repository](https://github.com/CopperPanMan/OpenHabits-Metrics) and ask it to guide you through setup and usage, explain settings, or answer questions as you go. This works best with capable paid models. Tell it what you want to track or protect so it can help you choose the relevant steps.

You need a Google account and an iPhone with Apple Shortcuts and **Scriptable**. The consolidated shortcut uses Scriptable for all logging modes.

## 1. Copy the starter Sheet

**[Copy the starter Google Sheet](https://docs.google.com/spreadsheets/d/1SRYOKMYJ4OeGeBFTM5nKGgrCIm3cNWomRiujVyGoV_o/copy)** to create your own copy. It includes the bound Apps Script and these metrics, matching the preloaded templates:

| Metric | What the demo records |
| --- | --- |
| Glasses of Water (`glass_of_water`) | Adds one glass each time you run the logger |
| Last Drank (`last_drank`) | Records the latest time you ran that same logger |
| Time Working (`time_working`) | Adds elapsed time when you stop the timer |

The **Tracking Data** tab holds your history. **OpenHabits → Open OpenHabits** opens its settings panel.

> [!NOTE]
> **Google will ask for authorization when you first click "open OpenHabits" or when you complete the deployment steps below, whichever you do first.** If you see this authorization prompt, read more at [Authorize your copy](#authorize-your-copy) below.

The starter's tracking day begins at **5 a.m.**: a recording at 1 a.m. belongs to the previous tracking day. You can change this later under **Metrics → Metric Settings → Late Extension Hours**.

<details>
<summary>Install the Sheet manually (alternative)</summary>

1. Create a Google Sheet. Open **Extensions → Apps Script**.
2. Create script files and paste [Main.gs](../Main.gs), [Config.gs](../Config.gs), [Lockouts.gs](../Lockouts.gs), [SetupV2.gs](../SetupV2.gs), and [RecordingCorrections.gs](../RecordingCorrections.gs).
3. Create HTML files named **SetupV2Launcher**, **SetupV2Styles** and **CorrectRecording**, using [SetupV2Launcher.html](../SetupV2Launcher.html), [SetupV2Styles.html](../SetupV2Styles.html), and [CorrectRecording.html](../CorrectRecording.html). Apps Script adds the `.html` extension.
4. In **Project Settings**, enable **Show “appsscript.json” manifest file in editor**. Return to **Editor**, open **appsscript.json**, and replace its contents with [appsscript.json](../appsscript.json). This explicitly sets the permissions, including read-only Calendar access. Set the script timezone to match your Sheet.
5. Save, run **openHabitsShowLauncher** once, follow [Authorize your copy](#authorize-your-copy), and reload the Sheet.
6. In the OpenHabits panel, choose [starter-config.json](../Examples/starter-config.json) under **Or choose a configuration backup**, then **Save and Apply**.

The JSON configures the Sheet with the same starter metrics as the shared template.

</details>

## 2. Deploy your web app

1. In the Sheet, open **File → Settings** and set its timezone to your intended home timezone. Then open **Extensions → Apps Script → Project Settings** and set the same timezone there.
2. Under **Script properties**, add **OPENHABITS_SECRET** with a long random value. Keep it for the shortcut setup below.
3. Choose **Deploy → New deployment → Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Before choosing **Authorize access**, read the note below, then authorize and deploy.
4. Copy the **deployment ID**, the portion between `/s/` and `/exec` in the URL:

   `https://script.google.com/macros/s/DEPLOYMENT_ID/exec`

Your secret lets your shortcuts call this deployment. A script bound to your Sheet does not need a separate spreadsheet ID property. [Google's deployment instructions](https://developers.google.com/apps-script/guides/web) explain the account-specific deployment options.

### Authorize your copy

> [!NOTE]
> **Google will ask you to authorize OpenHabits before you can use it.** You’re authorizing the Apps Script attached to your copy of the Sheet. Its source code is available in this repository - feel free to ask an AI of your choice to help you review it before continuing. Authorizing the script does **not** share your Sheet with the template’s maintainer—it is *your* personal copy.
>
> You may also see **“Google hasn’t verified this app.”** Google verifies individual app identities, and each copy of OpenHabits has its own identity. Verifying the original template would not automatically verify your copy, so this warning is expected with this setup.
>
> Some of Google’s permission categories grant broader access than OpenHabits currently uses. The toggle below explains each permission and what it enables.

<details>
<summary>What each permission allows, and why OpenHabits requests it</summary>

   ![Google consent list showing Sheets, read-only Calendar, external requests, background execution, and sidebar permissions](images/google-permissions.png)
   
- **Google Sheets — see, edit, create, and delete spreadsheets.** OpenHabits reads and writes your metric history, configuration, and tracking rows. Google’s grant covers all your Sheets; it is not restricted to this copy. The script uses the bound Sheet by default and also supports a spreadsheet explicitly configured by ID.
- **Google Calendar — see and download calendars you can access.** The optional preset-calendar feature reads event titles from the calendar you configure to choose a day’s preset. The grant covers calendars you can access, not just that configured calendar. The current manifest requests **read-only** access: it does not grant permission to create, edit, share, or delete calendars or events. Older copies may still request the broader Calendar permission; see the update instructions below.
- **Connect to an external service.** The optional Notion integration sends requests to Notion’s API when configured and used. This Google permission permits external requests generally; it is not limited to Notion. The starter has Notion disabled and contains no Notion token.
- **Run when you are not present.** OpenHabits can install a scheduled trigger to recompute streaks, so that work can happen while the Sheet is closed. Authorizing this permission does not install the trigger; the starter includes no installed triggers.
- **Display and run third-party web content in prompts and sidebars.** This lets OpenHabits display its HTML settings panel inside Google Sheets. It does not install a browser extension.

These permissions are listed explicitly in [appsscript.json](../appsscript.json). Calendar and Notion features are optional, but their permissions are still requested by this combined script. Declining individual permissions can cause features or setup to fail; OpenHabits does not yet guide you through partial authorization.

You can inspect the code under **Extensions → Apps Script** and remove the script’s access later from [your Google Account’s third-party connections](https://myaccount.google.com/connections). Removing access prevents authorized features from working until you authorize again. See Google’s explanations of [Apps Script scopes](https://developers.google.com/apps-script/concepts/scopes) and [unverified apps](https://support.google.com/googleapi/answer/7454865).

</details>

## 3. Install the iPhone shortcuts

Only **OpenHabits** is required for logging, timers, local sync and feedback. This build uses the iOS 27 Scriptable action. The previous iCloud links still contain the separate shortcuts. Until a signed release is published, follow the [Mac build and import instructions](shortcut-actions/OpenHabits.md). Keep the exact shortcut name because the menu calls it back.

For app protection, add [Locked](shortcut-actions/Locked.md) and [Allowed](shortcut-actions/Allowed.md) from the [same build](shortcut-actions/OpenHabits.md#standard-build). Older iCloud copies use fixed unlocks and saved calendar selections. Set up OpenHabits first, choose your [lockout calendar](guides/ios-lockouts.md#install-and-connect) and sync. No import questions or personal blocking-app actions are required. See [app protection](guides/ios-lockouts.md) and [Calendar Alarms integration](guides/calendar-alarms.md) for optional setup.

## 4. Connect OpenHabits

### Prepare Scriptable

1. Install Scriptable and open **Settings → File Bookmarks**. Create a bookmark named exactly **Shortcuts** pointing to **iCloud Drive/Shortcuts**.
2. Run **OpenHabits** with no input on your unlocked iPhone. Approve the prompts to run scripts and access the bookmarked folder. The shortcut installs its embedded copies of **OpenHabits Runtime**, **OpenHabits Logger** and **lockouts** in Scriptable.
3. Enter the **Web App ID** and **secret** from step 2. Choose **Test & Save**. OpenHabits checks the connection before saving and returns to the menu. The saved secret is masked by default. Tap the eye to view it briefly. Choose **Change secret** to replace it. A different Web App ID requires its own secret. Existing connections are reused. Choose **Settings** from the menu to change one.
4. Run **OpenHabits** again. The [starter configuration](../Examples/starter-config.json) includes a water check-in and a work timer. If the shared starter Sheet predates this update, import that JSON on a fresh copy and use the current bound scripts before continuing. Keep your personal configuration when upgrading an existing Sheet. If you use a different configuration, [enable your menu](guides/logger.md#enable-the-menu) and choose **Sync OpenHabits**.

## 5. Try logging

### Record two metrics together

Choose **Log a glass of water**. Check today's cells in your Sheet. **Glasses of Water** should be `1` and **Last Drank** should contain the current time. Try it again to add another glass. The same [direct input](guides/build-your-own-shortcuts.md) is `[["glass_of_water",1],["last_drank"]]`.

Missed a recording? [Log retroactively or correct a value in the Sheet](guides/corrections.md).

### Time a session

Select **Time Working** to start. Wait a minute, then select it again to stop. Only stopping records the duration. Another session adds to today's total. To put a dedicated timer icon on your Home Screen, use the [optional Toggle Timer Template](guides/timers.md#optional-native-timer-template). It shares the menu timer. See [Troubleshooting](guides/maintenance.md#troubleshooting) if either test fails.

## 6. Make it yours

Manage your iPhone menu under **2. Edit Config → Logger Menu**. Hide an item to keep using it with QR codes and automations. [Learn about groups, timers and prompts](guides/logger.md).

### Create your first personal habit

Try a one-tap habit called **Flossed**:

1. Open the Sheet's settings panel and use **Copy Current Configuration → Open Config Editor → Load Copied Configuration**.
2. Under **Add a metric**, choose **Done / not done**, click **Add metric**, and change its Display Name to **Flossed**. Its generated Metric ID becomes `flossed`; keep that ID.
3. Choose **Finish and Copy for OpenHabits**, return to the Sheet panel, paste the configuration, and choose **Save and Apply**. This creates its tracking row; ordinary configuration changes do not need a new deployment.
4. In **OpenHabits**, choose **Sync OpenHabits**, then run **Flossed**. Verify the value is `1`. A second tap keeps the first recording.
5. For a Home Screen icon, use the [Home Screen logger](shortcut-actions/Logger%20Template.md) with your Menu Item ID. For a fixed array, create **Text** containing `[["flossed",1]]`, then **Run Shortcut → OpenHabits** with that text as input.

The same flow works for other metrics. See [logger input examples](guides/metrics.md) for values you enter each time, [timers](guides/timers.md) for durations, or [quick launchers](guides/launchers.md) for QR codes, NFC, and Siri.

After applying changes, choose **Sync OpenHabits** in the logger menu on each iPhone.

<details>
<summary>Organize a larger configuration and find advanced settings</summary>

Metric and block cards start collapsed when you load a configuration. Click a card's header to edit it, or use **Expand All / Collapse All** in either tab. Drag the grab handle on a metric or block header to rearrange it, or use the up/down arrows. Each block's numbered rule order determines which applicable rule supplies the message. New and duplicated items open automatically. **Create folder** adds a folder tile in either list; drag cards onto its header to move them inside, and click the header to open or close it. Moving a folder or assigning its contents keeps block priority. Search metrics by name or ID, and blocks by name, preset, or referenced metric; search also finds folder names and reveals matches inside closed folders. If finishing reveals validation errors, the editor opens the affected folder and field; select another error to jump to its settings.

Settings shared by metrics live under **Metrics → Metric Settings**, closed by default. Block display, preset-calendar overrides, and timezone defaults live under **Blocks → Advanced Block Settings**. Most setups can leave these defaults alone. Choose the screen-time metric on each duration block; there is no additional global screen-time ID to configure.

The panel shows a notice when a setup issue needs attention. Full checks and the last-saved time are under **Troubleshooting and preferences → System diagnostics**; when everything is ready, you can go straight to applying your editor changes.

</details>

## 7. Set up app protection

Use your metrics to make access depend on what you have done: require a day plan before opening social apps, limit accumulated app time, or protect a window after an event.

[**Set up iOS app protection →**](guides/ios-lockouts.md) takes you through a complete first rule, app automation, verification, temporary unlocks, and everyday use. You can choose different rules and day presets afterward.

For websites on your computer, use [Chrome website protection](guides/chrome.md). For reminders and task-based alarms, use [Calendar Alarms integration](guides/calendar-alarms.md). [More features](features.md) covers points, streaks, insights, Notion, and other ways to log.
