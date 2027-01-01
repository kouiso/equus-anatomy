// 同じコミットを配った記録が FAD にあれば、新しいリリースを作らず、その宛先だけを付け直す。
//
// WHY: 途中で落ちた配布を再実行すると、ビルドからやり直して同じコミットのリリースが2つ並ぶ。
// 目印はリリースノートの最後の行（deliver.yml が書く）。upload の後、宛先を付ける前に落ちた時も、
// 宛先の付け直しで続きから終わる。目印を書く前に落ちた時だけは見つけられず、もう1つ作られる。
//
// usage（FAD_ACCESS_TOKEN に Google の access token）: node scripts/fad-release.mjs <app id> <グループ> <目印>
// $GITHUB_OUTPUT に reused=true|false を出す。応答には配布物の URL が入るので、ログへは出さない。
import { appendFileSync } from 'node:fs'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const API = 'https://firebaseappdistribution.googleapis.com/v1'

/** リリースノートに書く目印の行 */
export const markerLine = (key) => `commit: ${key}`

/** 目印の行が一字一句同じリリースを選ぶ */
export function pickRelease(releases, key) {
  return releases.find((r) => (r.releaseNotes?.text ?? '').split('\n').some((line) => line.trim() === markerLine(key)))
}

async function call(fetchImpl, token, url, init = {}) {
  const res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error(`FAD の窓口が HTTP ${res.status} を返した`)
  return res.json()
}

/** 見つけて宛先を付け直したら true、無ければ false */
export async function reuseRelease({ app, group, key, token, fetchImpl = fetch }) {
  const parent = `projects/${app.split(':')[1]}/apps/${app}`
  let pageToken = ''
  do {
    const url = new URL(`${API}/${parent}/releases`)
    url.searchParams.set('pageSize', '100')
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const page = await call(fetchImpl, token, url)
    const found = pickRelease(page.releases ?? [], key)
    if (found) {
      await call(fetchImpl, token, `${API}/${found.name}:distribute`, {
        method: 'POST',
        body: JSON.stringify({ groupAliases: [group] }),
      })
      return true
    }
    pageToken = page.nextPageToken ?? ''
  } while (pageToken)
  return false
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [app, group, key] = process.argv.slice(2)
    const token = process.env.FAD_ACCESS_TOKEN
    if (!/^1:\d+:(android|ios):\w+$/.test(app ?? '') || !group || !key) throw new Error('usage: fad-release.mjs <app id> <グループ> <目印>')
    if (!token) throw new Error('FAD_ACCESS_TOKEN が無い')
    const reused = await reuseRelease({ app, group, key, token })
    console.log(reused ? '同じコミットのリリースがあるので、宛先だけを付け直した' : '同じコミットのリリースは無い')
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `reused=${reused}\n`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
