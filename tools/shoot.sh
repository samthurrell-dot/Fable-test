#!/bin/sh
# tools/shoot.sh <name> <capture query> [seconds]  - runs headless Edge on the real GPU until the
# picture <name>.png (or <name>.txt on error) arrives in $OUT, then stops it.
OUT=${OUT:-.}; NAME=$1; Q=$2; WAIT=${3:-150}
rm -f "$OUT/$NAME.png" "$OUT/$NAME.txt"
# close any headless Edge left from an earlier run (only ones using this test profile)
powershell -NoProfile -c "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | ? { \$_.CommandLine -like '*edgeprof*' } | % { Stop-Process -Id \$_.ProcessId -Force -EA SilentlyContinue }" >/dev/null 2>&1
rm -rf "$OUT/edgeprof/Default/Cache" "$OUT/edgeprof/Default/Code Cache"   # never test old files
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
"$EDGE" --headless=new --use-angle=d3d11 --ignore-gpu-blocklist --user-data-dir="$OUT/edgeprof" --window-size=${SIZE:-960,540} "http://localhost:8613/tools/capture.html?name=$NAME&$Q" >/dev/null 2>&1 &
PID=$!
i=0; while [ $i -lt $WAIT ]; do [ -f "$OUT/$NAME.png" ] || [ -f "$OUT/$NAME.txt" ] && break; sleep 1; i=$((i+1)); done
kill $PID 2>/dev/null
powershell -NoProfile -c "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | ? { \$_.CommandLine -like '*edgeprof*' } | % { Stop-Process -Id \$_.ProcessId -Force -EA SilentlyContinue }" >/dev/null 2>&1
ls -la "$OUT/$NAME".* 2>/dev/null; [ -f "$OUT/$NAME.txt" ] && cat "$OUT/$NAME.txt"; echo "after ${i}s"
