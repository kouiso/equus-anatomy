#!/usr/bin/env bash
# この実行が main の一番新しい配布かを見て、$GITHUB_OUTPUT に current=true|false を出す。
#
# WHY: 古い実行の再実行や、後から来たマージに追い越された実行が最後に配ると、テスターの手元が古い版に戻る。
# main の先頭の SHA とは比べない。deliver.yml はアプリに入る物が変わった時だけ動くので、直後に文書だけの
# マージが入ると先頭とは違うが、その版を配る実行はほかに無く、止めると誰にも届かなくなる。
# 実行の番号は再実行しても変わらないので、自分より番号の大きい push の実行があれば追い越されている。
# ONLY_SUCCEEDED=true: 成功で終わった実行だけを見る（iOS を配った後の Android を、動いている途中の配布のために止めない）
set -euo pipefail
current=true
status=''
[ "${ONLY_SUCCEEDED:-}" != true ] || status='&status=success'
if [ "$GITHUB_REF" = refs/heads/main ]; then
  newest=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/deliver.yml/runs?branch=main&event=push&per_page=1$status" \
    --jq '.workflow_runs[0].run_number // 0')
  [[ "$newest" =~ ^[0-9]+$ ]] || { echo "::error::配布の実行の一覧を読めない"; exit 1; }
  if [ "$newest" -gt "$GITHUB_RUN_NUMBER" ]; then
    current=false
    echo "::warning::main の新しい配布（#${newest}）があるので、この実行からは配らない。頼んで流した実行なら、今の main で流し直す"
    echo "- 配っていない（main に新しい配布 #${newest} がある）" >> "$GITHUB_STEP_SUMMARY"
  fi
fi
echo "current=$current" >> "$GITHUB_OUTPUT"
