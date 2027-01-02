#!/usr/bin/env bash
# FAD の端末の一覧を読み、覚えるための鍵付きハッシュを作る。ios-device-sync.yml と deliver.yml が同じ物を使う。
#
# WHY: 覚えたハッシュと、端末の確認が作るハッシュが同じ作り方でないと、新しい端末が無くても iOS だけを配り直す。
# 名前と並び順は端末が増えなくても変わるので、ID だけを並べ替えて使う。
#
# usage:
#   fad-devices.sh list FILE      一覧を FILE へ書く（FAD_ACCESS_TOKEN・FAD_PROJECT_NUMBER）
#   fad-devices.sh digest FILE    ハッシュを出す（ASC_KEY_P8）
#   fad-devices.sh delivered IPA  今の一覧が全部 IPA に入っていれば、$GITHUB_OUTPUT に digest= を出す
#     入っていない端末があれば出さない。覚えないので、次の端末の確認が配る
# ログには端末の中身を出さない
set -euo pipefail

list() {
  printf 'Device ID\tDevice Name\tDevice Platform\n' > "$1"
  # testers の一覧（v1）に端末は載らない。UDID を返すのはこの窓口だけ
  # jq の型の誤りの文は入力の値を引くので、stderr は捨てて決まった文を出す
  if ! curl -fsS -H "Authorization: Bearer $FAD_ACCESS_TOKEN" \
    "https://firebaseappdistribution.googleapis.com/v1alpha/projects/$FAD_PROJECT_NUMBER/testers:udids" \
    | jq -r '.testerUdids[]? | select(.udid) | [.udid, (.name // "ios"), (.platform // "ios")] | @tsv' 2>/dev/null >> "$1"; then
    echo "::error::FAD の端末の一覧を読めない" >&2
    exit 1
  fi
}

ids() {
  tail -n +2 "$1" | cut -f1 | tr '[:lower:]' '[:upper:]' | grep '[^[:space:]]' | LC_ALL=C sort -u || true
}

digest() {
  ids "$1" | python3 -c 'import hashlib, hmac, os, sys
key = os.environ.get("ASC_KEY_P8") or sys.exit("ASC_KEY_P8 is empty")
print(hmac.new(key.encode(), b"fad-devices-v2\n" + sys.stdin.buffer.read(), hashlib.sha256).hexdigest())'
}

delivered() {
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  list "$dir/fad.tsv"
  ids "$dir/fad.tsv" > "$dir/fad"
  [ -s "$dir/fad" ] || return 0
  unzip -p "$1" 'Payload/*.app/embedded.mobileprovision' > "$dir/profile"
  security cms -D -i "$dir/profile" > "$dir/plist"
  python3 -c 'import plistlib, sys
for x in plistlib.load(open(sys.argv[1], "rb"))["ProvisionedDevices"]: print(x.upper())' "$dir/plist" | LC_ALL=C sort -u > "$dir/ipa"
  if [ -n "$(LC_ALL=C comm -23 "$dir/fad" "$dir/ipa")" ]; then
    echo "- iOS: 端末の一覧は覚えていない。次の端末の確認がもう一度 iOS を配る" >> "$GITHUB_STEP_SUMMARY"
    return 0
  fi
  value=$(digest "$dir/fad.tsv")
  echo "digest=$value" >> "$GITHUB_OUTPUT"
}

case "${1:-}" in
  list | digest | delivered) "$1" "$2" ;;
  *) echo "usage: fad-devices.sh list|digest|delivered FILE" >&2; exit 2 ;;
esac
