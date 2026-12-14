#!/bin/bash
# Synthetic only. No host bind mounts, user arguments, Docker socket or archive inputs.
set -euo pipefail
[[ $# == 0 ]] || { echo 'Real inputs prohibited' >&2; exit 2; }
cd "$(dirname "$0")/../../.."
image=supabase/postgres@sha256:e884cde9f5594ddb30ebec888bd236d128eaf9c9b48cc864d8fa3d27a6c6c6bc
case "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" in
  unix:///*) ;;
  *) echo 'Local Unix Docker context required' >&2; exit 2;;
esac
[[ -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} ]]
[[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") == linux/amd64 ]]
name="ie-synthetic-$$-$RANDOM"
id=$(docker create --pull never --platform linux/amd64 --network none --name "$name" \
  --read-only --tmpfs /lab:rw,nosuid,nodev,noexec,mode=1777,size=512m \
  --user postgres --cap-drop ALL --security-opt no-new-privileges --log-driver none \
  --pids-limit 96 --memory 1g --memory-swap 1g --entrypoint /bin/bash -i "$image" \
  -c 'set -eu; cd /lab; umask 077; tar xf -; exec /bin/bash scripts/tests/recovery/isolated.sh')
trap 'docker rm -fv "$id" >/dev/null' EXIT
trap 'exit 130' INT TERM HUP
COPYFILE_DISABLE=1 tar cf - scripts/tests/recovery/{lab.sh,isolated.sh,icu.sql,collation-inventory.sql,extensions.txt,baseline.sql,roles.sql,controls.sh,inventory.sql,net.sql} scripts/tests/run-bbs-history.sh \
  scripts/tests/fixtures/{supabase-minimal-bootstrap,bbs-member-baseline}.sql \
  supabase/sql/reference/buildspace_schema.sql \
  supabase/sql/migrations/{20261115d_privacy_presence_bbs,20261213_bbs_member_history}.sql |
  docker start -ai "$id"
# Qualification is deliberately blocked even if the container exits unexpectedly clean.
echo 'No approved real recovery path' >&2
exit 3
