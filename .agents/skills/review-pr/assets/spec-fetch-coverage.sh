#!/usr/bin/env bash
# spec-fetch-coverage.sh — /review-pr Phase 1a+1b in ONE command.
#
# Why this exists: Phase 1a ("recurse until no new URL appears") and Phase 1b
# ("print the coverage table") were both things the model narrated by hand. Under
# time pressure the narration got skipped and the review ran on a partial spec —
# three times on example-org/example-web#3193 alone (2026-08-07 .. 2026-08-09).
# Fetching 13 SBIs one at a time is ~26 round trips, so skipping was cheaper than
# complying. This script inverts that: full fetch is ONE call, and the coverage
# table is its stdout, so the table cannot exist without the fetch having happened.
#
# Usage:  spec-fetch-coverage.sh <owner>/<repo> <pr-number> [outdir]
# Output: the Phase 1b markdown table on stdout; raw bodies/comments under outdir.
# Exit:   0 = ALL_FETCHED (no external URL left unfetched)
#         3 = GAPS_PRESENT (external URLs remain -> Phase 1.5 gate is required)

set -uo pipefail

REPO="${1:?usage: spec-fetch-coverage.sh <owner>/<repo> <pr-number> [outdir]}"
PR="${2:?missing pr number}"
OUT="${3:-${TMPDIR:-/tmp}/specfetch-${REPO//\//-}-$PR}"
mkdir -p "$OUT"

OWNER="${REPO%%/*}"

# 途中で切れた応答や空の応答は、gh が 0 で終わっても取れた事にしない
complete_json() { jq -se 'length > 0' "$1" >/dev/null 2>&1; }
# 本文の文字列を出す。途中で切れた JSON でも、切れる前の本文は出す
bodies() { jq -rn --stream 'inputs | select(length == 2 and (.[0] | length) == 2 and .[0][1] == "body") | .[1] // empty' "$1" 2>/dev/null; }

pr_json="$OUT/pr.json"
# 出力先には前の回や別の人のファイルが残るので、URL はこの回に書いた物だけから拾う（フォルダは消さない）
WRITTEN=("$pr_json")
gh pr view "$PR" --repo "$REPO" \
  --json title,body,headRefOid,headRefName,baseRefName,changedFiles,additions,deletions,isDraft,reviewDecision,closingIssuesReferences \
  > "$pr_json" 2>/dev/null && complete_json "$pr_json" || { echo "ERROR: cannot read $REPO#$PR" >&2; exit 1; }

TITLE=$(jq -r .title "$pr_json")
HEAD=$(jq -r .headRefOid "$pr_json")

# --- collect every text surface of the PR itself -----------------------------
rows=""
gaps=0
add_row() { rows="${rows}| $1 | $2 | $3 |"$'\n'; }
add_gap() { add_row "$1" "$2" "$3"; gaps=$((gaps+1)); }

if gh pr diff "$PR" --repo "$REPO" > "$OUT/diff.patch" 2>/dev/null; then
  add_row "PR body + diff" "$REPO#$PR — $TITLE" "✅ fetched"
else
  add_gap "PR body + diff" "$REPO#$PR — $TITLE" "❌ diff を取得できず"
fi
for f in issues/$PR/comments:pr-conversation:会話コメント pulls/$PR/comments:pr-inline:インラインコメント pulls/$PR/reviews:pr-reviews:レビュー; do
  IFS=: read -r path k label <<<"$f"
  WRITTEN+=("$OUT/$k.json")
  if gh api "repos/$REPO/$path" --paginate > "$OUT/$k.json" 2>/dev/null && complete_json "$OUT/$k.json"; then
    n=$(jq -s 'map(length) | add // 0' "$OUT/$k.json")
    add_row "PR $label" "read $n/$n" "✅ fetched"
  else
    add_gap "PR $label" "$REPO#$PR" "❌ 取得できず"
  fi
done

# 番号の後ろの（説明）で並びが切れると、次の番号が黙って落ちる。説明の中の番号は数えないので括弧ごと消す
# C ロケールでも全角の括弧が消えるように、先に半角へ置き換える
drop_parens() { sed -e 's/（/(/g' -e 's/）/)/g' -e :a -e 's/([^()]*)//g' -e ta; }

