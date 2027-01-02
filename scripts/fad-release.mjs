// FAD にある最新のリリースと自分のコミットを比べ、配ってよいかを決める。アップロードの直前に、OS ごとに1回だけ動かす。
//
// WHY: 「新しい配布があるか」を実行の記録から推測すると、人が流した配布・再実行・途中で落ちた配布のどれかを必ず見落とす。
// テスターの手元に届くのは FAD の最新のリリースなので、それだけを見る。push・人・再実行・AUTO_DELIVER で判定を変えない。
// 比べる相手は最新の1つだけ。古いリリースの宛先を付け直しても、テスターの手元の版は変わらない。
//
//   verdict=new    自分の方が新しいか、リリースが1つも無い。配る
//   verdict=same   最新が自分のコミット。作り直さず、宛先だけを付け直す
//   verdict=newer  最新が自分より新しい。配らない。宛先を付ける前に落ちた時のために、最新の宛先は付け直す
//   それ以外（コミットを読めない・枝分かれ・Android の番号が小さい・窓口の失敗）は、何も決めずに赤で終わる
//
// stg の枝分かれだけは、後から流した実行なら配る。rebase でコミットの並びが切れた古い実行と、わざと配る別の枝は、
// コミットでは見分けられない。再実行しても変わらない実行の番号（GITHUB_RUN_NUMBER）で、どちらを後に流したかを見る。
//
// 配った直後には confirm で読み直す。同じ中身のファイルだと、CLI は新しいリリースを作らずに成功で終わる。
//
// 同じ OS の配布を同時に動かさない事は deliver.yml の concurrency が守る。
//
// usage（FAD_ACCESS_TOKEN に Google の、GH_TOKEN に GitHub の token）:
//   node scripts/fad-release.mjs <app id> <グループ> <目印> [ビルド番号。Android では必須]
//   node scripts/fad-release.mjs confirm <app id> <目印> <ビルド番号>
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

/** 目印のすぐ上の行（deliver.yml が書く）から、配った実行の番号を読む */
export function runOf(release) {
  const line = (release.releaseNotes?.text ?? '').trimEnd().split('\n').at(-2)?.trim()
  return Number(line?.match(/^run: (\d+)$/)?.[1])
}

async function call(fetchImpl, who, token, url, init = {}) {
  const res = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error(`${who} の窓口が HTTP ${res.status} を返したので配らない`)
  return res.json()
}

async function latestOf({ app, token, fetchImpl }) {
  const url = new URL(`${API}/projects/${app.split(':')[1]}/apps/${app}/releases`)
  url.searchParams.set('pageSize', '1')
  url.searchParams.set('orderBy', 'createTime desc')
  const page = await call(fetchImpl, 'FAD', token, url)
  if (!page.releases?.[0] && page.nextPageToken) throw new Error('FAD の最新のリリースを読めないので配らない')
  return page.releases?.[0]
}

/** 新しく配ってよいと決まった後の最後の関所。Android は、番号の小さい版を上書きで入れられない */
function placeOnTop(app, latest, build) {
  if (app.split(':')[2] !== 'android') return 'new'
  if (!isBuild(build) || !isBuild(latest.buildVersion)) throw new Error('Android のビルド番号を読めず、上書きで入るか決められないので配らない')
  if (Number(build) < Number(latest.buildVersion)) throw new Error(`この APK の番号（${build}）が FAD の最新（${latest.buildVersion}）より小さく、端末に上書きで入らないので配らない。直し方: 失敗した job だけではなく「全部の job を再実行」で、番号を付け直す`)
  return 'new'
}
const isBuild = (x) => /^\d+$/.test(x ?? '')

