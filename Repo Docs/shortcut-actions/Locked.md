# Locked

Start from the November 19, 2026 [Locked download](../setup.md). Keep your existing app-open automation, personal blocking sessions, calendar and alarm actions. If you use Jomo, select your session in its three Start Session actions and its Stop Session action here and in [Allowed](Allowed.md). You can omit those actions for a Home Screen redirect.

## Update an existing copy

1. For the task-block refresh, point the old **Update Lockout Cache** action at **OpenHabits** and retain `fetch_new_cache` as Text input.
2. In **Route is allow → If CalendarEnd has any value**, find the **End If** following **Run Calendar Alarm Engine**. Insert the following actions immediately after that End If, still inside **If CalendarEnd has any value**. This runs the optional step even without Calendar Alarms. With Calendar Alarms, the expiry event is scheduled first.
3. Keep the original **If Penalty is Yes** block for the original menu. Custom grants always return false for `penalty`.

| # | Action | Input and output |
| --- | --- | --- |
| 1 | Get Dictionary Value | `unlockShortcut` from OpenResult → UnlockShortcut |
| 2 | If | UnlockShortcut has any value |
| 3 | If | Names of InstalledShortcuts contains UnlockShortcut |
| 4 | Get Dictionary Value | `unlockInput` from OpenResult → UnlockInput |
| 5 | If | UnlockInput has any value |
| 6 | Run Shortcut | UnlockShortcut with UnlockInput as Text. This calls OpenHabits with a metric batch. |
| 7 | Otherwise | Alternate path for step 5 |
| 8 | Run Shortcut | UnlockShortcut with input cleared. This runs a named shortcut. |
| 9 | End If | Ends step 5 |
| 10 | Otherwise | Alternate path for step 3 |
| 11 | Show Notification | Missing unlock shortcut [UnlockShortcut] |
| 12 | End If | Ends step 3 |
| 13 | End If | Ends step 2 |

Use the original **OpenResult** magic variable from the first Scriptable call. Select the **Name** property of the existing **InstalledShortcuts** list in step 3. Keep the shortcut name dynamic in steps 6 and 8. An existing active session supplies no CalendarEnd, so opening another protected app skips both the alarm and this step.

## Full action flow

Arrows label magic-variable outputs. All Run Script actions use Run in App: Off.
The ending calendar alarm uses `calendarEnd` directly, with zero offset; do not
subtract another minute in the event notes or native actions.

