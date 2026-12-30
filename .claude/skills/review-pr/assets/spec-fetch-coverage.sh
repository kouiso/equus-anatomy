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
#         1 = FETCH_FAILED (a gh call failed, so the spec is incomplete)
#         3 = GAPS_PRESENT (external URLs remain -> Phase 1.5 gate is required)

set -uo pipefail

REPO="${1:?usage: spec-fetch-coverage.sh <owner>/<repo> <pr-number> [outdir]}"
PR="${2:?missing pr number}"
OUT="${3:-${TMPDIR:-/tmp}/specfetch-${REPO//\//-}-$PR}"
mkdir -p "$OUT"

OWNER="${REPO%%/*}"

pr_json="$OUT/pr.json"
gh pr view "$PR" --repo "$REPO" \
  --json title,body,headRefOid,headRefName,baseRefName,changedFiles,additions,deletions,isDraft,reviewDecision,closingIssuesReferences \
  > "$pr_json" 2>/dev/null || { echo "ERROR: cannot read $REPO#$PR" >&2; exit 1; }

TITLE=$(jq -r .title "$pr_json")
HEAD=$(jq -r .headRefOid "$pr_json")

# --- collect every text surface of the PR itself -----------------------------
rows=""
add_row() { rows="${rows}| $1 | $2 | $3 |"$'\n'; }
failures=0
add_failure() { add_row "$1" "$2" "❌ 取得失敗"; failures=$((failures+1)); }

add_row "PR body" "$REPO#$PR — $TITLE" "✅ fetched"
if gh pr diff "$PR" --repo "$REPO" > "$OUT/diff.patch" 2>/dev/null; then
  add_row "PR diff" "$REPO#$PR" "✅ fetched"
else
  add_failure "PR diff" "$REPO#$PR"
fi
for f in "issues/$PR/comments:pr-conversation:会話コメント" \
         "pulls/$PR/comments:pr-inline:インラインコメント" \
         "pulls/$PR/reviews:pr-reviews:レビュー"; do
  IFS=: read -r path k label <<< "$f"
  if gh api "repos/$REPO/$path" --paginate > "$OUT/$k.json" 2>/dev/null; then
    n=$(jq 'length' "$OUT/$k.json" 2>/dev/null || echo 0)
    add_row "PR $label" "read $n/$n" "✅ fetched"
  else
    add_failure "PR $label" "$REPO#$PR"
  fi
done

# Issue references in the text on stdin, normalized to owner/repo#number.
# Full issue URLs, plus the short forms this repo accepts in PR bodies
# (.github/script/closes-patterns.js): a "Refs" line, or a closing keyword.
# $1 is the repo a bare "#5" belongs to.
extract_refs() {
  local text num='([[:alnum:]_.-]+/[[:alnum:]_.-]+)?#[0-9]+'
  text=$(cat)
  {
    grep -oE 'https://github\.com/[^/]+/[^/]+/issues/[0-9]+' <<< "$text" \
      | sed -E 's#https://github.com/([^/]+)/([^/]+)/issues/([0-9]+)#\1/\2\#\3#'
    {
      grep -oiE "^[[:space:]]*([-*+][[:space:]]+)?Refs:?[[:space:]]+$num(([[:space:]]*,[[:space:]]*|[[:space:]]+)$num)*" <<< "$text"
      grep -oiE "\b(close[sd]?|fix(es|ed)?|resolve[sd]?)\b[[:space:]]*:?[[:space:]]+$num" <<< "$text"
    } | grep -oE "$num" | sed -E "s|^#|$1#|"
  } | sort -u
}

# --- recurse into every linked issue: body AND all comments ------------------
# This is the step that was skipped. It is unconditional and paginated.
mapfile -t ISSUES < <(jq -r '.closingIssuesReferences[]? | "\(.repository.owner.login)/\(.repository.name)#\(.number)"' "$pr_json")