# issue の URL、owner/repo#番号、Refs #番号 を拾う。番号だけの形は $1（書かれた場所の repo）の issue とする
# owner/repo の形は直前の文字を見て URL の断片を外す
issue_refs() {
  # repo 名を [[:alnum:]] にすると UTF-8 の環境で「と」も文字に数え、無い Issue を取りに行く
  local text num='([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+'
  # 並びの途中の Issue URL を飛ばさないと、その後ろの番号が落ちる
  local item="(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/issues/[0-9]+(#issuecomment-[0-9]+)?|$num)"
  text=$(cat)
  { grep -oE 'https://github\.com/[^/]+/[^/]+/issues/[0-9]+' <<<"$text" \
      | sed -E 's#https://github.com/([^/]+)/([^/]+)/issues/([0-9]+)#\1/\2\#\3#'
    # 番号の直後の / は並びの区切り。URL の断片と分けるため空白にしてから拾う
    sed -E 's#(\#[0-9]+)/#\1 #g' <<<"$text" \
      | grep -oE '(^|[^A-Za-z0-9_./#-])[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+#[0-9]+' \
      | grep -oE '[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+#[0-9]+'
    { grep -oiE "^[[:space:]]*([-*+][[:space:]]+)?Refs(:?[[:space:]]+|[[:space:]]*：[[:space:]]*)$item(([[:space:]]*(,|、|/|と|・)[[:space:]]*|[[:space:]]+)$item)*" <<<"$(drop_parens <<<"$text")"
      grep -oiE "\b(close[sd]?|fix(es|ed)?|resolve[sd]?)\b[[:space:]]*:?[[:space:]]+$num" <<<"$text"
      grep -oiE "((^|[^A-Za-z])Parent|親)[^0-9#]{0,8}$item(([[:space:]]*(,|、|/|と|・)[[:space:]]*|[[:space:]]+)$item)*" <<<"$text"$'\n'"$(drop_parens <<<"$text")"
    } | grep -oE "$num" | sed "s|^#|$1#|"
  } | sort -u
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
# 別の repo の同じ番号が上書きし合わないよう、ファイル名に repo を入れる
issue_file() { local r="${1%%\#*}"; printf '%s/issue-%s-%s' "$OUT" "${r//\//__}" "${1##*\#}"; }

# --- recurse into every linked issue: body AND all comments ------------------
# This is the step that was skipped. It is unconditional and paginated.
mapfile -t ISSUES < <(jq -r '.closingIssuesReferences[]? | "\(.repository.owner.login)/\(.repository.name)#\(.number)"' "$pr_json")

# also pick up bare issue references written in the PR body (parent PBI etc.)
# The parent PBI is often named ONLY in a conversation comment (a handoff doc), never
# in the PR body — that is how example-org/example-site#17854 was missed. Scan every comment
# surface, not just the body.
mapfile -t BODYISSUES < <( { jq -r .body "$pr_json"; \
    bodies "$OUT/pr-conversation.json"; \
    bodies "$OUT/pr-inline.json"; \
    bodies "$OUT/pr-reviews.json"; } | issue_refs "$REPO" )

declare -A SEEN FAILED COMMENT_FAILED PARENT_FAILED FETCHED
SEEN["$REPO#$PR"]=1   # PR 自身への参照は linked issue に数えない
ALLISSUES=()
for i in "${ISSUES[@]}" "${BODYISSUES[@]}"; do
  [ -z "$i" ] && continue
  [ -n "${SEEN[$i]:-}" ] && continue
  SEEN[$i]=1; ALLISSUES+=("$i")
done

# depth-2 recursion: issues referenced from inside the issues we just found
frontier=("${ALLISSUES[@]}")
for depth in 1 2; do
  next=()
  for ref in "${frontier[@]}"; do
    irepo="${ref%%\#*}"; inum="${ref##*\#}"
    f=$(issue_file "$ref")
    WRITTEN+=("$f.json")
    gh issue view "$inum" --repo "$irepo" --json number,title,body,state \
      > "$f.json" 2>/dev/null && complete_json "$f.json" || { FAILED[$ref]=1; continue; }  # 途中までの応答は残して、中の URL を表に出す
    FETCHED[$ref]=1   # 出力先には前の回のファイルが残るので、取ったかはファイルの有無で見ない
    WRITTEN+=("$f-comments.json")
    gh api "repos/$irepo/issues/$inum/comments" --paginate \
      > "$f-comments.json" 2>/dev/null && complete_json "$f-comments.json" || COMMENT_FAILED[$ref]=1  # 本文と取れた分は残して参照と URL を拾う
    parent=$(parent_of "$ref") || PARENT_FAILED[$ref]=1
    while read -r sub; do
      [ -z "$sub" ] && continue
      [ -n "${SEEN[$sub]:-}" ] && continue
      SEEN[$sub]=1; ALLISSUES+=("$sub"); next+=("$sub")
    done < <( printf '%s\n' "$parent"; { jq -r '.body // ""' "$f.json"; bodies "$f-comments.json"; } | issue_refs "$irepo" )
  done
  frontier=("${next[@]}")
  [ ${#frontier[@]} -eq 0 ] && break
done

for ref in "${ALLISSUES[@]}"; do
  if [ -n "${FAILED[$ref]:-}" ]; then
    add_row "linked issue" "$ref" "❌ 取得できず"
    gaps=$((gaps+1))
    continue
  fi
  f=$(issue_file "$ref")
  if [ -z "${FETCHED[$ref]:-}" ]; then
    add_row "linked issue" "$ref" "❌ 未取得（2階層の先）"
    gaps=$((gaps+1))
    continue
  fi
  t=$(jq -r .title "$f.json")
  add_row "linked issue (body)" "$ref — $t" "✅ fetched"
  if [ -n "${PARENT_FAILED[$ref]:-}" ]; then
    add_gap "linked issue (parent)" "$ref" "❌ 取得できず"
  fi
  if [ -n "${COMMENT_FAILED[$ref]:-}" ]; then
    add_row "linked issue (comments)" "$ref" "❌ 取得できず"
    gaps=$((gaps+1))
    continue
  fi
  n=$(jq -s 'map(length) | add // 0' "$f-comments.json")
  add_row "linked issue (comments)" "$ref — read $n/$n" "✅ fetched"
done

# --- every external URL seen anywhere, marked NOT fetched by default ---------
# The model must close each of these in Phase 1.5 before Phase 2.
# bot の App の紹介 URL と設定画面は仕様ではないので外す
# ファイルごとに読む。途中で切れた JSON は生の文字のまま拾い、後ろのファイルを落とさない
EXT=$(for j in "${WRITTEN[@]}"; do jq -c 'del(.. | objects | .performed_via_github_app)' "$j" 2>/dev/null || { cat "$j"; echo; }; done \
  | grep -oE 'https?://[^"[:space:]\\)]+' \
  | grep -viE 'github\.com|githubusercontent|api\.github|vercel\.(com|sh)|vercel\.link|coderabbit|lgtmeow|storage\.googleapis|schema\.org|w3\.org|chatgpt\.com/(codex/cloud/)?settings' \
  | sed 's/[.,)]*$//' | sort -u)

while read -r u; do
  [ -z "$u" ] && continue
  case "$u" in
    *figma.com*)  src="Figma" ;;
    *notion*)     src="Notion" ;;
    *slack*)      src="Slack" ;;
    *docs.google*|*drive.google*) src="Google Docs" ;;
    *) src="external" ;;
  esac
  add_row "$src" "$u" "❌ 未取得 — Phase 1.5 で閉じる"
  gaps=$((gaps+1))
done <<< "$EXT"

VERDICT="ALL_FETCHED"; rc=0
[ "$gaps" -gt 0 ] && { VERDICT="GAPS_PRESENT"; rc=3; }

cat <<EOF
## Spec fetch coverage — $REPO#$PR

$TITLE  (head $HEAD)

| source | URL / ID | status |
|---|---|---|
${rows}
linked issues: ${#ALLISSUES[@]} 件（再帰は2階層で打ち止め。取れなかった分は ❌ の行）
未取得の項目: $gaps 件
raw: $OUT

Verdict: $VERDICT
EOF

exit $rc
