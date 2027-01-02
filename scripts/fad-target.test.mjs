import assert from 'node:assert/strict'
import test from 'node:test'

import { pickAppId } from './fad-app.mjs'
import { missingGroup, planTarget } from './fad-target.mjs'

const expo = { android: { package: 'com.example.app' }, ios: { bundleIdentifier: 'com.example.app' } }

test('本番は main だけ、OS ごとのグループへ', () => {
  assert.deepEqual(planTarget({ target: 'prod', platform: 'both', ref: 'main', expo }), [
    { os: 'android', id: 'com.example.app', group: 'equus-testers-android' },
    { os: 'ios', id: 'com.example.app', group: 'equus-testers-ios' },
  ])
  assert.throws(() => planTarget({ target: 'prod', platform: 'both', ref: 'feat/x', expo }), /main からのみ/)
  // 何も配らない実行だけは、枝からでも本番の ID を出せる
  assert.equal(planTarget({ target: 'prod', platform: 'ios', ref: '358/merge', expo, dryRun: true })[0].id, 'com.example.app')
})

test('stg は枝からも出せて、別の ID と検証用のグループになる', () => {
  assert.deepEqual(planTarget({ target: 'stg', platform: 'ios', ref: 'feat/x', expo }), [
    { os: 'ios', id: 'com.example.app.stg', group: 'stg-testers' },
  ])
})

test('知らない target と platform は止める', () => {
  assert.throws(() => planTarget({ target: 'toString', platform: 'both', ref: 'main', expo }), /target が不正/)
  assert.throws(() => planTarget({ target: 'prod', platform: 'web', ref: 'main', expo }), /platform が不正/)
})

test('ID が完全に一致するアプリだけを選ぶ', () => {
  const list = (result) => JSON.stringify({ status: 'success', result })
  const android = [
    { appId: 'stg', packageName: 'com.example.app.stg' },
    { appId: 'prod', packageName: 'com.example.app' },
  ]
  assert.equal(pickAppId(list(android), 'com.example.app'), 'prod')
  assert.equal(pickAppId(list([{ appId: 'ios', bundleId: 'com.example.app' }]), 'com.example.app'), 'ios')
  assert.throws(() => pickAppId(list([]), 'com.example.app'), /アプリが無い/)
})

test('認証切れや壊れた出力を、アプリ無しと取り違えない', () => {
  assert.throws(() => pickAppId(JSON.stringify({ status: 'error', error: '401' }), 'x'), /取れない: 401/)
  assert.throws(() => pickAppId('', 'x'), /読めない/)
})

test('グループが無い時は名前を返し、読めない時は有る事にしない', async () => {
  const status = (code) => async () => ({ status: code, ok: code === 200 })
  assert.equal(await missingGroup('1', 'g', 't', status(200)), '')
  assert.match(await missingGroup('1', 'g', 't', status(404)), /グループ g/)
  await assert.rejects(missingGroup('1', 'g', 't', status(403)), /HTTP 403/)
})
