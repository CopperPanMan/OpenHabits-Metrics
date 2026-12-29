# OpenHabits Blocker

This optional personal shortcut lets a blocking app follow access decisions on iPhone. Skip it for the built-in Home Screen redirect. Keep this helper private when sharing the three main shortcuts.

Create a shortcut named exactly **OpenHabits Blocker**. Choose the same blocking session in both app actions. For example, use Jomo’s Start Session and Stop Session actions with your own session. Keep prompts off where the app allows it. The helper takes Text input and needs no output.

| # | Action | Configuration |
| --- | --- | --- |
| 1 | Text | Shortcut Input as Text → Command |
| 2 | If | Command is `block` |
| 3 | Start Session | Start your blocking session |
| 4 | End If | For step 2 |
| 5 | If | Command is `allow` |
| 6 | Stop Session | Stop the same session |
| 7 | End If | For step 5 |

A missing or unknown command should do nothing. Avoid calling Locked or Allowed from the helper. A decision can repeat when you reopen an app, so use explicit start and stop commands instead of a toggle.

**Locked** sends `block` on a denied opening, an early return or an evaluation error. A task refresh skips the original block effects on the retry. **Allowed** sends `allow` for ordinary access. **Locked** sends it directly during a temporary session. Opening the chooser, choosing Dismiss or requesting an unlock sends neither command.

Use **On-Block Output** for a particular rule’s redirect and **On unlock** for a one-time grant action. Neither is needed to connect this helper.

Test on a single app with your phone unlocked. Confirm that a denial starts the session, a successful opening stops it, and Dismiss leaves it unchanged. Without the helper, normal rules and temporary unlocks still work.
