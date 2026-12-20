#!/usr/bin/env bash
# Manual recovery only. Run from a clean checkout of the published tag.
set -euo pipefail
cd "$(dirname "$0")/../../.."
version=${1:?Supply the existing release version}
scripts=apps/android/scripts
"$scripts/version-code.sh" "$version" >/dev/null
tag="v$version"
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
head=$(git rev-parse HEAD)
[[ $(git rev-parse "$tag^{commit}") == "$head" ]]
[[ $(gh api "repos/$repo/commits/$tag" --jq .sha) == "$head" ]]
[[ $(git log -1 --format=%s) == "chore(release): $version [skip ci]" ]]
git diff --quiet HEAD
node scripts/pin-compose.mjs "$version"
"$scripts/verify-apk.sh" "$version"
files=(dist-release/compose.yml docs/openapi.json dist-release/OpenKeep-Android.apk dist-release/OpenKeep-Android.apk.sha256)
# A failed publish can leave a draft or just the tag. Never guess on network errors.
releases=$(gh release list -R "$repo" --json tagName -L 1000)
matches=$(jq --arg tag "$tag" '[.[] | select(.tagName == $tag)] | length' <<< "$releases")
if (( matches == 0 )); then
  git log -1 --format=%b | gh release create "$tag" -R "$repo" --verify-tag --draft --title "$tag" --notes-file -
elif (( matches != 1 )); then
  echo "Ambiguous release for $tag" >&2
  exit 1
fi

# Preserve existing assets and notes. Never overwrite a file with different bytes.
check_assets() {
  local metadata file name sha digest
  metadata=$(gh release view "$tag" -R "$repo" --json assets,isDraft)
  draft=$(jq -r .isDraft <<< "$metadata")
  missing=()
  for file in "${files[@]}"; do
    name=${file##*/}
    sha=$(sha256sum "$file")
    digest=$(jq -r --arg name "$name" '.assets[] | select(.name == $name) | .digest' <<< "$metadata")
    if [[ -z "$digest" ]]; then
      missing+=("$file")
    elif [[ "$digest" != "sha256:${sha%% *}" ]]; then
      echo "Unexpected digest for $name. Recover the exact original files before continuing." >&2
      exit 1
    fi
  done
}
check_assets
if (( ${#missing[@]} )); then
  gh release upload "$tag" -R "$repo" "${missing[@]}"
  check_assets
  (( ${#missing[@]} == 0 ))
fi
if [[ "$draft" == true ]]; then
  gh release edit "$tag" -R "$repo" --draft=false
fi
echo "Verified release assets on $tag"
