#!/bin/zsh
# Sign local test copies only. The separate production shortcuts are untouched.
set -eu
umask 077
cd "${0:A:h}/.."
folder="$(mktemp -d "$PWD/.openhabits-test-XXXXXXXX")"
mkdir "$folder/source"
prepare_test_shortcut() {
    local name="$1"
    shift
    python3 -B tools/build_shortcut.py --test "$@" "$folder/source/$name.shortcut"
    /usr/bin/plutil -lint "$folder/source/$name.shortcut"
    /usr/bin/shortcuts sign --mode people-who-know-me \
        --input "$folder/source/$name.shortcut" --output "$folder/$name.shortcut"
}
echo "Apple validates the credential-free test shortcuts. Keep the signed files private."
echo "They include your contact information."
prepare_test_shortcut "OpenHabits Test"
prepare_test_shortcut "Toggle Timer Test" --timer-id work
echo "Choose Replace for OpenHabits Test if prompted. Keep its exact name."
echo "For the optional timer icon, double-click Toggle Timer Test in the Finder window."
echo "After sync, launch OpenHabits Test once on your iPhone before trying the timer."
/usr/bin/open -R "$folder/Toggle Timer Test.shortcut"
/usr/bin/open "$folder/OpenHabits Test.shortcut"
