"""Build the unsigned Apple Shortcuts source locally. No imports or live data."""
import argparse
import json
import plistlib
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTABLE = dict(AppIntentIdentifier="UnifiedRunScriptIntent",
                  BundleIdentifier="dk.simonbs.Scriptable",
                  Name="Scriptable", TeamIdentifier="8NQFWJHC63")


def bundle(name):
    runtime = (ROOT / "OpenHabits Runtime.js").read_text()
    logger = (ROOT / "OpenHabits Logger.js").read_text()
    runtime = runtime.replace('const LOGGER_SCRIPT = "OpenHabits Logger";',
                              f'const LOGGER_SCRIPT = "{name} Logger";')
    logger = logger.replace("const LAUNCHER = 'OpenHabits';", f"const LAUNCHER = '{name}';")
    if name == "OpenHabits Test":
        for filename in ("timerStates", "loggerTimers"):
            runtime = runtime.replace(filename + ".json", filename + "Test.json")
            logger = logger.replace(filename + ".json", filename + "Test.json")
    scripts = {name + " Runtime.js": runtime, name + " Logger.js": logger}
    if name == "OpenHabits":
        scripts["lockouts.js"] = (ROOT / "lockouts.js").read_text()
    installer = (ROOT / "Inline Scriptable/OpenHabits Bootstrap.js").read_text()
    return installer.replace("/* OPENHABITS_BUNDLE */ null", json.dumps(scripts))


def token(ref, kind=None):
    if not isinstance(ref, dict):
        ref = {"Type": "Variable", "VariableName": ref}
    if kind:
        ref = dict(ref, Aggrandizements=ref.get("Aggrandizements", []) + [
            {"Type": "WFCoercionVariableAggrandizement", "CoercionItemClass": "WF" + kind + "ContentItem"}])
    return ref


def attachment(ref, kind=None):
    return {"WFSerializationType": "WFTextTokenAttachment", "Value": token(ref, kind)}


def inline(ref, kind=None, prefix=""):
    return {"WFSerializationType": "WFTextTokenString", "Value": {
        "string": prefix + "\ufffc",
        "attachmentsByRange": {"{%d, 1}" % len(prefix): token(ref, kind)}}}


def fields(items):
    def text(value):
        return {"WFSerializationType": "WFTextTokenString", "Value": {"string": value}}
    return {"WFSerializationType": "WFDictionaryFieldValue", "Value": {"WFDictionaryFieldValueItems": [
        {"WFItemType": 0, "WFKey": text(k), "WFValue": text(v) if isinstance(v, str) else inline(v, "String")}
        for k, v in items.items()]}}


