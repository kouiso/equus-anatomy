// 配布の前に、行き先（Firebase App Distribution のアプリとグループ）を決めて $GITHUB_OUTPUT へ出す。
// アプリの ID の正本は app.json。
//
// 足りない物は1件目で止まらず全部調べ、$DELIVER_MISSING のファイルへ「OS<TAB>名前」で足す。止めるかは呼ぶ側が決める。
//
// usage: FAD_TARGET=prod|stg FAD_PLATFORM=android|ios|both GITHUB_REF_NAME=main node scripts/fad-target.mjs
//   FAD_ACCESS_TOKEN: グループが実在するかも見る
//   FAD_DRY_RUN=true: 何も配らない実行。枝からでも本番の ID を出す
//   FAD_OFFLINE=true: Firebase に聞かず、ID とグループだけを出す
import { appendFileSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { lookupAppId } from './fad-app.mjs'

const FIREBASE_PROJECT = 'equus-anatomy'
const GROUPS = {
  // OS ごとに分ける。共通グループだと、iOS しか使わない人にも Android 版の通知が届く
  prod: { android: 'equus-testers-android', ios: 'equus-testers-ios' },
  stg: { android: 'stg-testers', ios: 'stg-testers' },
}

/** target・ref・app.json の内容から、期待する ID とグループを決める */
export function planTarget({ target, platform, ref, expo, dryRun = false }) {
  if (!Object.hasOwn(GROUPS, target)) throw new Error(`target が不正: '${target}' (stg|prod)`)
  if (!['android', 'ios', 'both'].includes(platform)) throw new Error(`platform が不正: '${platform}' (android|ios|both)`)
  // 本番のテスターへは main に入ったコードだけを出す。stg は検証用なので枝からも出せる
  if (target === 'prod' && ref !== 'main' && !dryRun) throw new Error(`本番の配布は main からのみ (ref=${ref})`)
  const suffix = target === 'stg' ? '.stg' : ''
  const ids = { android: expo.android.package + suffix, ios: expo.ios.bundleIdentifier + suffix }
  const platforms = platform === 'both' ? ['android', 'ios'] : [platform]
  return platforms.map((os) => ({ os, id: ids[os], group: GROUPS[target][os] }))
}

/** FAD にグループが実在するか。無ければ理由を返し、読めない時は投げる */
export async function missingGroup(projectNumber, group, token, fetchImpl = fetch) {
  const res = await fetchImpl(`https://firebaseappdistribution.googleapis.com/v1/projects/${projectNumber}/groups/${group}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (res.status === 404) return `FAD のグループ ${group}`
  if (!res.ok) throw new Error(`FAD のグループ ${group} を読めない（HTTP ${res.status}）`)
  return ''
}

async function main() {
  const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'))
  const plan = planTarget({
    target: process.env.FAD_TARGET,
    platform: process.env.FAD_PLATFORM ?? 'both',
    ref: process.env.GITHUB_REF_NAME,
    expo,
    dryRun: process.env.FAD_DRY_RUN === 'true',
  })
  const token = process.env.FAD_ACCESS_TOKEN
  for (const { os, id, group } of plan) {
    const missing = []
    let appId = ''
    if (process.env.FAD_OFFLINE !== 'true') {
      try {
        appId = lookupAppId(FIREBASE_PROJECT, os, id)
        const reason = token ? await missingGroup(appId.split(':')[1], group, token) : ''
        if (reason) missing.push(reason)
      } catch (error) {
        missing.push(error.message)
      }
    }
    console.log(`${os}: ${id} → ${group}`)
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${os}_id=${id}\n${os}_app=${appId}\n${os}_group=${group}\n`)
    }
    if (missing.length === 0) continue
    if (!process.env.DELIVER_MISSING) throw new Error(missing.join(' / '))
    appendFileSync(process.env.DELIVER_MISSING, missing.map((x) => `${os}\t${x}\n`).join(''))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await main()
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
