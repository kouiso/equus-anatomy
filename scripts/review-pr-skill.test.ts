import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SKILL = '.agents/skills/review-pr/SKILL.md'

// review-pr は「pending にせず、承認も待たず、そのまま投稿する」形に直した。
// 別の節に旧モードの手順が残ると指示が食い違うので、投稿まわりの約束を機械で突き合わせる。
describe('review-pr skill の投稿まわりに旧モードが残っていない', () => {
  const body = readFileSync(SKILL, 'utf8')

  it('旧モードの語（READ-ONLY・MODE 宣言・Submit の手番）が無い', () => {
    expect(body).not.toMatch(/READ-ONLY でも/)
    expect(body).not.toMatch(/^MODE:/m)
    expect(body).not.toMatch(/Submit (は|を|する)/)
  })

  it('pending の取得・書換・削除を指示していない', () => {
    expect(body).not.toContain('reviews(states:PENDING')
    expect(body).not.toContain('reviews(states: PENDING')
    expect(body).not.toMatch(/既存 draft 処理/)
    expect(body).not.toMatch(/existing-draft/)
  })

  it('UI 未確認の規則が event を COMMENT 固定にしていない（MUST があれば REQUEST_CHANGES）', () => {
    const unseen = body.slice(body.indexOf('**UI unseen = Approve しない。**'))
    const rule = unseen.slice(0, unseen.indexOf('Detection:'))
    expect(rule).toContain('REQUEST_CHANGES')
    expect(rule).not.toMatch(/post via Phase 4a with\s+`event: COMMENT`/)
  })

  it('投稿する review は commit_id にレビュー対象 headを付ける（投稿 API の3行すべて）', () => {
    const posts = body.split('\n').filter((line) => line.includes('POST /repos/<O>/<R>/pulls/<N>/reviews'))
    // 投稿の節の説明・4a の新規スレッド・4b の Approve の3行だけを対象にする。
    // 件数の下限だけにすると、1行から commit_id が消えても通る。
    expect(posts.length).toBe(3)
    for (const line of posts) {
      expect(line, line).toContain('commit_id')
    }
  })

  it('inline posting の節でも event を COMMENT 固定にしていない', () => {
    const inline = body.slice(body.indexOf('## Inline posting is mandatory'))
    expect(inline).not.toContain('event=COMMENT')
    expect(inline).not.toContain('`event: COMMENT`')
  })

  it('pending 廃止後の「下書き」前提の語が残っていない', () => {
    expect(body).not.toContain('no drafts')
    expect(body).not.toContain('post drafts')
    expect(body).not.toContain('to the drafts')
  })

  it('4b の Approve の前に head の再確認（Step 0）を求めている', () => {
    const approve = body.slice(body.indexOf('#### Phase 4b'), body.indexOf('### Phase 4c'))
    expect(approve).toContain('Step 0')
    expect(approve).toContain('commit_id')
  })

  it('4a の投稿は review 全体の body を渡す', () => {
    const line = body.split('\n').find((entry) => entry.startsWith('- New threads:'))
    expect(line).toContain('`body`')
  })

  it('head が動いた時は新しい head・新しい Phase 3e で判定し直す', () => {
    expect(body).toContain('replace the reviewed head SHA with the new head')
    expect(body).toContain('The new Phase 3e result decides whether the flow goes to 4a or 4b')
    expect(body).toContain('Step 0 で確かめたレビュー対象 head')
  })

  it('UI 未確認でも MUST/SHOULD の event 優先順位を落とさない', () => {
    expect(body).toContain('UI 未確認は Approve を止めるだけで、event の優先順位を変えない')
  })

  it('.claude 側の写しが正本と同じ', () => {
    expect(readFileSync('.claude/skills/review-pr/SKILL.md', 'utf8')).toBe(body)
  })
})
