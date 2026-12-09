#!/bin/bash
# Double-click to install the Email Studio on a Mac (no administrator password needed).
cd "$(dirname "$0")" || exit 1
./install.sh
status=$?
if [ $status -ne 0 ]; then
  echo
  read -r -p "Press Enter to close this window." _
fi
exit $status
