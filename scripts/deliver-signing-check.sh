#!/usr/bin/env bash
# 署名に要る物がそろっているかを、ビルドの前に見る。足りない物の名前を $DELIVER_MISSING へ「OS<TAB>名前」で足す。
#
# WHY: iOS の署名の物が無いと、Android だけが届いて片方が欠ける。1件目で止めず、足りない物を全部出す。
# 中身が正しいか（期限・パスワード）は ios の job の match が確かめる。配るのはその後なので、そこで落ちても何も配られない。
#
# usage: FAD_PLATFORM=android|ios|both TARGET=prod|stg MATCH_GIT_URL=... DELIVER_MISSING=... bash scripts/deliver-signing-check.sh
#   HAS_<secret の名前>=true|false: secret があるか（値は渡さない）
#   ALLOW_NEW_PROFILE=true: profile をこれから作る実行なので、無くてよい
set -euo pipefail
missing() { printf '%s\t%s\n' "$1" "$2" >> "$DELIVER_MISSING"; }
secrets() {
  local os="$1" name has
  shift
  for name in "$@"; do
    has="HAS_$name"
    [ "${!has:-}" = true ] || missing "$os" "GitHub の secret $name"
  done
}

if [ "$FAD_PLATFORM" != ios ]; then
  secrets android ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD
fi
[ "$FAD_PLATFORM" != android ] || exit 0

secrets ios ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8 MATCH_PASSWORD MATCH_SSH_KEY
id=$(node -p 'require("./app.json").expo.ios.bundleIdentifier')
[ "$TARGET" != stg ] || id="$id.stg"
repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
# 中は非公開なので、git の出力もファイルの一覧もログに出さない
if ! git clone -q --depth 1 --no-checkout --branch master "$MATCH_GIT_URL" "$repo" > /dev/null 2>&1; then
  missing ios "証明書リポジトリを読む権限（MATCH_SSH_KEY）"
  exit 0
fi
files=$(git -C "$repo" ls-tree -r --name-only HEAD)
grep -q '^certs/distribution/.*\.p12$' <<< "$files" || missing ios "配布用の証明書（Apple Distribution）"
if [ "${ALLOW_NEW_PROFILE:-}" != true ]; then
  grep -qxF "profiles/adhoc/AdHoc_$id.mobileprovision" <<< "$files" || missing ios "$id の AdHoc の profile"
fi
