# Prepare the starter Google Sheet and OpenHabits shortcut

The [starter configuration](starter-config.json) includes both menu items used in the setup demos. Publish a copy link to the clean Google Sheet.

## Assemble the Sheet

The published starter is temporarily owned by the maintainer’s personal Google account. Transfer ownership to a neutral Sierra Mille account when available, keeping the existing Sheet and copy link.

1. Create a fresh template Sheet while signed in to the **maintainer account** that will own/share it (prefer a neutral Sierra Mille account). Follow the [manual installation](../Repo%20Docs/setup.md#1-copy-the-starter-sheet) to add the five script files, three HTML files, and [appsscript.json](../appsscript.json) manifest; import the starter JSON and **Save and Apply**.
2. Confirm Tracking Data contains the nine IDs below. Blocking and Notion are disabled; users add their own rules after the demos.
3. Test on a private copy with a new secret/deployment. Keep the public template's rows and headers but clear demo recordings from column C onward.
4. Check current and previous configurations in **_OpenHabits Config** contain only starter settings. Remove personal IDs, API tokens, secrets, deployments, and installed triggers from the public template's bound project. Users create their own credentials/deployment and optional streak trigger after copying.

| Row ID | Purpose |
| --- | --- |
| `glass_of_water` | Number/add: one unit per glass |
| `glass_of_water_points` | One point per glass |
| `last_drank` | Timestamp/overwrite: latest drink time |
| `last_drank_points` | One daily completion point; overwrites adjust by the difference |
| `last_drank_streak` | Daily completion streak |
| `time_working` | Duration/add: accumulated working time |
| `time_working_points` | 0.1 points per rounded minute |
| `point_total_today` | Daily points |
| `point_total_alltime` | Cumulative points |

The late extension is five hours and schedules default to every day. Two water-demo runs produce two glasses, the latest timestamp, and three total points before any work session. Blank history gives users their own starting point. Do not apply this starter over an existing personal configuration unless you intend to replace that configuration; it does not rename historical rows or existing loggers.

## Keep authorization consistent

The starter’s bound project must use the repository’s explicit `oauthScopes` list in [appsscript.json](../appsscript.json), with `calendar.readonly` rather than `calendar`. Preserve the intended timezone. Do not rely on automatically inferred scopes: the preset-calendar code only reads calendars, while automatic inference can request write/delete access.

After changing scripts or scopes, make a fresh private copy and verify its **Overview → Project OAuth Scopes** and consent screen. Check the launcher, Sheet configuration and logging, preset-calendar lookup, optional Notion calls, and optional streak trigger with the declared scopes. Keep test credentials, triggers, deployments, and recordings out of the public starter. Refresh the setup guide’s permissions screenshot and explanations when the scope list changes. Existing copies need the guide’s [permission-update steps](../Repo%20Docs/setup.md#authorize-your-copy); updating the shared starter does not update them.

## Prepare the shared shortcuts

Build [OpenHabits](../Repo%20Docs/shortcut-actions/OpenHabits.md) without the test flag. Confirm the starter menu contains the water group and work timer. Test on an unlocked phone, then verify no credentials or private app selections are embedded. Only share a release copy prepared for distribution. Keep personal signatures out of the repository.

Publish **Locked** and **Allowed** separately for app protection. Locked's cache call must send `fetch_new_cache` to OpenHabits. Verify compatibility before advertising an iOS version. The fourth shortcut is the optional [Toggle Timer Template](../Repo%20Docs/shortcut-actions/Toggle%20Timer%20Template.md). Set the first Text to `work` and confirm it toggles the same timer as the starter menu. Keep the [metric logger](../Repo%20Docs/shortcut-actions/Metric%28s%29%20Logger%20Template.md) as an example people can build themselves.

## Publish and verify

Share the Sheet view-only by link from its current owner account. Put the copy link and tested iCloud links in [Setup](../Repo%20Docs/setup.md), then update [Downloads](../Repo%20Docs/downloads.md).

Open the public Sheet signed out to check the owner identity. From another account, copy it and follow setup: authorize, deploy with a new secret, log both water metrics twice, and complete two work sessions. Verify app protection through both blocked and allowed outcomes, test both temporary unlock types, and test Calendar Alarms with OpenHabits as the refresh target. Approve permissions unlocked and test each published iOS version before replacing the placeholders.
