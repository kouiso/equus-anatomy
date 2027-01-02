#!/usr/bin/env bash
# Phase 1b の分母を機械で出す。Coverage Report の ✅/❌ を手で埋める前に必ずこれを走らせる。
#
# なぜ script か: Phase 1b は 2026-08-10 に散文で追記され、同じ日のうちに同じ形で破られた
# (#3193 → #3317/#3320)。散文の義務は「読んだつもり」を止められへん。止まるのは、
# 読むべきものの総数が先に数字で出とる時だけ。numerator (どれだけ読んだか) は Claude が埋める。
# denominator (何件あるか) はここが出す。
#
# usage: coverage-denominator.sh <owner/repo> <pr-number> [<pr-number> ...]
# 終了コード: 0 = 分母を全部出せた（読み終えた意味ではない）、1 = 取れない物がある、2 = 引数の誤り

set -uo pipefail
[ $# -ge 2 ] || { echo "usage: $0 <owner/repo> <pr> [<pr> ...]" >&2; exit 2; }
REPO="$1"; shift

TALLY=$(mktemp); FAILS=$(mktemp); trap 'rm -f "$TALLY" "$FAILS"' EXIT
bump(){ echo x >> "$TALLY"; }
fail(){ echo x >> "$FAILS"; }
# 途中で切れた応答や空の応答は、gh が 0 で終わっても取れた事にしない
complete_json() { printf '%s' "$1" | jq -se 'length > 0' >/dev/null 2>&1; }
# --jq はページごとに走るので、1件1行にして全ページを通して数える
count(){
  local out
  out=$(gh api "$1" --paginate --jq '.[] | 1') || { echo '?'; return 1; }
  printf '%s' "$out" | grep -c . || true
}
# 番号の後ろの（説明）で並びが切れると、次の番号が黙って落ちる。説明の中の番号は数えないので括弧ごと消す
# C ロケールでも全角の括弧が消えるように、先に半角へ置き換える
drop_parens() { sed -e 's/（/(/g' -e 's/）/)/g' -e :a -e 's/([^()]*)//g' -e ta; }
# Refs と親の行に並んだ番号を全部と、閉じる語のすぐ後の番号1つを、owner/repo#番号 の形で出す。番号だけの形は $1 の repo
# Closes #1 #2 で拾うのは #1 だけ。GitHub も番号ごとに閉じる語が要るので、そろえる
keyword_refs() {
  # repo 名を [[:alnum:]] にすると UTF-8 の環境で「と」も文字に数え、無い Issue を取りに行く
  local text num='([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+'
  # 並びの途中の Issue URL を飛ばさないと、その後ろの番号が落ちる
  local item="(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+(#issuecomment-[0-9]+)?|$num)"
  text=$(cat)
  { grep -oiE "^[[:space:]]*([-*+][[:space:]]+)?Refs(:?[[:space:]]+|[[:space:]]*：[[:space:]]*)$item(([[:space:]]*(,|、|/|と|・)[[:space:]]*|[[:space:]]+)$item)*" <<<"$(drop_parens <<<"$text")"
    grep -oiE "\b(close[sd]?|fix(es|ed)?|resolve[sd]?)\b[[:space:]]*:?[[:space:]]+$num" <<<"$text"
    grep -oiE "((^|[^A-Za-z])Parent|親)[^0-9#]{0,8}$item(([[:space:]]*(,|、|/|と|・)[[:space:]]*|[[:space:]]+)$item)*" <<<"$text"$'\n'"$(drop_parens <<<"$text")"
  } | grep -oE "$num" | sed "s|^#|$1#|"
}
# 雛形は親を本文に書かせないので、親は API を正とする。「親が無い」応答だけを無しにし、ほかの失敗は 1 で返す
parent_of() {
  local out ref
  if out=$(gh api "repos/${1%%\#*}/issues/${1##*\#}/parent" 2>/dev/null); then
    ref=$(printf '%s' "$out" | jq -r '.html_url | capture("github\\.com/(?<r>[^/]+/[^/]+)/issues/(?<n>[0-9]+)$") | "\(.r)#\(.n)"' 2>/dev/null) && [ -n "$ref" ] && printf '%s\n' "$ref"
  else
    [ "$(printf '%s' "$out" | jq -r .message 2>/dev/null)" = "No parent issue found" ]
  fi
}
URLRE='https?://[^ )>"'"'"'`]+'
emit_urls() {  # $1=label $2=text
  printf '%s' "$2" | grep -oE "$URLRE" \
    | grep -viE 'github\.com/[^/]+/[^/]+/(pull|issues|commit|blob|tree)/|user-images|user-attachments|shields\.io|coderabbit|vercel\.com|githubusercontent' \
    | sort -u | while read -r u; do echo "  [ ] $1: $u"; bump; done
}

for PR in "$@"; do
  echo "=============================================================="
  echo "## 取得すべきものの総数 — $REPO#$PR"
  echo "=============================================================="

  meta=$(gh pr view "$PR" --repo "$REPO" --json title,body,closingIssuesReferences 2>/dev/null) && complete_json "$meta" || {
    echo "  !! gh pr view 失敗。取得できてへん = GAPS"; fail; continue; }

  echo "PR: $(printf '%s' "$meta" | jq -r .title)"

  # PR 本文のレビューコメント数（人間 + bot）
  rc=$(count "repos/$REPO/pulls/$PR/comments") || fail
  cc=$(count "repos/$REPO/issues/$PR/comments") || fail
  echo "  レビューコメント: ${rc}件 / 会話コメント: ${cc}件  ← 全部読むこと"
  [ "$rc" = 0 ] || bump
  [ "$cc" = 0 ] || bump

  body=$(printf '%s' "$meta" | jq -r '.body // ""')
  emit_urls "PR本文の外部リンク" "$body"

  # 紐づく Issue の集合 = closingIssuesReferences ∪ PR本文の Closes/Refs/#NNNN/issue URL。
  # closingIssuesReferences だけでは足りん: base が別PRやと GitHub が Closes を紐付けへんし、
  # 「Refs: <親Issue>」は最初から紐付け対象やない。2026-08-10 に落としたのはこの2つ
  # (example-site#17954 = Refs だけ / example-site#20983 = base が別PRで未紐付け)。
  { printf '%s' "$meta" | jq -r '.closingIssuesReferences[]? | "\(.repository.owner.login)/\(.repository.name) \(.number)"'
    # 番号の直後の / は並びの区切り。URL の断片と分けるため空白にしてから拾う
    printf '%s' "$body" | sed -E 's#(\#[0-9]+)/#\1 #g' \
      | grep -oE '(https?://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+|(^|[^A-Za-z0-9_./#-])[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+#[0-9]+)' \
      | grep -oE '(https?://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+|[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+#[0-9]+)' \
      | sed -E 's|https?://github\.com/([^/]+/[^/]+)/issues/([0-9]+)|\1 \2|; s|^([^ #]+)#([0-9]+)$|\1 \2|'
    # 番号だけの Refs #N は、この PR の repo の issue
    printf '%s' "$body" | keyword_refs "$REPO" | sed 's|#| |'
  } | sort -u | while read -r irepo inum; do
      [ -n "${irepo:-}" ] && [ -n "${inum:-}" ] || continue
      ib=$(gh issue view "$inum" --repo "$irepo" --json title,body 2>/dev/null) && complete_json "$ib" || {
        echo "  !! $irepo#$inum を取得できない"; fail; continue; }
      n=$(count "repos/$irepo/issues/$inum/comments") || fail
      echo "  紐づくIssue: $irepo#$inum — $(printf '%s' "$ib" | jq -r .title)"
      echo "    本文 [ ] / コメント ${n}件 [ 0/${n} ]  ← 本文だけでは仕様やない。決定はコメントに載る"; bump
      emit_urls "  Issue#${inum}の外部リンク" "$(printf '%s' "$ib" | jq -r '.body // ""')"
      # 親 Issue は API の親と、Issue 本文が参照する番号（Refs: / #NNNN / URL）の両方を分母に入れる。別の repo の番号は repo ごと持つ
      pnum='([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+'
      purl='https?://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+'
      pitem="($purl(#issuecomment-[0-9]+)?|$pnum)"
      parent=$(parent_of "$irepo#$inum") || { echo "    !! $irepo#$inum の親を取得できない"; fail; }
      ibody=$(printf '%s' "$ib" | jq -r '.body // ""')
      # 括弧の中の URL を落とさないように、元の本文と括弧を消した本文の両方を読む
      { printf '%s\n' "$ibody"; drop_parens <<<"$ibody"; } | grep -oE "(Refs?|Parent|親)[^0-9]{0,8}$pitem(([[:space:]]*(,|、|/|と|・)[[:space:]]*|[[:space:]]+)$pitem)*|$purl" \
        | grep -oE "$purl|$pnum" | sed -E "s|https?://github\.com/([^/]+/[^/]+)/issues/|\1#|; s|^#|$irepo#|" \
        | { cat; printf '%s\n' "$parent"; } | sort -u | while read -r p; do
            [ -z "$p" ] || [ "$p" = "$irepo#$inum" ] && continue
            pn=$(count "repos/${p%%\#*}/issues/${p##*\#}/comments") || fail
            echo "    親Issue: $p — 本文 [ ] / コメント ${pn}件 [ 0/${pn} ]"; bump
          done
    done
  echo
done

cat <<'EOF'
--------------------------------------------------------------
ここに出た [ ] を全部 [x] にするまで、approve / 指摘なし / マージ可否を
1文字も言わへん。埋められへんものが1件でも残ったら、その時点で
AskUserQuestion を出す (A:中身をコピペで渡す / B:未取得のまま続行 /
C:代替URL / D:このPRをscope外)。黙って進んで後から白状するのは違反。
--------------------------------------------------------------
EOF
N=$(wc -l < "$TALLY" | tr -d " ")
F=$(wc -l < "$FAILS" | tr -d " ")
echo "読む項目: ${N}件 / 取得できなかった項目: ${F}件。全部読むまで結論は言わへん。"
[ "$F" -eq 0 ] || exit 1
exit 0
