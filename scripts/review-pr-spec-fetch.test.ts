import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const COPIES = ['.agents/skills/review-pr/assets', '.claude/skills/review-pr/assets']
const SCRIPT = resolve('.agents/skills/review-pr/assets/spec-fetch-coverage.sh')

// gh の代わり。FAIL に指定した取得だけを失敗させ、読みに来た課題は LOG に書く
const FAKE_GH = `#!/usr/bin/env bash
fail() { case ",\${FAIL:-}," in *",$1,"*) echo "gh: HTTP 401" >&2; exit 1 ;; esac; }
case "$1 $2" in
  "pr view") jq -n --arg body "\${BODY:-}" '{title:"t",body:$body,headRefOid:"abc",closingIssuesReferences:[]}' ;;
  "pr diff") fail diff; echo 'diff --git a/x b/x' ;;
  "issue view")
    fail issue; echo "$5#$3" >> "$LOG"
    body="\${ISSUE_BODY:-}"
    [ -n "\${ISSUE_BODY_REPO:-}" ] && [ "$5" != "$ISSUE_BODY_REPO" ] && body=""
    jq -n --arg title "i of $5" --arg body "$body" '{number:1,title:$title,body:$body,state:"OPEN"}' ;;
  "api "*)
    case "$2" in
      */pulls/*/comments) fail inline ;;
      */pulls/*/reviews) fail reviews ;;
      */issues/9/comments) fail conversation ;;
      */comments) fail issue-comments ;;
    esac
    echo '[]' ;;
esac
`

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'spec-fetch-'))
  writeFileSync(join(dir, 'gh'), FAKE_GH)
  chmodSync(join(dir, 'gh'), 0o755)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function run(env: Record<string, string>) {
  const log = join(dir, 'issues.log')
  const result = spawnSync('bash', [SCRIPT, 'o/r', '9', join(dir, 'out')], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, LOG: log, ...env },
  })
  const issues = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
  return { status: result.status, stdout: result.stdout, issues }
}

describe('review-pr の取得スクリプト', () => {
  it('SKILL.md の書き方のまま直接起動できる（実行権限がある）', () => {
    for (const assets of COPIES) {
      for (const name of ['spec-fetch-coverage.sh', 'coverage-denominator.sh']) {
        expect(statSync(join(assets, name)).mode & 0o111, `${assets}/${name}`).not.toBe(0)
      }
    }
  })

  it('全部取れた時は ALL_FETCHED で終了コード 0', () => {
    const { status, stdout } = run({ BODY: 'Refs #5' })
    expect(stdout).toContain('Verdict: ALL_FETCHED')
    expect(status).toBe(0)
  })

  it.each(['diff', 'conversation', 'inline', 'reviews', 'issue', 'issue-comments'])(
    '%s の取得に失敗したら ALL_FETCHED にせず終了コード 1',
    (target) => {
      const { status, stdout } = run({ BODY: 'Refs #5', FAIL: target })
      expect(stdout).toContain('Verdict: FETCH_FAILED')
      expect(stdout).toContain('❌ 取得失敗')
      expect(stdout).not.toContain('ALL_FETCHED')
      expect(status).toBe(1)
    },
  )

  it('PR 本文の Refs・Closes の短い形を、リポ名と番号にそろえて読む', () => {
    const { issues } = run({ BODY: '## 関連Issue\n\n- Refs #5, #6\nRefs: other/repo#7\nCloses #8' })
    expect(issues.sort()).toEqual(['o/r#5', 'o/r#6', 'o/r#8', 'other/repo#7'])
  })

  it('課題の本文の短い形は、その課題のリポとして読む', () => {
    const { issues } = run({ BODY: 'Refs other/repo#7', ISSUE_BODY: 'Refs #2' })
    expect(issues.sort()).toEqual(['other/repo#2', 'other/repo#7'])
  })

  it('別リポの同じ番号は、本文もコメントも別々に持つ', () => {
    const { status, stdout } = run({
      BODY: 'Refs #5\nRefs other/x#5',
      ISSUE_BODY: 'https://www.figma.com/file/abc',
      ISSUE_BODY_REPO: 'o/r',
    })
    expect(stdout).toContain('o/r#5 — i of o/r')
    expect(stdout).toContain('other/x#5 — i of other/x')
    expect(stdout).toContain('https://www.figma.com/file/abc')
    expect(stdout).toContain('Verdict: GAPS_PRESENT')
    expect(status).toBe(3)
  })

  it('Refs の番号が空白で並んでいても全部読む', () => {
    const { issues } = run({ BODY: 'Refs #5 #6 other/repo#7' })
    expect(issues.sort()).toEqual(['o/r#5', 'o/r#6', 'other/repo#7'])
  })

  it('文中で名前を挙げただけの番号は拾わない', () => {
    const { issues } = run({ BODY: '`Refs #5` の形を拾う直し。#6 の続き。' })
    expect(issues).toEqual([])
  })
})