```text
AUTOMATION
    When Instagram, Facebook, Chrome, TikTok, Safari, or YouTube is opened
        Run Locked
TEXT: app_open
LIST
    Item 1: Text
    Item 2: Shortcut Input
RUN SCRIPT: OpenHabits Runtime
    Parameter: List
    -> OpenResultRaw
GET DICTIONARY FROM INPUT: OpenResultRaw
    -> OpenResult
GET DICTIONARY VALUE: route from OpenResult
    -> Route
IF Route is evaluate
    FIND CALENDAR EVENTS
        Start Date is Today
        Calendar is App Lockout Settings
        Is All Day is true
        Limit: 1
    GET DETAILS OF CALENDAR EVENTS: Title
        -> PresetTitle
    TEXT: evaluator_input
    LIST
        Item 1: Text
        Item 2: OpenResult
        Item 3: PresetTitle
    RUN SCRIPT: OpenHabits Runtime
        Parameter: List
        Output Type: Text
        -> EvaluatorInputJSON (Text)
    RUN SCRIPT: lockouts
        Parameter: EvaluatorInputJSON
        -> EvaluationRaw
    GET DICTIONARY FROM INPUT: EvaluationRaw
        -> Evaluation
    GET DICTIONARY VALUE: status from Evaluation
        -> Status
    IF Status is blocked
        GET DICTIONARY VALUE: block from Evaluation
            -> Block
        GET DICTIONARY VALUE: message from Block
            -> BlockMessage
        GET DICTIONARY VALUE: type from Block
            -> BlockType
        IF Shortcut Input is not task_block
            COMMENT: Optional — start a blocking session in the blocking app of your choice.
            JOMO: START SESSION (your blocking session, if used)
            PAUSE MEDIA
            GET DICTIONARY VALUE: shortcut from Evaluation
                -> BlockShortcut
            GET DICTIONARY VALUE: name from BlockShortcut
                -> ShortcutName
            IF ShortcutName is not [blank]
                GET DICTIONARY VALUE: input from BlockShortcut
                    -> BlockShortcutInput
                RUN SHORTCUT: ShortcutName
                    Input: BlockShortcutInput
            OTHERWISE
                GO TO HOME SCREEN
            END IF
            SHOW NOTIFICATION: BlockMessage
            IF BlockType is task_block
                TEXT: fetch_new_cache
                RUN SHORTCUT: OpenHabits
                    Input: Text
                TEXT: task_block
                RUN SHORTCUT: Locked
                    Input: Text
            END IF
        OTHERWISE
            IF BlockType is not task_block
                SHOW NOTIFICATION: BlockMessage
            END IF
        END IF
        STOP THIS SHORTCUT
    OTHERWISE
        IF Status is allowed
            GET DICTIONARY VALUE: ui from Evaluation
                -> UI
            GET DICTIONARY VALUE: message from UI
                -> AllowedMessage
            IF AllowedMessage is not [blank]
                TEXT: [AllowedMessage]
            OTHERWISE
                TEXT: Apps are allowed.
            END IF
            RUN SHORTCUT: Allowed
                Input: If Result
            STOP THIS SHORTCUT
        OTHERWISE
            COMMENT: Optional — start a blocking session in the blocking app of your choice.
            JOMO: START SESSION (your blocking session, if used)
            PAUSE MEDIA
            GO TO HOME SCREEN
            SHOW NOTIFICATION: OpenHabits: lockout evaluation failed.
            STOP THIS SHORTCUT
        END IF
    END IF
OTHERWISE
    IF Route is allow
        COMMENT: Optional — stop the blocking session in the blocking app of your choice.
        JOMO: STOP SESSION (your blocking session, if used)
        GET DICTIONARY VALUE: calendarEnd from OpenResult
            -> CalendarEnd
        IF CalendarEnd has any value
            GET SHORTCUTS: All Shortcuts
                -> InstalledShortcuts
            GET DICTIONARY VALUE: penalty from OpenResult
                -> Penalty
            IF Penalty is Yes (Boolean)
                IF InstalledShortcuts contains Log Screen Time Lock Off
                    RUN SHORTCUT: Log Screen Time Lock Off
                        Input: None
                END IF
            END IF
            IF InstalledShortcuts contains Calendar Alarm Engine
                GET DATES FROM INPUT: CalendarEnd
                    -> UnlockEnd
                CURRENT DATE
                    -> EventStart
                ADD NEW EVENT
                    Title: Apps Unlocked
                    Start Date: EventStart
                    End Date: UnlockEnd
                    Calendar: App Lockout Settings
                    All Day: Off
                    Alert: None
                    Show Compose Sheet: Off
                    Notes:
                        [
                          {
                            "alarmName": "Apps Unlocked Ends",
                            "status": "ON",
                            "reference": "end",
                            "offsetMin": 0,
                            "silenceAlarm": true,
                            "shortcutsOnTrigger": [
                              {
                                "name": "Calendar Alarms Actions",
                                "input": [
                                  "{\"action\":\"open\",\"operation\":\"home_screen\"}"
                                ]
                              }
                            ]
                          }
                        ]
                RUN SHORTCUT: Calendar Alarm Engine
                    Input: None
            END IF
            GET DICTIONARY VALUE: unlockShortcut from OpenResult
                -> UnlockShortcut
            IF UnlockShortcut has any value
                IF InstalledShortcuts [Names] contains UnlockShortcut
                    GET DICTIONARY VALUE: unlockInput from OpenResult
                        -> UnlockInput
                    IF UnlockInput has any value
                        RUN SHORTCUT: UnlockShortcut
                            Input: UnlockInput (Text)
                    OTHERWISE
                        RUN SHORTCUT: UnlockShortcut
                            Input: None
                    END IF
                OTHERWISE
                    SHOW NOTIFICATION: Missing unlock shortcut [UnlockShortcut]
                END IF
            END IF
        END IF
    OTHERWISE
        COMMENT: Optional — start a blocking session in the blocking app of your choice.
        JOMO: START SESSION (your blocking session, if used)
        PAUSE MEDIA
        GO TO HOME SCREEN
    END IF
    GET DICTIONARY VALUE: notification from OpenResult
    SHOW NOTIFICATION: Dictionary Value
    STOP THIS SHORTCUT
END IF
```
