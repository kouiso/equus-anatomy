import assert from 'node:assert/strict'
import test from 'node:test'

import { decide, keyOf, runOf } from './fad-release.mjs'

// 並びごとの結果は .github/ci/run.test.mjs が、deliver.yml の step をそのまま動かして確かめる。ここでは窓口との話し方を見る
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const note = (text) => ({ name: 'projects/123/apps/x/releases/r', releaseNotes: { text } })

test('目印は最後の行だけから読む', () => {
  assert.equal(keyOf(note(`x\n\ncommit: ${A}\n`)), A)
  assert.equal(keyOf(note(`commit: ${A}\n\ncommit: ${B}/99`)), `${B}/99`)
  for (const text of ['', `${A} の直し`, `commit: ${A}\n\nx`, `commit: ${A.slice(1)}`, `commit: ${A}/`, `> commit: ${A}`]) assert.equal(keyOf(note(text)), undefined, text)
  assert.equal(keyOf({ name: 'd' }), undefined)
})

test('実行の番号は目印のすぐ上の行だけから読む', () => {
  assert.equal(runOf(note(`x\n\nrun: 12\ncommit: ${A}`)), 12)
  for (const text of ['', `commit: ${A}`, `run: 12\n\ncommit: ${A}`, `run: 12\nx\ncommit: ${A}`, `run: \ncommit: ${A}`]) assert.ok(Number.isNaN(runOf(note(text))), text)
})

test('FAD の最新の1つを読み、GitHub には FAD の token を渡さない', async () => {
  const calls = []
  const answers = [{ releases: [note(`commit: ${B}`)] }, { status: 'behind' }, {}]
  const fetchImpl = async (url, init) => {
    calls.push({ url: new URL(String(url)), method: init.method ?? 'GET', body: init.body, auth: init.headers.Authorization })
    return { ok: true, json: async () => answers.shift() }
  }
  const verdict = await decide({ app: '1:123:android:abc', group: 'g', key: A, target: 'prod', repository: 'o/r', token: 'fad', githubToken: 'gh', fetchImpl })
  assert.equal(verdict, 'newer')
  assert.match(calls[0].url.pathname, /\/projects\/123\/apps\/1:123:android:abc\/releases$/)
  assert.equal(calls[0].url.searchParams.get('orderBy'), 'createTime desc')
  assert.equal(`${calls[1].url.host}${calls[1].url.pathname}`, `api.github.com/repos/o/r/compare/${B}...${A}`)
  assert.match(calls[2].url.pathname, /\/releases\/r:distribute$/)
  assert.deepEqual([calls[2].method, calls[2].body], ['POST', '{"groupAliases":["g"]}'])
  assert.deepEqual(calls.map((c) => c.auth), ['Bearer fad', 'Bearer gh', 'Bearer fad'])
})

test('空のページに続きがある時は、リリースが無い事にしない', async () => {
  const read = (page) => decide({ app: '1:123:ios:abc', group: 'g', key: A, target: 'prod', repository: 'o/r', token: 't', githubToken: 't', fetchImpl: async () => ({ ok: true, json: async () => page }) })
  assert.equal(await read({}), 'new')
  await assert.rejects(read({ nextPageToken: 'p2' }), /読めない/)
})
