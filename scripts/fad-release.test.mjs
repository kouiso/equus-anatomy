import assert from 'node:assert/strict'
import test from 'node:test'

import { markerLine, pickRelease, reuseRelease } from './fad-release.mjs'

const app = '1:123:android:abc'
const release = (name, text) => ({ name, releaseNotes: { text } })
function fakeFetch(pages) {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body })
    return { ok: true, json: async () => (init.method === 'POST' ? {} : pages.shift()) }
  }
  return { calls, fetchImpl }
}

test('最後の行の目印が同じリリースだけを選ぶ', () => {
  const list = [release('a', 'sha1 の直し'), release('q', `${markerLine('sha1')}\n\n${markerLine('sha2')}`), release('c', `x\n\n${markerLine('sha1')}\n`)]
  assert.equal(pickRelease(list, 'sha1').name, 'c')
  assert.equal(pickRelease(list, 'sha'), undefined)
  assert.equal(pickRelease([{ name: 'd' }], 'sha1'), undefined)
})

test('端末を足した配布も同じコミットと見て新しい方を選び、端末を足す実行は自分の物だけを選ぶ', () => {
  const list = [release('synced', `x\n\n${markerLine('sha1/99')}`), release('first', `x\n\n${markerLine('sha1')}`)]
  assert.equal(pickRelease(list, 'sha1').name, 'synced')
  assert.equal(pickRelease(list.toReversed(), 'sha1').name, 'first')
  assert.equal(pickRelease(list, 'sha1/99').name, 'synced')
  assert.equal(pickRelease(list, 'sha1/98'), undefined)
})

test('次のページにある同じコミットも見つけ、宛先だけを付け直す', async () => {
  const { calls, fetchImpl } = fakeFetch([
    { releases: [release('a', 'x')], nextPageToken: 'p2' },
    { releases: [release('projects/123/apps/x/releases/r', markerLine('sha1'))] },
  ])
  assert.equal(await reuseRelease({ app, group: 'g', key: 'sha1', token: 't', fetchImpl }), true)
  assert.match(calls[0].url, /\/projects\/123\/apps\/1:123:android:abc\/releases\?/)
  assert.match(calls[1].url, /pageToken=p2/)
  // 新しい順に並べるので、最初に見つけた物が一番新しい
  for (const call of calls.slice(0, 2)) assert.equal(new URL(call.url).searchParams.get('orderBy'), 'createTime desc')
  assert.match(calls[2].url, /\/releases\/r:distribute$/)
  assert.deepEqual([calls[2].method, calls[2].body], ['POST', '{"groupAliases":["g"]}'])
})

test('無ければ何も書き込まず、読めない時は無い事にしない', async () => {
  const { calls, fetchImpl } = fakeFetch([{}])
  assert.equal(await reuseRelease({ app, group: 'g', key: 'sha1', token: 't', fetchImpl }), false)
  assert.deepEqual(calls.map((c) => c.method), ['GET'])
  const failing = async () => ({ ok: false, status: 403 })
  await assert.rejects(reuseRelease({ app, group: 'g', key: 'sha1', token: 't', fetchImpl: failing }), /HTTP 403/)
})
