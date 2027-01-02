#!/usr/bin/env bash
# この実行が main の一番新しい配布かを見て、$GITHUB_OUTPUT に current=true|false を出す。
#
# WHY: 古い実行の再実行や、後から来たマージに追い越された実行が最後に配ると、テスターの手元が古い版に戻る。
# main の先頭の SHA とは比べない。deliver.yml はアプリに入る物が変わった時だけ動くので、直後に文書だけの
# マージが入ると先頭とは違うが、その版を配る実行はほかに無く、止めると誰にも届かなくなる。
# 実行の番号は再実行しても変わらないので、自分より番号の大きい push の実行があれば追い越されている。
# ONLY_SUCCEEDED=true: 成功で終わった実行だけを見る（iOS を配った後の Android を、動いている途中の配布のために止めない）
# その新しい配布が失敗か取り消しで終わっていれば、この実行が黙って止まると誰にも届かない。赤で終わって知らせる。
# push の実行は一覧に自分がいるはずなので、最新が自分より古い時は、一覧が古くて新しい配布を見落とす。配らずに赤で終わる
# AUTO_DELIVER が true でない間は、push と、端末の確認（bot が起動する）からは配らない。その間の push は誰にも届かないので、
# 人が流した実行は push に追い越されたと見ない。iOS が届いた後の Android は、片方だけにしないため止めない
set -euo pipefail
if [ "${AUTO_DELIVER:-}" != true ] && [ "$GITHUB_REF" = refs/heads/main ]; then
  if [ "${ONLY_SUCCEEDED:-}" != true ] && { [ "$GITHUB_EVENT_NAME" = push ] || [ "${GITHUB_ACTOR:-}" = 'github-actions[bot]' ]; }; then
    echo "current=false" >> "$GITHUB_OUTPUT"
    echo "::warning::自動の配布を止めているので配っていない。始め方は doc/store/README.md"
    echo "- 配っていない（自動の配布を止めている。変数 AUTO_DELIVER を true にすると始まる）" >> "$GITHUB_STEP_SUMMARY"
  else
    echo "current=true" >> "$GITHUB_OUTPUT"
  fi
  exit 0
fi
current=true
status=''
[ "${ONLY_SUCCEEDED:-}" != true ] || status='&status=success'
if [ "$GITHUB_REF" = refs/heads/main ]; then
  line=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/deliver.yml/runs?branch=main&event=push&per_page=1$status" \
    --jq '.workflow_runs[0] | "\(.run_number // 0) \(.status // "") \(.conclusion // "")"')
  read -r newest state conclusion <<< "$line"
  [[ "$newest" =~ ^[0-9]+$ ]] || { echo "::error::配布の実行の一覧を読めない"; exit 1; }
  if [ "$GITHUB_EVENT_NAME" = push ] && [ "${ONLY_SUCCEEDED:-}" != true ] && [ "$newest" -lt "$GITHUB_RUN_NUMBER" ]; then
    echo "::error::配布の実行の一覧にこの実行（#${GITHUB_RUN_NUMBER}）が無い。新しい配布を見落とすので配らない。少し待って再実行する"
    exit 1
  fi
  if [ "$newest" -gt "$GITHUB_RUN_NUMBER" ]; then
    if [ "$state" = completed ] && [ "$conclusion" != success ]; then
      echo "::error::main の新しい配布（#${newest}）が成功せずに終わっている（${conclusion}）。この実行からも配らないので、#${newest} を再実行する"
      echo "- 配っていない（main の新しい配布 #${newest} が成功せずに終わっている。#${newest} を再実行する）" >> "$GITHUB_STEP_SUMMARY"
      exit 1
    fi
    current=false
    echo "::warning::main の新しい配布（#${newest}）があるので、この実行からは配らない。頼んで流した実行なら、今の main で流し直す"
    echo "- 配っていない（main に新しい配布 #${newest} がある）" >> "$GITHUB_STEP_SUMMARY"
  fi
fi
echo "current=$current" >> "$GITHUB_OUTPUT"