/** 上の verdict を返す。決められない時は投げる */
export async function decide({ app, group, key, build, run, target, repository, token, githubToken, fetchImpl = fetch }) {
  const latest = await latestOf({ app, token, fetchImpl })
  if (!latest) return 'new'
  const latestKey = keyOf(latest)
  if (!latestKey) throw new Error('FAD の最新のリリースにコミットの行が無く、どちらが新しいか決められないので配らない。直し方は doc/store/README.md')

  const [mine, theirs] = [key, latestKey].map((x) => x.split('/')[0])
  let verdict = 'same'
  if (mine === theirs) {
    // 端末を足す実行は、同じコミットを新しい端末入りで配り直すのが目的
    if (key.includes('/') && key !== latestKey) return placeOnTop(app, latest, build)
  } else {
    const { status } = await call(fetchImpl, 'GitHub', githubToken, `https://api.github.com/repos/${repository}/compare/${theirs}...${mine}?per_page=1`)
    if (status === 'ahead') return placeOnTop(app, latest, build)
    // stg は main に入る前の枝からも流すので、枝分かれが普通にある。本番では、どちらが新しいか決められない
    if (status === 'diverged' && target === 'stg') {
      if (Number(run) > runOf(latest)) return placeOnTop(app, latest, build)
      throw new Error(`FAD の最新のリリース（${theirs.slice(0, 7)}）は別の枝の物で、この実行より後に流されたか、いつ流されたか分からないので配らない。直し方: この版を配りたい時は、再実行ではなく、その枝で新しく流す`)
    }
    if (status !== 'behind') throw new Error(`FAD の最新のリリース（${theirs.slice(0, 7)}）と、この実行のコミットが一直線に並んでいないので配らない`)
    verdict = 'newer'
  }
  // stg で同じコミットを後から流し直した時は、その順番を残す。残さないと、間に流した別の枝の古い実行が上に乗れる
  if (verdict === 'same' && target === 'stg' && !(Number(run) <= runOf(latest))) {
    const lines = latest.releaseNotes.text.trimEnd().split('\n'), mark = lines.pop()
    if (/^run: \d+$/.test(lines.at(-1)?.trim() ?? '')) lines.pop()
    const text = [...lines, `run: ${run}`, mark].join('\n')
    await call(fetchImpl, 'FAD', token, `${API}/${latest.name}?updateMask=release_notes.text`, { method: 'PATCH', body: JSON.stringify({ name: latest.name, releaseNotes: { text } }) })
  }
  await call(fetchImpl, 'FAD', token, `${API}/${latest.name}:distribute`, { method: 'POST', body: JSON.stringify({ groupAliases: [group] }) })
  return verdict
}

/** 配った物が FAD の最新になったかを読み直す。なっていなければ投げる。一覧への反映が遅れる事があるので、少し待って見直す */
export async function confirm({ app, key, build, token, fetchImpl = fetch }) {
  if (!isBuild(build)) throw new Error('配った物のビルド番号を読めないので、届いたかを確かめられない')
  let latest
  for (let n = 0; n < 6; n++) {
    if (n) await new Promise((done) => setTimeout(done, 10_000))
    latest = await latestOf({ app, token, fetchImpl })
    if (latest && keyOf(latest) === key && latest.buildVersion === build) return
  }
  throw new Error(`配った物（${key.slice(0, 7)}・番号 ${build}）が FAD の最新になっていない。最新は ${(latest && keyOf(latest))?.slice(0, 7) ?? 'コミット不明'}・番号 ${latest?.buildVersion ?? '不明'}。直し方: Firebase で最新のリリースを見てから「全部の job を再実行」する`)
}

const messages = {
  new: '',
  same: '新しく作っていない（このコミットは FAD にある。宛先だけを付け直した）',
  newer: '配っていない（FAD に、このコミットより新しい版がある）',
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const confirming = process.argv[2] === 'confirm'
    const [app, group, key, build] = confirming ? [process.argv[3], 'confirm', ...process.argv.slice(4)] : process.argv.slice(2)
    const { GITHUB_RUN_NUMBER: run, FAD_ACCESS_TOKEN: token, GH_TOKEN: githubToken, GITHUB_REPOSITORY: repository, TARGET: target, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env
    if (!/^1:\d+:(android|ios):\w+$/.test(app ?? '') || !group || !/^[0-9a-f]{40}(\/\d+)?$/.test(key ?? '')) throw new Error('usage: fad-release.mjs [confirm] <app id> <グループ> <目印> <ビルド番号>')
    if (confirming) {
      if (!token) throw new Error('FAD_ACCESS_TOKEN が無い')
      await confirm({ app, key, build, token })
      console.log('FAD の最新が、いま配った物になった')
      process.exit(0)
    }
    if (!/^\d+$/.test(run ?? '')) throw new Error('GITHUB_RUN_NUMBER が無いので配らない')
    if (!token || !githubToken || !repository || !target) throw new Error('FAD_ACCESS_TOKEN・GH_TOKEN・GITHUB_REPOSITORY・TARGET のどれかが無い')
    const verdict = await decide({ app, group, key, build, run, target, repository, token, githubToken })
    const message = messages[verdict]
    if (message) console.log(`${verdict === 'newer' ? '::warning::' : ''}${message}`)
    if (message && GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `- ${app.split(':')[2] === 'ios' ? 'iOS' : 'Android'}: ${message}\n`)
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `verdict=${verdict}\n`)
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exit(1)
  }
}
