#!/usr/bin/env bash
# この実行が main の一番新しい配布かを見て、$GITHUB_OUTPUT に current=true|false を出す。
#
# WHY: 古い実行の再実行や、後から来たマージに追い越された実行が最後に配ると、テスターの手元が古い版に戻る。
# main の先頭の SHA とは比べない。deliver.yml はアプリに入る物が変わった時だけ動くので、直後に文書だけの
# マージが入ると先頭とは違うが、その版を配る実行はほかに無く、止めると誰にも届かなくなる。
# 実行の番号は再実行しても変わらないので、自分より番号の大きい push の実行があれば追い越されている。
# 配らずに成功で終わる実行もある（追い越された・自動の配布を止めていた）。成功で終わった事ではなく、Android を配る job の
# 印の step が成功した事を、届けた証拠にする。push の実行は iOS の後に Android を配るので、印があれば両方届いている。
# 証拠を読めない時は、古い版で上書きしないように配らず、赤で終わって知らせる
# ONLY_SUCCEEDED=true: 届けた実行だけを見る（iOS を配った後の Android を、動いている途中の配布のために止めない）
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
if [ "$GITHUB_REF" = refs/heads/main ]; then
  # 新しい順
  runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/deliver.yml/runs?branch=main&event=push&per_page=100" \
    --jq '.workflow_runs[] | "\(.run_number) \(.id) \(.status) \(.conclusion // "")"')
  newest=${runs%% *}
  [[ "${newest:-0}" =~ ^[0-9]+$ ]] || { echo "::error::配布の実行の一覧を読めない"; exit 1; }
  if [ "$GITHUB_EVENT_NAME" = push ] && [ "${ONLY_SUCCEEDED:-}" != true ] && [ "${newest:-0}" -lt "$GITHUB_RUN_NUMBER" ]; then
    echo "::error::配布の実行の一覧にこの実行（#${GITHUB_RUN_NUMBER}）が無い。新しい配布を見落とすので配らない。少し待って再実行する"
    exit 1
  fi
  while read -r number id state conclusion; do
    [ "${number:-0}" -gt "$GITHUB_RUN_NUMBER" ] || break
    if [ "${ONLY_SUCCEEDED:-}" != true ] && [ "$state" = completed ] && [ "$conclusion" != success ]; then
      echo "::error::main の新しい配布（#${number}）が成功せずに終わっている（${conclusion}）。この実行からも配らないので、#${number} を再実行する"
      echo "- 配っていない（main の新しい配布 #${number} が成功せずに終わっている。#${number} を再実行する）" >> "$GITHUB_STEP_SUMMARY"
      exit 1
    fi
    if [ "${ONLY_SUCCEEDED:-}" = true ] || [ "$state" = completed ]; then
      # 再実行すると最新の回だけでは前の回の配布が見えないので、全部の回を見る
      delivered=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/jobs?filter=all&per_page=100" \
        --jq 'any(.jobs[] | select(.name == "Android を配る") | .steps[]?; .name == "Mark the FAD delivery as done" and .conclusion == "success")')
      [ "$delivered" != false ] || continue
      [ "$delivered" = true ] || { echo "::error::main の新しい配布（#${number}）が届いたかを読めない。配らないので、少し待って再実行する"; exit 1; }
    fi
    current=false
    echo "::warning::main の新しい配布（#${number}）があるので、この実行からは配らない。頼んで流した実行なら、今の main で流し直す"
    echo "- 配っていない（main に新しい配布 #${number} がある）" >> "$GITHUB_STEP_SUMMARY"
    break
  done <<< "$runs"
fi
echo "current=$current" >> "$GITHUB_OUTPUT"
