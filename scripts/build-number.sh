#!/usr/bin/env bash
# 配布物のビルド番号（versionCode / CFBundleVersion）を出す。1970 年からの分の数。
#
# WHY: Google Play も App Store Connect も、前に上げた番号より大きい物しか受け付けない。
# github.run_number はワークフローごとに別の通し番号で、失敗した job の再実行でも増えないので、
# 経路をまたいだり再実行したりすると弾かれる。時刻ならどの経路でも必ず増え、番号の置き場も要らない。
# 分にするのは Play の上限（2100000000）に収めるため。秒だと 2036 年に超える。
set -euo pipefail
echo $(($(date +%s) / 60))
