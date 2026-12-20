#!/usr/bin/env bash
set -euo pipefail

# main ships stable versions only. Reject ambiguous and out-of-range inputs.
if ! [[ ${1:-} =~ ^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]]; then
  echo 'Expected stable major.minor.patch with minor and patch below 1000' >&2
  exit 1
fi
major=${BASH_REMATCH[1]}
minor=${BASH_REMATCH[2]}
patch=${BASH_REMATCH[3]}
if (( major > 2099 )); then
  echo 'Version exceeds the Android distribution range' >&2
  exit 1
fi
echo "$((1 + major * 1000000 + minor * 1000 + patch))"
