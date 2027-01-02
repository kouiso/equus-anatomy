import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { describe, expect, it } from 'vitest'

const SKILL = '.agents/skills/review-pr/SKILL.md'

// review-pr は「pending にせず、承認も待たず、そのまま投稿する」形に直した。
// 別の節に旧モードの手順が残ると指示が食い違うので、投稿まわりの約束を機械で突き合わせる。
describe('review-pr skill の投稿まわりに旧モードが残っていない', () => {
  it('相互確認が両方使えない回は Approve の枝に入らず、must 0件と書かない', () => {
    const body = readFileSync('.agents/skills/review-pr/SKILL.md', 'utf8')
    const gate = body.slice(body.indexOf('#### Phase 3e'), body.indexOf('**UI unseen = Approve しない。**'))
    expect(gate).toContain('`Cross-review unavailable:` の回は 4b に入らない')
    expect(gate).toContain('「判定: must 0件」も「must 0 件」も書かない')
  })

  const body = readFileSync(SKILL, 'utf8')
  const section = (startMarker: string, endMarker?: string) => {
    const start = body.indexOf(startMarker)
    expect(start, `${startMarker} がある`).toBeGreaterThanOrEqual(0)
    if (!endMarker) return body.slice(start)
    const end = body.indexOf(endMarker, start + startMarker.length)
    expect(end, `${endMarker} は ${startMarker} の後ろにある`).toBeGreaterThan(start)
    return body.slice(start, end)
  }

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
    const unseenIndex = body.indexOf('**UI unseen = Approve しない。**')
    expect(unseenIndex, 'UI unseen の見出しがある').toBeGreaterThanOrEqual(0)
    const unseen = body.slice(unseenIndex)
    const detectionIndex = unseen.indexOf('Detection:')
    expect(detectionIndex, 'UI unseen の Detection 行がある').toBeGreaterThanOrEqual(0)
    const rule = unseen.slice(0, detectionIndex)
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
    const inline = section('## Inline posting is mandatory')
    expect(inline).not.toContain('event=COMMENT')
    expect(inline).not.toContain('`event: COMMENT`')
  })

  it('pending 廃止後の「下書き」前提の語が残っていない', () => {
    expect(body).not.toContain('no drafts')
    expect(body).not.toContain('post drafts')
    expect(body).not.toContain('to the drafts')
  })

  it('4b の Approve の前に head の再確認（Step 0）を求めている', () => {
    const approve = section('#### Phase 4b', '### Phase 4c')
    expect(approve).toContain('Step 0')
    expect(approve).toContain('commit_id')
  })

  it('APPROVE を使えない時の COMMENT は空 body にしない', () => {
    const approve = section('#### Phase 4b', '### Phase 4c')
    expect(approve).toContain('`COMMENT` の body が空になる時は')
    expect(approve).toContain('Approve として投稿できないため、コメントで確認しました。')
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

  it('head が動いた時は Phase 2 と相互確認からやり直す（投稿前・4b・投稿後）', () => {
    const step0 = body.slice(body.indexOf('**Step 0 — Pre-post SHA drift check'), body.indexOf('**Step 1 — Return the review text.**'))
    expect(step0).toContain('re-run Phase 2 (including the 2d cross-review)')
    const approve = body.slice(body.indexOf('#### Phase 4b'), body.indexOf('### Phase 4c'))
    expect(approve).toContain('Phase 2（2d の相互確認を含む）')
    const post = body.slice(body.indexOf('### Phase 5'), body.indexOf('## API Reference'))
    expect(post).toContain('re-run Phase 2 (including the 2d cross-review)')
    expect(post).toContain('Phase 2（2d の相互確認を含む）から読み直し')
  })

  it('重複除外は投稿の一覧だけに効き、判定は再分類後の重要度で数える', () => {
    expect(body).toContain('**重複除外は投稿の一覧だけに効く。**')
    expect(body).toContain('再分類を反映した後の重要度で数える')
  })

  it('投稿しない項目は GitHub に送る本文と分けて、調整事項に書く', () => {
    const start = body.indexOf('###### Step build-v')
    const end = body.indexOf('##### 4a-post')
    const section = body.slice(start, end)
    expect(section).toContain('「調整事項」')
    expect(section).toContain('GitHub には送らない')
    expect(body).not.toContain('findings on lines outside the diff go in the review body')
  })

  it('複数行のコメントは start_line と start_side を付け、4b も同じ形を使う', () => {
    const post = body.slice(body.indexOf('##### 4a-post'), body.indexOf('#### Phase 4b'))
    expect(post).toContain('Common payload')
    expect(post).toContain('`start_line`・`start_side`')
    const approve = body.slice(body.indexOf('#### Phase 4b'), body.indexOf('### Phase 4c'))
    expect(approve).toContain('Common payload')
  })

  it('削除行は LEFT、追加・文脈行は RIGHT で投稿する', () => {
    const post = body.slice(body.indexOf('##### 4a-post'), body.indexOf('#### Phase 4b'))
    expect(post).toContain('削除行は `LEFT`')
    expect(post).toContain('削除行を `RIGHT` にしてはいけない')
    expect(post).not.toContain('`side: RIGHT`・`body`')
  })

  it('行に結べない指摘は、重さを問わず GitHub の review 本文に理由を書く', () => {
    const build = body.slice(body.indexOf('###### Step build-h'), body.indexOf('###### Step build-i'))
    expect(build).toContain('行に結べない指摘')
    expect(build).toContain('unanchored finding on this diff is absent from the GitHub review body')
    expect(build).toContain('stop and redo Phase 3b.4 and Phase 3e')
    const reviewText = body.slice(body.indexOf('###### Step build-v'), body.indexOf('##### 4a-post'))
    expect(reviewText).toContain('作者に理由が見えるよう')
    const post = body.slice(body.indexOf('##### 4a-post'), body.indexOf('#### Phase 4b'))
    expect(post).toContain('Body coverage')
    expect(post).toContain('行に結べない指摘は `body` に題・根拠・直し方を書く')
    expect(body).toContain("They go in the same review's body whatever their severity")
  })

  it('インラインにした指摘は review 本文に写さず、投稿後に件数を読み戻す', () => {
    const reviewText = section('###### Step build-v', '##### 4a-post')
    expect(reviewText).toContain('インラインにした指摘は、題も `body` に写さない')
    const post = section('##### 4a-post', '#### Phase 4b')
    expect(post).not.toContain('コードブロックの中身そのまま')
    expect(post).toMatch(/今回新しく出す指摘の件数 = インラインの件数（[^）]*）\+ `body` だけの件数/)
    expect(post).toContain('`gh api --paginate` で全ページ')
  })

  it('anchor triage は重複判定と gate の前に投稿位置を確定し、件数は再分類後に数える', () => {
    expect(body).toContain('3a → 3b → 3b.4 (anchor triage) → 3b.5 (duplicate filter)')
    expect(body.indexOf('#### Phase 3b.4')).toBeLessThan(body.indexOf('#### Phase 3b.5'))
    expect(body.indexOf('#### Phase 3b.5')).toBeLessThan(body.indexOf('#### Phase 3e'))
    expect(body).not.toContain('ここで確定した件数だけを 3e が読む')
    expect(body).toContain('件数はここで固定せず')
    expect(body).toContain('3b.5 の重複判定と作者説明による再分類まで反映した重要度を 3e が読む')
    expect(body).toContain('3b.5 の duplicate/self-comment handling を終えた後の重要度で数える')
    expect(body).toContain('4a-build の段階で重要度や件数を変えない')
    expect(body).toContain('coordination は MUST・SHOULD に数えない')
  })

  it('削除行と削除ファイルの指摘は LEFT 側で照合して残す', () => {
    expect(body).toContain('Deleted lines are checked against the pre-change side of the diff')
    expect(body).toContain('a file missing at the head is not a reason to drop a deletion finding by itself')
    expect(body).toContain('`LEFT` は差分の変更前側で行番号と識別子を照合する')
  })

  it('重複判定は差分の同じ側だけで行う', () => {
    const duplicate = section('#### Phase 3b.5', '#### Phase 3c')
    expect(duplicate).toContain('Diff side identical')
    expect(duplicate).toContain('compare `LEFT` findings only with `LEFT` comments')
    expect(duplicate).toContain('A hit on the opposite side is not a duplicate by itself')
  })

  it('LEFT の削除指摘には変更後行への suggestion を強制しない', () => {
    const suggestions = section('###### Step build-i', '###### Step build-ii')
    expect(suggestions).toContain('contiguous `RIGHT` line range in the post-change file')
    expect(suggestions).toContain('`LEFT`-only deletion finding')
    expect(suggestions).toContain('Do not force a suggestion against the shifted post-change line')
    const reread = section('###### Step build-ii', '###### Step build-iii')
    expect(reread).toContain('Confirm the suggestion target is a `RIGHT`-side post-change range')
    expect(reread).toContain('validating a `LEFT`-only deletion finding')
    const reviewText = section('###### Step build-v', '##### 4a-post')
    expect(reviewText).toContain('on contiguous `RIGHT` lines carries a `suggestion` block')
    expect(reviewText).toContain('a `LEFT`-only deletion finding does not force a suggestion')
    expect(body).toContain('Contiguous concrete fix on `RIGHT` lines → suggestion block')
  })

  it('Qへ再分類した指摘は MUST・SHOULD の件数に入れない', () => {
    expect(body).toContain('`[Q]` に変えた指摘は MUST・SHOULD の件数に入れない')
    expect(body).toContain('再分類を反映した後の重要度')
    expect(body).toContain('重複で投稿を省くだけの未修正の MUST・SHOULD は残す')
  })

  it('新規コメントが0件でも MUST か SHOULD があれば review を投稿し、返信は comments[] に入れない', () => {
    const post = body.slice(body.indexOf('##### 4a-post'), body.indexOf('#### Phase 4b'))
    expect(post).toContain('新規コメントが0件でも')
    expect(post).toContain('返信用の API は判定を作らない')
    expect(post).toContain('`comments[]` には新規コメントだけを入れる')
    const approve = body.slice(body.indexOf('#### Phase 4b'), body.indexOf('### Phase 4c'))
    expect(approve).toContain('`comments[]` に入れず')
  })

  it('レビューの対象から外すかは Approve でなく今の head への判定で決める', () => {
    const scope = section('#### 0.5a', '#### 0.5b')
    expect(scope).toContain('`reviewDecision` は問わない')
    expect(scope).not.toContain('`APPROVED` で、数えられる')
    expect(scope).toContain('`commit.oid` が今の `headRefOid` と同じ')
    const unverified = scope.indexOf('| `Cross-review unavailable:` か「反証役: 未実施」')
    const waiting = scope.indexOf('| 「判定: must N件」（N は1以上）か `レビュアー異議あり:`')
    const counted = scope.indexOf('| 「判定: must 0件」か、結論の行の「must 0 件」')
    // 上から順に当てる表なので、must 0件の行が先に来ると反証が未実施の判定まで外れる。
    expect(unverified).toBeGreaterThan(0)
    expect(waiting).toBeGreaterThan(unverified)
    expect(counted).toBeGreaterThan(waiting)
    expect(scope).toContain('同じ head に review を重ねず')
    expect(scope).toContain('まだ回せなくても、「判定: must N件」（N は1以上）が並んでいて、その review より後に作者の動きがあれば見る')
    expect(scope).toContain('作者の動きに数えない')
    // must 0件でも指摘が残る判定は、作者の返信だけで見直せるようにする
    const pending = scope.indexOf('| 「判定: must 0件」などがあっても、未解決・未対応 N が1以上')
    expect(pending).toBeGreaterThan(waiting)
    expect(counted).toBeGreaterThan(pending)
    expect(scope).toContain('行が無くても N を 0 と見なさない')
    // 本文の N は投稿した時の数なので、そのまま当てると後で全部解決した PR が「作者待ち」に残る
    expect(scope).toContain('本文の N が1以上でも、今の N を数え直して表に当てる')
  })

  it('承認を使えない COMMENT は、自分の PR でなくても must 0 件を先に書く', () => {
    expect(body).toContain('自分の PR でない時は `must 0 件・should 0 件。` の後に、承認を使えない理由を書く')
  })

  it('MUST が1件以上の回も、次の回が読める判定の行を書く', () => {
    expect(body).toContain('MUST が1件以上の時は、どの回でも本文に「判定: must N件」の1行を書く')
  })

  it('bot の指摘は理由の返信と resolve だけでは消えず、本文と会話欄の分も拾う', () => {
    const text = readFileSync('.agents/skills/review-pr/SKILL.md', 'utf8')
    const has = (phrase: string) => expect(text, phrase).toContain(phrase)
    has('ただし、今の head で成り立つ不具合とセキュリティの指摘は、直すまでマージしない')
    // 判定の後と投稿の直前に、行の指摘・レビュー本文・会話欄の3つを読む
    has('| 判定の後に bot の指摘が付いた')
    has('issues/<PR_NUMBER>/comments --jq \'.[] | select(.user.type == "Bot" and .user.login != "<REVIEWER_LOGIN>" and .updated_at > "<SUBMITTED_AT>")')
    has('2本目と3本目のコマンドも流す')
    has('`1970-01-01T00:00:00Z`')
    has('or a review body or conversation comment read as described in 2d')
    // 作者が自分で resolve した指摘と、誤検知の行き先
    has('resolve 済みでも Phase 4c の決め方で「未対応」になる bot のスレッド')
    has('every resolved bot thread, and every bot finding written only in a review body or a conversation comment')
    has('resolve 済みでも外さない')
    has('login が同じ時は、記録を手がかりにするだけで、証拠にしない')
    has('| 誤検知 | 指摘が誤りである |')
    has('/ 仕様確認のみ / 誤検知 / 直さない（理由を確認済み） |')
    has('不具合とセキュリティの指摘は直して「修正しました」と返信してください')
    has('（不具合とセキュリティの指摘は「bot のレビューの扱い」が先）')
    has('bot の指摘は作者の動きと分けて、表の2行目で見る')
    has('# 判定の後の bot の指摘（対象を選ぶために使う）')
    has('3本目は PR の会話欄の書き込み')
    has('1本目と3本目は updated_at で比べる')
    has('.user.login != "<REVIEWER_LOGIN>" and .updated_at > "<SUBMITTED_AT>") | [.user.login, .updated_at, .path, .body]')
    has('.body != "" and .submitted_at > "<SUBMITTED_AT>")')
    has('次の表のどれかの条件を満たさない限り「未対応」')
    has('仕様の根拠（Issue・設計・依頼者の決定）があり、現物が返信どおり仕様である')
    // 不具合でない指摘の出口と、確かめの記録の置き場と書式
    has('| 直さない（理由を確認済み） | 不具合でもセキュリティでもなく、作者が返信した直さない理由を読んで認めた |')
    // コードで直った指摘まで記録を求めると、未対応の数が減らずマージが止まる
    has('現物が変わっていない bot の指摘は、確かめた記録（表の判定のどれかと、その根拠')
    // 返信だけで閉じてよい条件は 4c の表の1か所に寄せる
    has('理由の返信だけで閉じてよいのは、作者でないレビュー役が、Phase 4c の表の判定のどれかに当たると確かめた時だけ')
    expect(text).not.toContain('誤検知か仕様どおりだと現物で確かめた時だけ')
    has('何をすると何が失敗するかを、今の head で1文で書ければ不具合。重さと起きにくさは問わない')
    has('無い指摘は PR の会話欄に元の書き込みの URL を付けて、`レビュー役の確かめ: <判定>／<根拠>／<見た head>／<確かめた会話と子分の ID>` と書く')
    has('`レビュー役の確かめ:` の書き込み）を作者の動きに数えない')
    has('指摘が無い bot の書き込みは表に載せない')
    has('If a bot finding arrived after the last cross-review refresh')
    // 写しからだけ消えても落ちる
    expect(readFileSync('.claude/skills/review-pr/SKILL.md', 'utf8')).toBe(text)
  })

  it('Approve の枝でも、投稿の前に確かめの記録を送る', () => {
    const text = readFileSync('.agents/skills/review-pr/SKILL.md', 'utf8')
    const approve = text.slice(text.indexOf('#### Phase 4b'), text.indexOf('### Phase 4c'))
    expect(approve).toContain('4a の Step 2 の「確かめの記録」')
    expect(approve).toContain('送ってから「未解決・未対応の数（N）」を数え直し')
  })

  it('判定の後の行の指摘は、既存スレッドへの bot の返信と、後から書き換えた指摘も拾う', () => {
    const line = body.split('\n').find((entry) => entry.includes('pulls/<PR_NUMBER>/comments --jq \'.[] | select(.user.type == "Bot"')) ?? ''
    const filter = (line.match(/--jq '(.*)'$/)?.[1] ?? '').replace('<REVIEWER_LOGIN>', 'me').replace('<SUBMITTED_AT>', '2027-01-01T00:00:00Z')
    const comment = (login: string, type: string, updated_at: string, text: string) => ({ user: { login, type }, in_reply_to_id: 123, created_at: '2026-12-31T00:00:00Z', updated_at, path: 'p', body: text })
    const input = JSON.stringify([
      comment('b', 'Bot', '2027-01-02T00:00:00Z', 'reply-finding'),
      comment('b', 'Bot', '2026-12-31T00:00:00Z', 'old'),
      comment('me', 'Bot', '2027-01-02T00:00:00Z', 'own'),
      comment('h', 'User', '2027-01-02T00:00:00Z', 'human'),
    ])
    const result = spawnSync('jq', ['-r', filter], { input, encoding: 'utf8' })
    expect(result.status).toBe(0)
    expect(result.stdout.trim().split('\n')).toEqual(['["b","2027-01-02T00:00:00Z","p","reply-finding"]'])
  })

  it('.claude 側の写しは SKILL.md と assets も正本と同じ', () => {
    const files = ['SKILL.md', 'assets/coverage-denominator.sh', 'assets/spec-fetch-coverage.sh']
    for (const file of files) {
      expect(readFileSync(`.claude/skills/review-pr/${file}`, 'utf8'), file).toBe(
        readFileSync(`.agents/skills/review-pr/${file}`, 'utf8'),
      )
    }
  })
})