# also pick up issue references written in the PR body (parent PBI etc.)
# The parent PBI is often named ONLY in a conversation comment (a handoff doc), never
# in the PR body — that is how example-org/example-site#17854 was missed. Scan every comment
# surface, not just the body.
mapfile -t BODYISSUES < <( { jq -r .body "$pr_json"; \
    jq -r '.[].body // ""' "$OUT/pr-conversation.json" 2>/dev/null; \
    jq -r '.[].body // ""' "$OUT/pr-inline.json" 2>/dev/null; \
    jq -r '.[].body // ""' "$OUT/pr-reviews.json" 2>/dev/null; } \
  | extract_refs "$REPO")

declare -A SEEN
ALLISSUES=()
for i in "${ISSUES[@]}" "${BODYISSUES[@]}"; do
  [ -z "$i" ] && continue
  [ -n "${SEEN[$i]:-}" ] && continue
  SEEN[$i]=1; ALLISSUES+=("$i")
done

# depth-2 recursion: issues referenced from inside the issues we just found
declare -A TRIED BODY_OK COMMENTS_OK
# One file per owner/repo and number: the same number in another repo must not
# overwrite it. An owner name cannot contain "_", so the key is unambiguous.
issue_file() { local k="${1/\//_}"; printf '%s/issue-%s' "$OUT" "${k/\#/-}"; }
frontier=("${ALLISSUES[@]}")
for depth in 1 2; do
  next=()
  for ref in "${frontier[@]}"; do
    irepo="${ref%%\#*}"; inum="${ref##*\#}"
    TRIED[$ref]=1
    file=$(issue_file "$ref")
    gh issue view "$inum" --repo "$irepo" --json number,title,body,state \
      > "$file.json" 2>/dev/null || continue
    BODY_OK[$ref]=1
    gh api "repos/$irepo/issues/$inum/comments" --paginate \
      > "$file-comments.json" 2>/dev/null && COMMENTS_OK[$ref]=1
    while read -r sub; do
      [ -z "$sub" ] && continue
      [ -n "${SEEN[$sub]:-}" ] && continue
      SEEN[$sub]=1; ALLISSUES+=("$sub"); next+=("$sub")
    done < <(jq -r '.body // ""' "$file.json" | extract_refs "$irepo")
  done
  frontier=("${next[@]}")
  [ ${#frontier[@]} -eq 0 ] && break
done
for ref in "${ALLISSUES[@]}"; do
  file=$(issue_file "$ref")
  # found at the last level: counted, but not opened (recursion stops there)
  [ -n "${TRIED[$ref]:-}" ] || continue
  if [ -z "${BODY_OK[$ref]:-}" ]; then
    add_failure "linked issue (body)" "$ref"
    continue
  fi
  t=$(jq -r .title "$file.json")
  add_row "linked issue (body)" "$ref — $t" "✅ fetched"
  if [ -n "${COMMENTS_OK[$ref]:-}" ]; then
    n=$(jq 'length' "$file-comments.json")
    add_row "linked issue (comments)" "$ref — read $n/$n" "✅ fetched"
  else
    add_failure "linked issue (comments)" "$ref"
  fi
done

# --- every external URL seen anywhere, marked NOT fetched by default ---------
# The model must close each of these in Phase 1.5 before Phase 2.
EXT=$(cat "$OUT"/*.json "$pr_json" 2>/dev/null \
  | grep -oE 'https?://[^"[:space:]\\)]+' \
  | grep -viE 'github\.com|githubusercontent|api\.github|vercel\.(com|sh)|vercel\.link|coderabbit|lgtmeow|storage\.googleapis|schema\.org|w3\.org' \
  | sed 's/[.,)]*$//' | sort -u)

gaps=0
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
[ "$failures" -gt 0 ] && { VERDICT="FETCH_FAILED"; rc=1; }

cat <<EOF
## Spec fetch coverage — $REPO#$PR

$TITLE  (head $HEAD)

| source | URL / ID | status |
|---|---|---|
${rows}
linked issues: ${#ALLISSUES[@]} 件（再帰は2階層で打ち止め）
取得失敗: $failures 件
未取得の外部URL: $gaps 件
raw: $OUT

Verdict: $VERDICT
EOF

exit $rc
