// 配布の前に、行き先（Firebase App Distribution のアプリとグループ）を決めて $GITHUB_OUTPUT へ出す。
// アプリの ID の正本は app.json。
//
// usage: FAD_TARGET=prod|stg FAD_PLATFORM=android|ios|both GITHUB_REF_NAME=main FIREBASE_TOKEN=... \
//          node scripts/fad-target.mjs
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
export function planTarget({ target, platform, ref, expo }) {
  if (!Object.hasOwn(GROUPS, target)) throw new Error(`target が不正: '${target}' (stg|prod)`)
  if (!['android', 'ios', 'both'].includes(platform)) throw new Error(`platform が不正: '${platform}' (android|ios|both)`)
  // 本番のテスターへは main に入ったコードだけを出す。stg は検証用なので枝からも出せる
  if (target === 'prod' && ref !== 'main') throw new Error(`本番の配布は main からのみ (ref=${ref})`)
  const suffix = target === 'stg' ? '.stg' : ''
  const ids = { android: expo.android.package + suffix, ios: expo.ios.bundleIdentifier + suffix }
  const platforms = platform === 'both' ? ['android', 'ios'] : [platform]
  return platforms.map((os) => ({ os, id: ids[os], group: GROUPS[target][os] }))
}

function main() {
  const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'))
  const plan = planTarget({
    target: process.env.FAD_TARGET,
    platform: process.env.FAD_PLATFORM ?? 'both',
    ref: process.env.GITHUB_REF_NAME,
    expo,
  })
  for (const { os, id, group } of plan) {
    const appId = lookupAppId(FIREBASE_PROJECT, os, id)
    console.log(`${os}: ${id} → ${group}`)
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${os}_id=${id}\n${os}_app=${appId}\n${os}_group=${group}\n`)
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main()
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
