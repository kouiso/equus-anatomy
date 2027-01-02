// FAD にある最新のリリースと自分のコミットを比べ、配ってよいかを決める。アップロードの直前に、OS ごとに1回だけ動かす。
//
// WHY: 「新しい配布があるか」を実行の記録から推測すると、人が流した配布・再実行・途中で落ちた配布のどれかを必ず見落とす。
// テスターの手元に届くのは FAD の最新のリリースなので、それだけを見る。push・人・再実行・AUTO_DELIVER で判定を変えない。
// 比べる相手は最新の1つだけ。古いリリースの宛先を付け直しても、テスターの手元の版は変わらない。
//
//   verdict=new    自分の方が新しいか、リリースが1つも無い。配る
//   verdict=same   最新が自分のコミット。作り直さず、宛先だけを付け直す
//   verdict=newer  最新が自分より新しい。配らない。宛先を付ける前に落ちた時のために、最新の宛先は付け直す
//   それ以外（コミットを読めない・枝分かれ・窓口の失敗）は、何も決めずに赤で終わる
//
// 同じ OS の配布を同時に動かさない事は deliver.yml の concurrency が守る。
//
// usage（FAD_ACCESS_TOKEN に Google の、GH_TOKEN に GitHub の token）: node scripts/fad-release.mjs <app id> <グループ> <目印>
// 応答には配布物の URL が入るので、ログへは出さない。
import { appendFileSync } from 'node:fs'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const API = 'https://firebaseappdistribution.googleapis.com/v1'

/**
 * リリースノートの最後の行（deliver.yml が書く）から目印を読む。本文が別の目印を引用していても選ばない。
 * 端末を足す配布の目印は「コミット/実行の番号」
 */
export function keyOf(release) {
  const last = (release.releaseNotes?.text ?? '').trimEnd().split('\n').at(-1).trim()
  return last.match(/^commit: ([0-9a-f]{40}(?:\/\d+)?)$/)?.[1]
}

async function call(fetchImpl, who, token, url, init = {}) {
  const res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error(`${who} の窓口が HTTP ${res.status} を返したので配らない`)
  return res.json()
}

/** 上の verdict を返す。決められない時は投げる */
export async function decide({ app, group, key, target, repository, token, githubToken, fetchImpl = fetch }) {
  const url = new URL(`${API}/projects/${app.split(':')[1]}/apps/${app}/releases`)
  url.searchParams.set('pageSize', '1')
  url.searchParams.set('orderBy', 'createTime desc')
  const page = await call(fetchImpl, 'FAD', token, url)
  const latest = page.releases?.[0]
  if (!latest) {
    if (page.nextPageToken) throw new Error('FAD の最新のリリースを読めないので配らない')
    return 'new'
  }
  const latestKey = keyOf(latest)
  if (!latestKey) throw new Error('FAD の最新のリリースにコミットの行が無く、どちらが新しいか決められないので配らない。直し方は doc/store/README.md')

  const [mine, theirs] = [key, latestKey].map((x) => x.split('/')[0])
  let verdict = 'same'
  if (mine === theirs) {
    // 端末を足す実行は、同じコミットを新しい端末入りで配り直すのが目的
    if (key.includes('/') && key !== latestKey) return 'new'
  } else {
    const { status } = await call(fetchImpl, 'GitHub', githubToken, `https://api.github.com/repos/${repository}/compare/${theirs}...${mine}?per_page=1`)
    if (status === 'ahead') return 'new'
    // stg は main に入る前の枝からも流すので、枝分かれが普通にある。本番では、どちらが新しいか決められない
    if (status === 'diverged' && target === 'stg') return 'new'
    if (status !== 'behind') throw new Error(`FAD の最新のリリース（${theirs.slice(0, 7)}）と、この実行のコミットが一直線に並んでいないので配らない`)
    verdict = 'newer'
  }
  await call(fetchImpl, 'FAD', token, `${API}/${latest.name}:distribute`, { method: 'POST', body: JSON.stringify({ groupAliases: [group] }) })
  return verdict
}

const messages = {
  new: '',
  same: '新しく作っていない（このコミットは FAD にある。宛先だけを付け直した）',
  newer: '配っていない（FAD に、このコミットより新しい版がある）',
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const [app, group, key] = process.argv.slice(2)
    const { FAD_ACCESS_TOKEN: token, GH_TOKEN: githubToken, GITHUB_REPOSITORY: repository, TARGET: target, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env
    if (!/^1:\d+:(android|ios):\w+$/.test(app ?? '') || !group || !/^[0-9a-f]{40}(\/\d+)?$/.test(key ?? '')) throw new Error('usage: fad-release.mjs <app id> <グループ> <目印>')
    if (!token || !githubToken || !repository || !target) throw new Error('FAD_ACCESS_TOKEN・GH_TOKEN・GITHUB_REPOSITORY・TARGET のどれかが無い')
    const verdict = await decide({ app, group, key, target, repository, token, githubToken })
    const message = messages[verdict]
    if (message) console.log(`${verdict === 'newer' ? '::warning::' : ''}${message}`)
    if (message && GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `- ${app.split(':')[2] === 'ios' ? 'iOS' : 'Android'}: ${message}\n`)
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `verdict=${verdict}\n`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