describe('review-pr skill の bot の指摘の数え方', () => {
  const body = readFileSync(SKILL, 'utf8')
  const has = (phrase: string) => expect(body, phrase).toContain(phrase)

  it('未解決・未対応の数は、どの event の本文にも書く', () => {
    has('どの `event` の review 本文にも「未解決・未対応 N 件。解決するまでマージしない。」と書く')
    has('どの判定の本文にもこの数を書く')
    has('→ Phase 3e の「未解決・未対応 N 件」の行 →')
  })

  it('数える対象は全部の bot で、Approve の本文にも同じ数を書く', () => {
    has('未解決・未対応の数（N）')
    has('レビュー本文か会話欄だけの bot の指摘で「未対応」の物')
    has('未解決・未対応 N 件。解決するまでマージしない。')
    expect(body).not.toContain('この2者')
    expect(body).not.toContain('Devin Review か CodeRabbit の未解決スレッド')
    expect(body).not.toContain('For Devin Review and CodeRabbit')
  })

  it('reviewThreads の問い合わせはページを送り、返信まで取る', () => {
    has('gh api graphql --paginate')
    has('reviewThreads(first:100, after:$endCursor)')
    has('pageInfo { hasNextPage endCursor }')
    has('comments(first:100) { totalCount')
    has('`coderabbitai[bot]`')
  })

  it('人が始めたスレッドでも、返信に bot の指摘があれば bot のスレッドに数える', () => {
    has('先頭だけでなく返信も見る')
    has('bot の指摘が1つでもあるスレッドは、始めたのが人でも「bot のスレッド」にする')
  })

  it('4a でも、確かめの記録を送って数え直してから review を投稿する', () => {
    const post = body.slice(body.indexOf('**Step 2 — Post.**'), body.indexOf('**Step 3 — Report.**'))
    expect(post).toContain('記録を送る → 「未解決・未対応の数（N）」を数え直す → 本文の件数の行を合わせる → review を投稿する')
    expect(post.indexOf('- 確かめの記録（')).toBeLessThan(post.indexOf('- New threads:'))
  })

  it('同じ login の記録はまねできると書き、今の head で確かめ直す', () => {
    has('ID も自分で書く物なので、まねできる')
    has('今回のレビュー役が今の head の現物で確かめ直すまで「未対応」')
  })
})

