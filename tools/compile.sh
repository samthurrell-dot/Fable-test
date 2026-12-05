#!/bin/sh
# tools/compile.sh <shaders module path from tools/> <NAME,NAME>  - times each program in headless Edge
OUT=${OUT:-.}; rm -f "$OUT/compile.txt" "$OUT/compile.log"
# close any headless Edge left from an earlier run (only ones using this test profile)
powershell -NoProfile -c "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | ? { \$_.CommandLine -like '*edgeprof*' } | % { Stop-Process -Id \$_.ProcessId -Force -EA SilentlyContinue }" >/dev/null 2>&1
rm -rf "$OUT/edgeprof/Default/Cache" "$OUT/edgeprof/Default/Code Cache"   # never test old files
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
"$EDGE" --headless=new --use-angle=d3d11 --ignore-gpu-blocklist --user-data-dir="$OUT/edgeprof" "http://localhost:8613/tools/compile-test.html?post=compile&m=$1&p=$2" >/dev/null 2>&1 &
PID=$!; i=0; while [ $i -lt ${WAIT:-200} ]; do [ -f "$OUT/compile.txt" ] && break; sleep 1; i=$((i+1)); done
kill $PID 2>/dev/null
powershell -NoProfile -c "Get-CimInstance Win32_Process -Filter \"name='msedge.exe'\" | ? { \$_.CommandLine -like '*edgeprof*' } | % { Stop-Process -Id \$_.ProcessId -Force -EA SilentlyContinue }" >/dev/null 2>&1; cat "$OUT/compile.txt" 2>/dev/null || cat "$OUT/compile.log" 2>/dev/null; echo " (after ${i}s)"
