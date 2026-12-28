#!/bin/zsh
# Build a second, privately signed shortcut from this checkout without changing the production shortcut.
set -eu
umask 077
cd "${0:A:h}/.."
folder="$(mktemp -d "$PWD/.openhabits-test-XXXXXXXX")"
mkdir "$folder/source"
name='OpenHabits Test.shortcut'
python3 -B tools/build_shortcut.py --test "$folder/source/$name"
/usr/bin/plutil -lint "$folder/source/$name"
echo "Signing a credential-free shortcut with Apple for personal use."
echo "Keep the signed file private. It includes your contact information."
/usr/bin/shortcuts sign --mode people-who-know-me --input "$folder/source/$name" --output "$folder/$name"
echo "Choose Add Shortcut in Shortcuts, then run OpenHabits Test on your iPhone."
/usr/bin/open "$folder/$name"