describe('review-pr skill の取得の道具', () => {
  const ASSETS = resolve('.agents/skills/review-pr/assets')

  type Failure = 'page1' | 'page2' | 'cut'
  const FAILURES: Failure[] = ['page1', 'page2', 'cut']
  const PARTIAL = '[{"body":"Refs o/z#9 https://example.com/partial"},{"body":"https://exa'

  // 本物の GitHub に触れないように、PATH の先頭へ偽の gh を置いて流す
  const run = (script: string, args: string[], prBody: string, failIssue = false, chain: Record<string, string> = {}, comments: unknown[] = [], broken: Record<string, Failure> = {}, leftover: Record<string, string> = {}, pages: Record<string, unknown[][]> = {}, parentIssues: Record<string, string> = {}, closing: string[] = []) => {
    const dir = mkdtempSync(join(tmpdir(), 'review-pr-'))
    const fake = `#!/usr/bin/env node
const a = process.argv.slice(2)
const jqAt = a.indexOf('--jq')
// 本物の gh は --paginate が無いと1ページ目しか返さない
const pagesOf = (k) => { const p = ${JSON.stringify(pages)}[k]; return p && (a.includes('--paginate') ? p : p.slice(0, 1)) }
const out = (v) => process.stdout.write(typeof v === 'string' ? v : JSON.stringify(v))
const repo = a[a.indexOf('--repo') + 1]
// 取得の失敗の形。1ページ目は誤りの本文、2ページ目は途中までの配列で、どちらも 1 で終わる。cut は途中で切れたのに 0 で終わる
const key = a[0] === 'api' ? a[1] : a[0] === 'issue' ? 'issue:' + a[2] : a[1]
const mode = ${JSON.stringify(broken)}[key]
if (mode) {
  out(mode === 'page1' ? '{"message":"Server Error"}' : ${JSON.stringify(PARTIAL)})
  // --jq は途中で切れた JSON を読めないので、cut でも 1 で終わる
  process.exit(mode === 'cut' && jqAt < 0 ? 0 : 1)
}
if (a[0] === 'pr' && a[1] === 'view') out({ title: 't', body: ${JSON.stringify(prBody)}, headRefOid: 'x', closingIssuesReferences: ${JSON.stringify(closing.map((ref) => { const [owner, name, number] = ref.split(/[/#]/); return { number: Number(number), repository: { name, owner: { login: owner } } } }))} })
else if (a[0] === 'issue') {
  if (${failIssue}) process.exit(1)
  out({ number: Number(a[2]), title: 'title of ' + repo, body: ${JSON.stringify(chain)}[a[2]] ?? '', state: 'OPEN' })
} else if (a[0] === 'api' && a[1].endsWith('/parent')) {
  // 親が無い Issue には本物の GitHub も 404 を返す。値が Not Found の時は、Issue が見えない時の 404
  const ref = ${JSON.stringify(parentIssues)}[a[1].split('/')[4]]
  if (ref && ref !== 'Not Found') {
    const [r, n] = ref.split('#')
    out({ number: Number(n), html_url: 'https://github.com/' + r + '/issues/' + n })
  } else {
    out({ message: ref ?? 'No parent issue found', status: '404' })
    process.exit(1)
  }
} else if (a[0] === 'api' && jqAt < 0 && pagesOf(a[1])) {
  // 本物の gh の --paginate と同じように、ページの配列を続けて出す
  for (const page of pagesOf(a[1])) out(page)
} else if (a[0] === 'api') {
  // 本物の gh と同じように、--jq の式はページごとに流す
  if (jqAt >= 0) for (const page of pagesOf(a[1]) ?? [[]]) out(require('node:child_process').execFileSync('jq', ['-rc', a[jqAt + 1]], { input: JSON.stringify(page), encoding: 'utf8' }))
  else out(a[1] === 'repos/o/r/issues/1/comments' ? ${JSON.stringify(comments)} : [])
}
`
    writeFileSync(join(dir, 'gh'), fake)
    chmodSync(join(dir, 'gh'), 0o755)
    // 前の回が出力先に残したファイル
    mkdirSync(join(dir, 'out'))
    for (const [name, text] of Object.entries(leftover)) writeFileSync(join(dir, 'out', name), text)
    const result = spawnSync('bash', [join(ASSETS, script), ...args, ...(script.startsWith('spec') ? [join(dir, 'out')] : [])], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    })
    rmSync(dir, { recursive: true, force: true })
    return result
  }

  it('owner/repo#番号 の短い形を linked issue に数え、URL の断片は数えない', () => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/other#88\n（o/third#5）\nこの PR は o/r#1')
    expect(result.stdout).toContain('o/other#88 — title of o/other')
    expect(result.stdout).toContain('o/third#5 — title of o/third')
    expect(result.stdout).toContain('linked issues: 2 件')
    const url = run('spec-fetch-coverage.sh', ['o/r', '1'], 'https://example.com/a/b#1')
    expect(url.stdout).toContain('linked issues: 0 件')
  })

  it.each([
    ['spec-fetch-coverage.sh', 'o/c#5 — title of o/c'],
    ['coverage-denominator.sh', '紐づくIssue: o/c#5 '],
  ])('%s は、本文に番号が無くても GitHub が紐づけた Issue を読む', (tool, row) => {
    const result = run(tool, ['o/r', '1'], '本文に番号は無い', false, {}, [], {}, {}, {}, {}, ['o/c#5'])
    expect(result.stdout).toContain(row)
  })

  it('別の repo の同じ番号の Issue は上書きし合わない', () => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/one#7 o/two#7')
    expect(result.stdout).toContain('o/one#7 — title of o/one')
    expect(result.stdout).toContain('o/two#7 — title of o/two')
  })

  it('取れなかった linked issue は抜けとして出す', () => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/other#88', true)
    expect(result.status).toBe(3)
    expect(result.stdout).toContain('o/other#88 | ❌ 取得できず')
  })

  it('2階層の先で取らなかった linked issue は抜けとして出す', () => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/a#1', false, { '1': 'o/b#2', '2': 'o/c#3' })
    expect(result.status).toBe(3)
    expect(result.stdout).toContain('o/c#3 | ❌ 未取得（2階層の先）')
  })

  it('番号だけの Refs #N は、書かれた場所の repo の issue として拾う', () => {
    const spec = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #351\nCloses: #352')
    expect(spec.stdout).toContain('o/r#351 — title of o/r')
    expect(spec.stdout).toContain('o/r#352 — title of o/r')
    const nested = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/other#5', false, { '5': 'Refs #9' })
    expect(nested.stdout).toContain('o/other#9 — title of o/other')
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #351')
    expect(denominator.stdout).toContain('紐づくIssue: o/r#351')
  })

  it.each([
    ['spec-fetch-coverage.sh', (ref: string) => `${ref} — title of`],
    ['coverage-denominator.sh', (ref: string) => `紐づくIssue: ${ref} `],
  ])('%s は、1行に並んだ番号の2つ目から先も拾う', (tool, row) => {
    const body = 'Refs: #362 #361\n- Refs: #55, #48\nRefs #7 o/x#2 #3'
    const result = run(tool, ['o/r', '1'], body)
    for (const ref of ['o/r#362', 'o/r#361', 'o/r#55', 'o/r#48', 'o/r#7', 'o/x#2', 'o/r#3']) {
      expect(result.stdout).toContain(row(ref))
    }
  })

  it.each([
    ['spec-fetch-coverage.sh', 'xyz/def#2 — title of xyz/def'],
    ['coverage-denominator.sh', '紐づくIssue: xyz/def#2 '],
  ])('%s は、「と」の直後に空白なしで書いた repo 名に「と」を混ぜない', (tool, row) => {
    const result = run(tool, ['o/r', '1'], 'Refs #1とxyz/def#2')
    expect(result.stdout).toContain(row)
    expect(result.stdout).not.toContain('とxyz/def#2 ')
  })

  it('出力先に残った前の回のファイルの URL は、未取得に数えない', () => {
    // main の版が書いた issue-5.json はファイル名が変わって上書きされないので、読むと消した URL が残る
    const old = '{"number":5,"title":"t","body":"https://example.com/removed-spec","state":"OPEN"}'
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], '', false, {}, [], {}, { 'issue-5.json': old, 'notes.json': old }, {}, {}, ['o/r#5'])
    expect(result.stdout).toContain('o/r#5 — title of o/r')
    expect(result.stdout).not.toContain('https://example.com/removed-spec')
    expect(result.status).toBe(0)
  })

  it('Issue の本文の 親 PBI: #N を linked issue に数える', () => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, { '5': '親 PBI: #185' })
    expect(result.stdout).toContain('o/r#185 — title of o/r')
  })

  it('CSS の transparent #123 は親 Issue に数えず、親 と Parent の番号は拾う', () => {
    const css = run('spec-fetch-coverage.sh', ['o/r', '1'], 'border-color: transparent #123;')
    expect(css.stdout).toContain('linked issues: 0 件')
    const parents = run('spec-fetch-coverage.sh', ['o/r', '1'], 'この親 #9\n(Parent: #7)\nparent #8')
    for (const n of [7, 8, 9]) expect(parents.stdout).toContain(`o/r#${n} — title of`)
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': 'border-color: transparent #123;' })
    expect(denominator.stdout).not.toContain('o/r#123')
  })

  it('linked issue のコメントだけに書いた参照も追う', () => {
    const pages = { 'repos/o/r/issues/5/comments': [[{ body: '本文' }], [{ body: 'Refs #7' }]] }
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, {}, [], {}, {}, pages)
    expect(result.stdout).toContain('o/r#7 — title of o/r')
    const deeper = { ...pages, 'repos/o/r/issues/7/comments': [[{ body: 'Refs #8' }]] }
    const gap = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, {}, [], {}, {}, deeper)
    expect(gap.stdout).toContain('| linked issue | o/r#8 | ❌ 未取得（2階層の先） |')
    expect(gap.status).toBe(3)
  })

  it('PR のコメントとレビューは、2ページ目の参照も拾う', () => {
    const pages = {
      'repos/o/r/issues/1/comments': [[{ body: '本文' }], [{ body: 'Refs #11' }]],
      'repos/o/r/pulls/1/comments': [[{ body: '本文' }], [{ body: 'Refs #12' }]],
      'repos/o/r/pulls/1/reviews': [[{ body: '本文' }], [{ body: 'Refs #13' }]],
    }
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], '本文', false, {}, [], {}, {}, pages)
    for (const n of [11, 12, 13]) expect(result.stdout).toContain(`o/r#${n} — title of`)
  })

  // 道具を1回流すたびに偽の gh と jq を何十回も起こすので、1つの試験で流すのは1回にする
  const URL_LINE = 'Refs https://github.com/o/a/issues/1 #2, https://github.com/o/b/issues/3#issuecomment-9 #4\nParent: https://github.com/o/c/issues/6 #8'
  const URL_REFS = ['o/a#1', 'o/r#2', 'o/b#3', 'o/r#4', 'o/c#6', 'o/r#8']

  it.each([
    ['spec-fetch-coverage.sh', 'PR の本文', URL_LINE, {}, ''],
    ['spec-fetch-coverage.sh', 'Issue の本文', 'Refs #5', { '5': URL_LINE }, ''],
    ['coverage-denominator.sh', 'PR の本文', URL_LINE, {}, '紐づくIssue: '],
    ['coverage-denominator.sh', 'Issue の本文', 'Refs #5', { '5': URL_LINE }, '親Issue: '],
  ] as [string, string, string, Record<string, string>, string][])('同じ行で Issue の URL の後に並んだ番号も拾う（%s、%s）', (script, _where, body, chain, label) => {
    const result = run(script, ['o/r', '1'], body, false, chain)
    for (const ref of URL_REFS) expect(result.stdout).toContain(label ? `${label}${ref} ` : `${ref} — title of`)
    expect(result.stdout).not.toContain('親Issue: o/r#5 ')
    if (label === '親Issue: ') expect(result.stdout).not.toContain('#issuecomment')
  })

  it('分母の親 Issue も、並んだ番号を全部数える', () => {
    const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': 'Refs: #362 #361' })
    expect(result.stdout).toContain('親Issue: o/r#362')
    expect(result.stdout).toContain('親Issue: o/r#361')
  })

  it('分母の親 Issue は、別の repo の番号と URL を repo ごと拾う', () => {
    const parents = 'Refs: #7 o/x#2 #3\nParent: o/y2#8\n親 #9\nhttps://github.com/o/z/issues/4\nRefs: o/x#5'
    const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': parents })
    for (const ref of ['o/r#7', 'o/x#2', 'o/r#3', 'o/y2#8', 'o/r#9', 'o/z#4', 'o/x#5']) {
      expect(result.stdout).toContain(`親Issue: ${ref} `)
    }
    expect(result.stdout).not.toContain('親Issue: o/r#5 ')
  })

  it('コメントだけが取れない linked issue は、本文を残して中の参照も追う', () => {
    const chain = { '5': 'Refs #7\nhttps://example.com/spec' }
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, chain, [], { 'repos/o/r/issues/5/comments': 'page1' })
    expect(result.stdout).toContain('| linked issue (body) | o/r#5 — title of o/r | ✅ fetched |')
    expect(result.stdout).toContain('| linked issue (comments) | o/r#5 | ❌ 取得できず |')
    expect(result.stdout).toContain('o/r#7 — title of o/r')
    expect(result.stdout).toContain('https://example.com/spec')
    expect(result.status).toBe(3)
  })

  it.each(FAILURES)('PR のコメントとレビューの取得の失敗（%s）は抜けにし、ほかの URL と参照を残す', (mode) => {
    for (const [path, label] of [
      ['repos/o/r/issues/1/comments', 'PR 会話コメント'],
      ['repos/o/r/pulls/1/comments', 'PR インラインコメント'],
      ['repos/o/r/pulls/1/reviews', 'PR レビュー'],
    ] as const) {
      const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'https://example.com/in-body', false, {}, [], { [path]: mode })
      expect(result.stdout, label).toContain(`| ${label} | o/r#1 | ❌ 取得できず |`)
      expect(result.stdout, label).toContain('https://example.com/in-body')
      if (mode !== 'page1') {
        expect(result.stdout, label).toContain('https://example.com/partial')
        expect(result.stdout, label).toContain('o/z#9 — title of o/z')
      }
      expect(result.status, label).toBe(3)
    }
  })

  it.each(FAILURES)('linked issue のコメントの取得の失敗（%s）は抜けにし、取れた分の URL を残す', (mode) => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, {}, [], { 'repos/o/r/issues/5/comments': mode })
    expect(result.stdout).toContain('| linked issue (comments) | o/r#5 | ❌ 取得できず |')
    if (mode !== 'page1') expect(result.stdout).toContain('https://example.com/partial')
    expect(result.status).toBe(3)
  })

  it.each(FAILURES)('diff・linked issue の本文・PR 本体の取得の失敗（%s）は、取れた事にしない', (mode) => {
    const issue = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, {}, [], { 'issue:5': mode })
    expect(issue.stdout).toContain('| linked issue | o/r#5 | ❌ 取得できず |')
    expect(issue.status).toBe(3)
    const view = run('spec-fetch-coverage.sh', ['o/r', '1'], '本文', false, {}, [], { view: mode })
    expect(view.status).toBe(1)
    // diff は JSON でないので、途中で切れて 0 で終わる形は見分けられない
    if (mode === 'cut') return
    const diff = run('spec-fetch-coverage.sh', ['o/r', '1'], '本文', false, {}, [], { diff: mode })
    expect(diff.stdout).toContain('| PR body + diff | o/r#1 — t | ❌ diff を取得できず |')
    expect(diff.status).toBe(3)
  })

  it('Refs の番号が / や 、 で区切られていても、2件目から先も拾う', () => {
    const body = 'Refs #66 / #72 / #176\nRefs #81、#82/#83'
    const spec = run('spec-fetch-coverage.sh', ['o/r', '1'], body)
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], body)
    for (const n of [66, 72, 176, 81, 82, 83]) {
      expect(spec.stdout).toContain(`o/r#${n} — title of`)
      expect(denominator.stdout).toContain(`紐づくIssue: o/r#${n} `)
    }
    const parents = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': 'Refs: #7 / #8、#9' })
    for (const n of [7, 8, 9]) expect(parents.stdout).toContain(`親Issue: o/r#${n} `)
  })

  it('出力先に前の回のファイルが残っていても、今回取っていない linked issue は取れた事にしない', () => {
    const leftover = { 'issue-o__c-3.json': '{"title":"前の回の題","body":""}', 'issue-o__c-3-comments.json': '[]' }
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs o/a#1', false, { '1': 'o/b#2', '2': 'o/c#3' }, [], {}, leftover)
    expect(result.stdout).toContain('| linked issue | o/c#3 | ❌ 未取得（2階層の先） |')
    expect(result.stdout).not.toContain('前の回の題')
    expect(result.status).toBe(3)
  })

  it('bot の設定画面の URL は未取得に数えず、ほかの外部 URL は数える', () => {
    const bot = {
      body: 'https://chatgpt.com/codex/cloud/settings/general https://chatgpt.com/settings/code-review',
      performed_via_github_app: { external_url: 'https://www.chatgpt.com' },
    }
    const only = run('spec-fetch-coverage.sh', ['o/r', '1'], '本文', false, {}, [bot])
    expect(only.stdout).toContain('未取得の項目: 0 件')
    expect(only.status).toBe(0)
    const other = run('spec-fetch-coverage.sh', ['o/r', '1'], 'https://chatgpt.com/share/abc', false, {}, [bot])
    expect(other.stdout).toContain('未取得の項目: 1 件')
  })

  it('分母を全部出せた時は、読む物があっても 0 で終わる', () => {
    const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs o/other#88')
    expect(result.stdout).toContain('紐づくIssue: o/other#88')
    expect(result.status).toBe(0)
  })

  it('分母のコメントの件数は、全ページを足して数える', () => {
    const pages = { 'repos/o/r/issues/1/comments': [[{}, {}, {}], [{}, {}]] }
    const result = run('coverage-denominator.sh', ['o/r', '1'], '本文', false, {}, [], {}, {}, pages)
    expect(result.stdout).toContain('会話コメント: 5件')
    expect(result.status).toBe(0)
  })

  it.each([
    'repos/o/r/pulls/1/comments',
    'repos/o/r/issues/1/comments',
    'repos/o/r/issues/5/comments',
    'repos/o/r/issues/7/comments',
  ])('分母の件数の取得の失敗（%s）は、? 件にして 1 で終わる', (path) => {
    for (const mode of FAILURES) {
      const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': 'Refs #7' }, [], { [path]: mode })
      expect(result.stdout, mode).toContain('?件')
      expect(result.status, mode).toBe(1)
    }
  })

  it('Refs の無い / 区切りの owner/repo#番号 も2件目から拾い、URL の断片は数えない', () => {
    const body = 'o/a#7/o/b#8/o/c#9\nhttps://example.com/x/y#1'
    const spec = run('spec-fetch-coverage.sh', ['o/r', '1'], body)
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], body)
    for (const ref of ['o/a#7', 'o/b#8', 'o/c#9']) {
      expect(spec.stdout).toContain(`${ref} — title of`)
      expect(denominator.stdout).toContain(`紐づくIssue: ${ref} `)
    }
    expect(spec.stdout).toContain('linked issues: 3 件')
    expect(denominator.stdout).not.toContain('紐づくIssue: x/y#1')
  })

  it.each(FAILURES)('分母の PR と Issue の本体の取得の失敗（%s）は 1 で終わる', (mode) => {
    for (const key of ['view', 'issue:5']) {
      const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, {}, [], { [key]: mode })
      expect(result.status, key).toBe(1)
    }
  })

  it.each(['page2', 'cut'] as const)('linked issue の本体が途中で切れて（%s）も、中の URL を表に残す', (mode) => {
    const result = run('spec-fetch-coverage.sh', ['o/r', '1'], 'Refs #5', false, {}, [], { 'issue:5': mode })
    expect(result.stdout).toContain('| linked issue | o/r#5 | ❌ 取得できず |')
    expect(result.stdout).toContain('https://example.com/partial')
    expect(result.status).toBe(3)
  })

  it('Refs の番号の後ろに括弧の説明があっても次の番号を拾い、説明の中の番号は拾わない', () => {
    const body = 'Refs #11（説明）、#2\n- Refs: #3 (x, #4), #5\nRefs #6（外（内 #4））、#7\nRefs #258（実機の確かめ #275 が残るので閉じない）'
    const spec = run('spec-fetch-coverage.sh', ['o/r', '1'], body)
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], body)
    for (const n of [11, 2, 3, 5, 6, 7, 258]) {
      expect(spec.stdout).toContain(`o/r#${n} — title of`)
      expect(denominator.stdout).toContain(`紐づくIssue: o/r#${n} `)
    }
    expect(spec.stdout).toContain('linked issues: 7 件')
    for (const n of [4, 275]) expect(denominator.stdout).not.toContain(`o/r#${n} `)
  })

  it('分母も PR の本文の 親 PBI: #N と Parent: #N を数える', () => {
    const result = run('coverage-denominator.sh', ['o/r', '1'], '親 PBI: #12\nParent: #7 / #8\ntransparent #123')
    for (const n of [12, 7, 8]) expect(result.stdout).toContain(`紐づくIssue: o/r#${n} `)
    expect(result.stdout).not.toContain('o/r#123')
  })

  const withParents = (script: string, body: string, parents: Record<string, string>, broken: Record<string, Failure> = {}, chain: Record<string, string> = {}) =>
    run(script, ['o/r', '1'], body, false, chain, [], broken, {}, {}, parents)

  it.each([
    ['Closes #277', { '277': 'o/r#254' }, ['o/r#254']],
    ['Refs #267 — 実機での確認が残る', { '267': 'o/r#256' }, ['o/r#256']],
    ['Refs #263\nRefs #267\nRefs #271', { '263': 'o/r#255', '267': 'o/r#256', '271': 'o/r#257' }, ['o/r#255', 'o/r#256', 'o/r#257']],
    ['Refs #361', { '361': 'o/r#55' }, ['o/r#55']],
    ['Refs #66 / #72 / #176', { '176': 'o/x#173' }, ['o/x#173']],
  ] as [string, Record<string, string>, string[]][])('本文に書いていない親を API から足す（%s）', (body, parents, expected) => {
    const spec = withParents('spec-fetch-coverage.sh', body, parents)
    const denominator = withParents('coverage-denominator.sh', body, parents)
    for (const ref of expected) {
      expect(spec.stdout).toContain(`${ref} — title of`)
      expect(denominator.stdout).toContain(`親Issue: ${ref} `)
    }
    expect(spec.status).toBe(0)
    expect(denominator.status).toBe(0)
  })

  it.each(['page1', 'cut', 'Not Found'] as const)('親の取得の失敗（%s）は、親が無い扱いにしない', (mode) => {
    const parents: Record<string, string> = mode === 'Not Found' ? { '5': mode } : {}
    const broken: Record<string, Failure> = mode === 'Not Found' ? {} : { 'repos/o/r/issues/5/parent': mode }
    const spec = withParents('spec-fetch-coverage.sh', 'Refs #5', parents, broken)
    expect(spec.stdout).toContain('| linked issue (parent) | o/r#5 | ❌ 取得できず |')
    expect(spec.status).toBe(3)
    const denominator = withParents('coverage-denominator.sh', 'Refs #5', parents, broken)
    expect(denominator.stdout).toContain('o/r#5 の親を取得できない')
    expect(denominator.status).toBe(1)
  })

  it('分母は Issue の本文の Refs の番号の後ろに括弧の説明があっても、次の番号を拾う', () => {
    const chain = { '5': 'Refs: #7（説明）、#8\n[資料](https://github.com/o/z/issues/4)' }
    const result = withParents('coverage-denominator.sh', 'Refs #5', {}, {}, chain)
    for (const ref of ['o/r#7', 'o/r#8', 'o/z#4']) expect(result.stdout).toContain(`親Issue: ${ref} `)
  })

  it.each([
    'Refs #11 と #12',
    'Refs #11・#12',
    'Refs #11（説明）と #12',
    'Refs：#11、#12',
    '親: #11（説明）、#12',
    'Parent: #11 (x)・#12',
    '親 #11と#12',
  ])('PR の本文の並んだ番号は、区切りと説明があっても2件目を拾う（%s）', (body) => {
    const spec = run('spec-fetch-coverage.sh', ['o/r', '1'], body)
    const denominator = run('coverage-denominator.sh', ['o/r', '1'], body)
    for (const n of [11, 12]) {
      expect(spec.stdout).toContain(`o/r#${n} — title of`)
      expect(denominator.stdout).toContain(`紐づくIssue: o/r#${n} `)
    }
  })

  it('分母の親 Issue も、と や ・ で区切った番号を全部数える', () => {
    const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs #5', false, { '5': '親: #7 と #8・#9' })
    for (const n of [7, 8, 9]) expect(result.stdout).toContain(`親Issue: o/r#${n} `)
  })

  it('分母に取れない物がある時は 1 で終わる', () => {
    const result = run('coverage-denominator.sh', ['o/r', '1'], 'Refs o/other#88', true)
    expect(result.status).toBe(1)
  })
})