def workflow(test=False, timer_id=None, allowed=False, locked=False):
    name = "OpenHabits Test" if test else "OpenHabits"
    workflow_name = name if timer_id is None else "Toggle Timer Template" + (" Test" if test else "")
    if allowed or locked:
        if test or timer_id is not None or (allowed and locked):
            raise ValueError("Build Locked or Allowed separately for the installed OpenHabits Runtime")
        workflow_name = "Allowed" if allowed else "Locked"
    actions = []
    groups = []

    def uid(label):
        return str(uuid.uuid5(uuid.NAMESPACE_URL, workflow_name + "/" + str(len(actions)) + "/" + label)).upper()

    def add(action, output="", **kwargs):
        ident = "is.workflow.actions." + action if not action.startswith("dk.") else action
        params = dict(kwargs, UUID=uid(action))
        if output:
            params["CustomOutputName"] = output
        actions.append({"WFWorkflowActionIdentifier": ident, "WFWorkflowActionParameters": params})
        return dict(Type="ActionOutput", OutputName=output, OutputUUID=params["UUID"])

    def setvar(key, value):
        add("setvariable", WFVariableName=key, WFInput=attachment(value))

    def value(field, source="State", label=None):
        return add("getvalueforkey", label or field, WFInput=attachment(source), WFDictionaryKey=field)

    def when(ref, condition=4, text=None):
        group = uid("if")
        groups.append(group)
        params = dict(WFControlFlowMode=0, GroupingIdentifier=group, WFCondition=condition)
        kind = "Boolean" if condition == 4 and text is None else "String"
        params["WFInput"] = {"Type": "Variable", "Variable": attachment(ref, kind)}
        if text is not None:
            params["WFConditionalActionString"] = text
        add("conditional", **params)

    def otherwise():
        add("conditional", WFControlFlowMode=1, GroupingIdentifier=groups[-1])

    def end():
        return add("conditional", WFControlFlowMode=2, GroupingIdentifier=groups.pop())

    def run(label, request=None, script=None):
        params = dict(AppIntentDescriptor=SCRIPTABLE, OpenWhenRun=False, ShowWhenRun=False)
        if request is None:
            params.update(source="javaScript", javaScript=bundle(name))
        else:
            runtime = script or name + " Runtime"
            params.update(inputType="json", json=inline(request), text=attachment(request),
                          savedScript={"identifier": runtime, "symbol": {"systemName": "curlybraces"},
                                       "title": {"key": runtime}})
        result = add("dk.simonbs.Scriptable.UnifiedRunScriptIntent", label + "Raw", **params)
        return add("detect.dictionary", label, WFInput=attachment(result))

    def post(stage):
        url = value("url", label=stage + "URL")
        body = value(stage + "Body")
        reply = add("downloadurl", stage + "Reply", WFURL=inline(url), WFHTTPMethod="POST",
                    WFHTTPBodyType="File", WFHTTPHeaders=fields({"Content-Type": "application/json"}),
                    WFRequestVariable=attachment(body))
        if stage != "notion":
            raw = add("gettext", stage + "Text", WFTextActionText=inline(reply, "String"))
            context = value("context", label=stage + "Context")
            req = add("dictionary", stage + "Request", WFItems=fields(
                dict(op=stage + "_response", context=context, response=raw)))
            setvar("State", run(stage + "Result", req))

    def finish():
        assert not groups
        return dict(WFWorkflowActions=actions, WFWorkflowClientVersion="4610",
                    WFWorkflowHasOutputFallback=False, WFWorkflowHasShortcutInputVariables=True,
                    WFWorkflowMinimumClientVersion=3010, WFWorkflowMinimumClientVersionString="3010",
                    WFQuickActionSurfaces=[], WFWorkflowTypes=["WFWorkflowTypeShowInSearch"],
                    WFWorkflowInputContentItemClasses=["WFStringContentItem", "WFDictionaryContentItem"] +
                    (["WFAppContentItem"] if locked else []),
                    WFWorkflowOutputContentItemClasses=["WFDictionaryContentItem"],
                    WFWorkflowIcon=dict(WFWorkflowIconGlyphNumber=59649, WFWorkflowIconStartColor=463140863))

    def text(label, content):
        return add("gettext", label, WFTextActionText=content)

    def installed_names():
        names = add("getmyworkflows", "InstalledShortcuts")
        names["Aggrandizements"] = [dict(PropertyName="Name", Type="WFPropertyVariableAggrandizement")]
        return names

    def exact_name(names, shortcut):
        # Similar names (e.g. a separate test copy) must not opt a user in.
        # Shortcuts backfills an absent "text" with the previous action, even
        # when WFInput is present. Both matches must read the original list.
        return add("text.match", shortcut.replace(" ", "") + "Match", WFInput=attachment(names, "String"),
                   text=inline(names, "String"), WFMatchTextPattern="(?m)^" + shortcut + "$")

    def call(target, payload=None):
        if isinstance(target, str):
            target = text(target.replace(" ", "") + "Name", target)
        # Without an explicit input Shortcuts can pass the target's own name.
        data = attachment(add("nothing", "NoInput")) if payload is None else attachment(payload, "String")
        add("runworkflow", WFWorkflowName=attachment(target, "String"), WFWorkflow=attachment(target, "String"),
            WFShowWorkflow=False, WFInput=data)

    def blocker(found, command):
        when(found, 100)
        call("OpenHabits Blocker", text("BlockerCommand", command))
        end()

    def notify(message):
        add("notification", WFNotificationActionBody=message, WFNotificationActionSound=False)

    if locked:
        raw = text("InputText", inline({"Type": "ExtensionInput"}, "String"))
        names = installed_names()
        helper = exact_name(names, "OpenHabits Blocker")
        engine = exact_name(names, "Calendar Alarm Engine")
        when(engine, 100)
        text("WithExpiry", "1")
        otherwise()
        text("WithoutExpiry", "0")
        expiry = dict(end(), OutputName="If Result")
        request = add("dictionary", "OpenRequest", WFItems=fields(
            dict(op="app_open_v2", input=raw, expiry=expiry)))
        opened = run("OpenResult", request)
        route = value("route", opened, "Route")

        when(route, 4, "evaluate")
        evaluation = run("Evaluation", value("evaluatorInput", opened, "EvaluatorInputJSON"), "lockouts")
        status = value("status", evaluation, "Status")
        when(status, 4, "blocked")
        block = value("block", evaluation, "Block")
        message = value("message", block, "BlockMessage")
        kind = value("type", block, "BlockType")
        when(raw, 5, "task_block")
        blocker(helper, "block")
        add("pausemusic", WFPlayPauseBehavior="Pause")
        redirect = value("shortcut", evaluation, "BlockShortcut")
        target = value("name", redirect, "ShortcutName")
        when(target, 5, "")
        call(target, value("input", redirect, "BlockShortcutInput"))
        otherwise()
        add("returntohomescreen")
        end()
        notify(inline(message, "String"))
        when(kind, 4, "task_block")
        call("OpenHabits", text("Refresh", "fetch_new_cache"))
        call("Locked", text("Retry", "task_block"))
        end()
        otherwise()
        when(kind, 5, "task_block")
        notify(inline(message, "String"))
        end()
        end()
        add("exit")
        end()
        when(status, 4, "allowed")
        notice = value("message", value("ui", evaluation, "UI"), "AllowedMessage")
        when(notice, 5, "")
        text("Message", inline(notice, "String"))
        otherwise()
        text("DefaultMessage", "Apps are allowed.")
        end_message = dict(end(), OutputName="If Result")
        call("Allowed", end_message)
        add("exit")
        end()
        # A missing or malformed evaluator response cannot grant access.
        blocker(helper, "block")
        add("pausemusic", WFPlayPauseBehavior="Pause")
        add("returntohomescreen")
        notify("OpenHabits: lockout evaluation failed.")
        add("exit")
        end()

        when(route, 4, "allow")
        blocker(helper, "allow")
        when(value("calendarEnd", opened, "CalendarEnd"), 100)
        when(value("penalty", opened, "Penalty"))
        when(names, 99, "Log Screen Time Lock Off")
        call("Log Screen Time Lock Off")
        end()
        end()
        when(value("runEngine", opened, "RunEngine"))
        call("Calendar Alarm Engine")
        end()
        target = value("unlockShortcut", opened, "UnlockShortcut")
        when(target, 100)
        when(names, 99, inline(target, "String"))
        payload = value("unlockInput", opened, "UnlockInput")
        when(payload, 100)
        call(target, payload)
        otherwise()
        call(target)
        end()
        otherwise()
        notify(inline(target, "String", "Missing unlock shortcut: "))
        end()
        end()
        end()
        otherwise()
        blocker(helper, "block")
        add("pausemusic", WFPlayPauseBehavior="Pause")
        add("returntohomescreen")
        end()
        notify(inline(value("notification", opened, "OpenNotification"), "String"))
        add("exit")
        return finish()

    if allowed:
        raw = add("gettext", "InputText", WFTextActionText=inline({"Type": "ExtensionInput"}, "String"))
        when(raw, 5, "")
        names = installed_names()
        blocker(exact_name(names, "OpenHabits Blocker"), "allow")
        add("notification", WFNotificationActionBody=inline(raw, "String"), WFNotificationActionSound=False)
        timer_name = add("gettext", "TimerName", WFTextActionText="Start Screen Time Timer")
        when(names, 99, inline(timer_name, "String"))
        call(timer_name)
        end()
        add("exit")
        end()
        query = add("dictionary", "MenuRequest", WFItems=fields(dict(op="unlock_menu", includeDismiss="1")))
        menu = run("Menu", query)
        notice = value("notification", menu, "Unavailable")
        when(notice, 5, "")
        add("notification", WFNotificationActionBody=inline(notice, "String"), WFNotificationActionSound=False)
        add("exit")
        end()
        prompt = value("prompt", menu, "Prompt")
        options = value("choices", menu, "Choices")
        choice = add("choosefromlist", "Choice", WFInput=attachment(options),
                     WFChooseFromListActionPrompt=inline(prompt, "String"), WFChooseFromListActionSelectMultiple=False)
        when(choice, 5, "")
        when(choice, 5, "Dismiss")
        begin = add("dictionary", "UnlockRequest", WFItems=fields(dict(op="begin_unlock", choice=choice)))
        result = run("Unlock", begin)
        notice = value("notification", result, "Notice")
        add("notification", WFNotificationActionBody=inline(notice, "String"), WFNotificationActionSound=False)
        end()
        end()
        return finish()

    if timer_id is not None:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", timer_id):
            raise ValueError("Choose a valid timer menu item ID")
        # The user only edits the first Text action. Never interpolate raw
        # Shortcut Input into a JSON string or use it as the target name.
        item = add("gettext", "TimerMenuID", WFTextActionText=timer_id)
        receiver = add("gettext", "Receiver", WFTextActionText=name)
        command = add("gettext", "TimerInput", WFTextActionText=inline({"Type": "ExtensionInput"}, "String"))
        setvar("Command", add("gettext", "DefaultCommand", WFTextActionText="toggle"))
        when(command, 5, "")
        setvar("Command", command)
        end()
        payload = add("dictionary", "TimerRequest", WFItems=fields(
            dict(action="timer", id=item, command=token("Command"))))
        result = add("runworkflow", "TimerResult", WFInput=attachment(payload, "String"), WFShowWorkflow=False,
                     WFWorkflow=attachment(receiver), WFWorkflowName=attachment(receiver))
        add("output", WFOutput=inline(result, "Dictionary"))
        return finish()

    # Only a manual launch or the explicit settings command enters setup.
    incoming = {"Type": "ExtensionInput"}
    raw = add("gettext", "InputText", WFTextActionText=inline(incoming, "String"))
    setvar("Request", add("dictionary", "InitialRequest", WFItems=fields({"op": "begin", "input": raw})))
    prefixed = add("gettext", "SetupCheck", WFTextActionText=inline(raw, "String", "v1:"))
    matched = add("text.match", "ManualOrSettings", WFInput=attachment(prefixed),
                  WFMatchTextPattern=r'^v1:\s*(?:\{\s*"action"\s*:\s*"settings"\s*\})?\s*$')
    when(matched, 100)
    boot = run("Bootstrap")
    needed = value("needsSetup", boot)
    # Avoid a multiple-condition predicate, which serializes differently by OS.
    setup = add("gettext", "SetupFlag", WFTextActionText="skip")
    setvar("Setup", setup)
    when(needed)
    setvar("Setup", prefixed)
    end()
    when(prefixed, 5, "v1:")
    setvar("Setup", prefixed)
    end()
    when("Setup", 5, "skip")
    default_id = value("webAppId", boot, "CurrentID")
    web_id = add("ask", "WebAppID", WFInputType="Text", WFAskActionPrompt="OpenHabits Web App ID",
                 WFAskActionDefaultAnswer=inline(default_id, "String"))
    secret = add("ask", "Secret", WFInputType="Text",
                 WFAskActionPrompt="OpenHabits secret. Leave blank to keep it for this deployment.")
    setvar("Request", add("dictionary", "SetupRequest", WFItems=fields(
        dict(op="configure", webAppId=web_id, secret=secret))))
    end()
    end()

    setvar("State", run("Prepared", "Request"))
    when(value("vibrate"))
    add("vibrate")
    end()
    route = value("route")
    when(route, text="menu")
    add("openurl", WFInput=inline(value("menuURL"), "String"))
    add("exit")
    end()
    hook = value("timerHook")
    when(hook, 5, "")
    available = add("getmyworkflows", "HookShortcuts")
    available["Aggrandizements"] = [dict(PropertyName="Name", Type="WFPropertyVariableAggrandizement")]
    when(available, 99, inline(hook, "String"))
    details = value("timerInput")
    add("runworkflow", WFInput=attachment(details, "String"), WFShowWorkflow=False,
        WFWorkflow=attachment(hook), WFWorkflowName=attachment(hook))
    add("conditional", WFControlFlowMode=1, GroupingIdentifier=groups[-1])
    add("notification", WFNotificationActionBody=inline(hook, "String", "Missing timer shortcut: "),
        WFNotificationActionSound=False)
    end()
    end()
    when(route, text="record")
    post("record")
    end()
    when(value("needsSnapshot"))
    post("snapshot")
    end()

    when(value("runCalendarCleanup"))
    shortcuts = add("getmyworkflows", "Installed")
    shortcuts["Aggrandizements"] = [dict(PropertyName="Name", Type="WFPropertyVariableAggrandizement")]
    engine = add("gettext", "EngineName", WFTextActionText="Calendar Alarm Engine")
    when(shortcuts, 99, inline(engine, "String"))
    record = value("recordResponse")
    add("runworkflow", WFInput=attachment(record, "Dictionary"), WFShowWorkflow=False,
        WFWorkflow=attachment(engine), WFWorkflowName=attachment(engine))
    end()
    end()
    notice = add("gettext", "Notice", WFTextActionText=inline(value("notification"), "String"))
    when(notice, 5, "")
    add("notification", WFNotificationActionBody=inline(notice), WFNotificationActionSound=False)
    end()
    when(value("updateNotion"))
    post("notion")
    end()
    add("output", WFOutput=inline(value("result"), "Dictionary"))
    return finish()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path, help="Unsigned source .shortcut file")
    parser.add_argument("--test", action="store_true", help="Use a separate test launcher and scripts")
    parser.add_argument("--timer-id", help="Build the optional Toggle Timer Template for this menu item ID")
    parser.add_argument("--allowed", action="store_true", help="Build the optional Allowed shortcut")
    parser.add_argument("--locked", action="store_true", help="Build the optional Locked shortcut")
    args = parser.parse_args()
    result = workflow(args.test, args.timer_id, args.allowed, args.locked)
    args.output.write_bytes(plistlib.dumps(result, fmt=plistlib.FMT_BINARY))
    print(f'Built {len(result["WFWorkflowActions"])} action records in {args.output}')
