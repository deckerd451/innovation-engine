#!/bin/bash
set -euo pipefail
# Supervisor lives outside the test process. No bypass or caller-supplied command.
[[ $# == 0 && $PWD == /lab ]]
check_net() {
  awk 'NR>2 {if ($1!="lo:" || $2!=0 || $10!=0) exit 1} END {if(NR!=3)exit 1}' /proc/net/dev
  for view in tcp tcp6 udp udp6; do
    [[ $(wc -l < "/proc/net/$view") == 1 ]]
  done
}
check_net
timeout -k 10 180 /bin/bash scripts/tests/recovery/lab.sh
check_net
echo '{"decision":"NO-GO","synthetic":{"icu":"153.120","pg_net":"0.19.5","ip_bytes":0,"roles":35,"memberships":25,"settings":9,"history":147},"blocked":["source_equivalence","managed_access","key_continuity","services","intel_mac","capture_drift","owner_approval"]}'
exit 3
