# 引き継ぎ — EQUUS 馬体解剖（Expo 版）

*2026-09-11 時点の本文に、2026-09-18 の状況を追記済み。別の AI / 人がここから続けるための1枚。これを読めば、他に読む物は README だけでええ。*
*「なんでこの形になったか」まで遡りたい時だけ `doc/plan/` を見る（実施済みの計画書。作業指示としては読まん）。*

## 2026-09-18 時点の差分（新しい方が正）

- **クイズは削除済み**（画面・タブ・`core/quiz*`・専用e2e）。覚えた/保存/既存記録は維持。理由と互換は `doc/test-spec.md`
- **FAD 配布は OS 別のテスターグループで運用**（iOS は `equus-testers-ios`、Android は `equus-testers-android`。`.github/workflows/fad.yml` の `FAD_GROUP_*`）。個人追加は使う OS のグループにだけ入れる。旧共通グループ `beta-testers` は 2026-10-28 から配布先に使わん。移行は一度だけ手で行う: 2 つのグループを作り、`beta-testers` の各人を使う OS のグループへ先に入れてから `beta-testers` から外す（両 OS の人は両方へ）。移し終えるまで、このワークフローは流さん。iOS新規端末は UDID 登録→`provision_ios:true` 実行が必要
- **獣医レビュー用資料**: `doc/review/2026-09-18-vet-audit/`（全52部位台帳（2026-09-18 時点の部位数）・AI修正19件・獣医判断12件。第2版=Fable盲目監査反映済み）。PBI/SBI は `doc/plan/2026-09-18-vet-review-pbi.md`
- **座標**: 件数は `pnpm validate:coords` の出力を正とする（2026-12-31 時点、#215 の雌雄の図を足した後で 145 件配置、measured 11 / draft 134）。skin-hoof(左)は AI測定+Fable相互確認済み（`doc/review/2026-09-17-skin-hoof/`）
- **試験の件数**は `pnpm test` と `pnpm e2e` の出力を正とする（2026-12-23 時点で単体 1587 件 / e2e 346 件 / 座標ゲート 緑）
- **非対称臓器は存在側にのみ掲載**（脾臓・胃=左のみ、盲腸・肝臓=右のみ）。views は図の描画にも効く（index.tsx でフィルタ）。region に 骨盤腔 を追加済み

## 場所

| | |
|---|---|
| リポジトリ | `kouiso/equus-anatomy` |
| ブランチ | `main`（Expo 移植は 2026-09-12 にマージ済み。作業ブランチは消した） |
| PR | [#14](https://github.com/kouiso/equus-anatomy/pull/14)（マージ済み） |
| この文書 | `doc/handoff.md` |
| 計画の記録（実施済み） | `doc/plan/2026-09-11-expo-migration.md` |
| ローカル作業ディレクトリ（前セッションの環境） | `/home/user/equus` |

## 一言でいうと

**馬の解剖図に、実測した座標で部位マーカーを重ねて学ぶアプリ。Expo（React Native）で書いてあり、`expo export` で Web にも出る。**
前身（grok.me でバイブコーディングした版）はマーカーが馬体からズレとった。原因は「座標を測らずに手書きしとった」の一点。描画方式は正しかった。
そこで **測った座標しか入らん仕組み（座標ゲート）** を土台にして作り直し、そのあと **「いつか RN にリプレイス」をやめて最初から RN で作る** ことにした（局長の決定 2026-09-11）。

## 今どうなっとるか

| 項目 | 状態 |
|---|---|
| Expo SDK 57 + expo-router + react-native-svg + gesture-handler | 動いとる。4向き（左側望・右側望・正面・後面）× 4層（皮膚・筋肉・骨格・内臓）と、内臓だけの雌・雄の図（#215、Sisson 1914 の挿図） |
| `src/core/`（計算・当たり判定・ズーム・データ） | **前身から無傷で移植**。追加は `screen-to-image.ts` の1組だけ |
| 座標 | 件数は `pnpm validate:coords` の出力を見る（上の「2026-09-18 時点の差分」の座標の行と同じ。ここには書き写さない）。AI の下書き `source: draft` は破線で描かれる |
| 単体テスト（Vitest） | 件数は `pnpm test` の出力を見る。緑 |
| e2e（Playwright、`expo export` した `dist/` に対して） | 件数は `pnpm e2e` の出力を見る。緑 |
| 座標ゲート `pnpm validate:coords` | 緑 |
| CI（`.github/workflows/ci.yml`） | `verify` job = 型・lint・単体・ゲート・build・e2e。**緑確認済み**（`8852541` のパネル固定高でレース条件は解消） |
| Cloudflare Pages | **公開済み: https://equus-anatomy-84f.pages.dev/** （2026-09-16 手動デプロイ）。手動は `pnpm deploy`、ただし `CLOUDFLARE_ACCOUNT_ID` の明示が要る（値は 1Password か Cloudflare ダッシュボードから。環境に別アカウントIDが拾われて認証エラーになる）。CI 自動化には secrets `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` |
| 実機 | **Android 確認済み**（Pixel_9a エミュレータ: Chrome でWeb版・Expo Go 57 でネイティブ、両方正常。ピンチもCDP実タッチで検証）。iPhone は後回し |

## 構成

```
src/core/        純 TS。React も RN も DOM も import 禁止（ESLint で機械的に止めとる）
  geometry.ts        px ⇄ viewBox、重心、flip、bbox、markerScale（逆スケール k）
  screen-to-image.ts タップ位置（コンテナ px）→ 画像 px。preserveAspectRatio meet の逆算
  hit-test.ts        点→多角形、マーカー優先の当たり判定
  zoom.ts            viewBox の状態機械（pinch / pan / zoomAt / clamp）
  label-layout.ts    ラベルの重なり回避
  area-map.ts        解説の region（10種）→ 図の「大まかな場所」（6つ）
  search.ts          図鑑の検索・絞り込み（読み仮名・層・場所・向き）
  mastery.ts         覚えた判定（手動マーク。過去のテスト記録 correct/wrong/streak も保持）
  data/              structures.ts（解説。件数は `STRUCTURES` の数で、2026-12-31 時点、生殖器と尿道の 16 件を足した後で 112 件）、kana.ts（読み仮名）、regions/{left,front,rear,female,male}.json（座標の正本）、silhouettes.json（実測マスク）
src/ui/          RN の部品。anatomy-canvas.tsx（react-native-svg の描画）、chip-row、part-sheet、saved-store・mastery-store（AsyncStorage）、theme
src/app/         expo-router。(tabs)/index（解剖）、(tabs)/catalog（図鑑 + [id] 詳細）、(tabs)/saved
assets/anatomy/  画像14枚（JPEG。雌雄の2枚の出典は PROVENANCE.md）。座標は画像実寸 px で、画像の SHA-256 と紐づく
scripts/         座標ゲート・シルエット抽出・切り抜き・派生・重なり率など（node、tsx で実行）
tools/calibrator/ 単一 HTML の測定ツール（アプリ内 /calibrate は無くした）
e2e/             Playwright。anatomy.spec.ts が本体、tools/ はスクショ用
doc/handoff.md   これ
```

右側望は `left.json` を `x → w − x` で反転して使う（データ側で反転。描画の transform に任せると当たり判定と食い違う）。

## 守るべきこと（壊すと前身と同じ事故になる）

1. **座標は測定値しか入れん。** 推測で埋めん。置けんものは「未配置 N 件」と画面に出す。`pnpm validate:coords` が CI で落とす
2. **`src/core/` に React / RN / DOM を持ち込まん。** renderer（`src/ui`）を差し替えられるのが芯の価値。ESLint が止める
3. **RN でできんことは書かん。** `window` / `document` / CSS は `src/ui` `src/app` で禁止。どうしても要るなら `*.web.tsx` に隔離
4. **マーカーは `translate(x,y) scale(k)`。** `k = markerScale(viewBox, container)`。`vector-effect` は線の太さにしか効かん
5. **当たり判定は core がやる。** SVG の `onPress` に頼らん。点（半径 22 CSS px）→ 場所 → 多角形の順
6. **`fill="transparent"`。** `fill="none"` は内側が当たらん
7. **画像は静的 `import`。** `require()` は ESLint が拒む。react-native-svg の `<Image href>` に asset id を渡せば Web も native も出る
8. **viewBox は向きの切り替えと同じレンダーで決める**（`useEffect` に置くと1フレーム前の枠で描く）
9. **部位の選択・解除、層や深さの切替で、図の枠（`anatomy-svg`）を変えん。** 枠が動くと、押した部位が指の下から逃げる。層・向き・深さのチップは説明欄の**スクロールする中身**に置き、見出し・操作ボタンの側には置かん（そこに置くと欄が伸びて図が縮む）。欄の高さは基準 `min(200, 高さ×0.35)` から見出しと操作ボタンの分だけ伸び、上限は高さ×0.4。本文は欄の中でスクロールする。`e2e/anatomy-condition-chips.spec.ts` が見張る（2026-11-14 時点）

## コマンド

```bash
mise install              # node 22 / pnpm 10（mise.toml）
pnpm install              # .npmrc の node-linker=hoisted が要る（Metro は symlink を辿れん）
pnpm start                # Expo dev server。Expo Go で QR を読む
pnpm web                  # ブラウザで
pnpm verify               # 型・lint・単体・座標ゲート・build・e2e を通しで
pnpm build                # expo export --platform web → dist/
pnpm preview              # serve dist（4173）
pnpm e2e                  # Playwright（先に pnpm build が要る）
pnpm validate:coords      # 座標ゲート
pnpm report:overlap left  # 同じ層の部位の重なり率
pnpm build:calibrator     # 測定ツールの単一 HTML
```

e2e の DOM: react-native-web が `testID` → `data-testid`、`accessibilityRole` → `role`、`accessibilityLabel` → `aria-label` に落とす。
主な testID: `anatomy-svg`、`anatomy-image`、`marker-dot-<id>`（場所も部位も）、`part-<id>`（部位の path）、`placement-status`、`close-sheet`。

## 残っとる仕事

| # | 内容 | 誰が |
|---|---|---|
| [#12](https://github.com/kouiso/equus-anatomy/issues/12) | iPhone 実機のみ残（Android は Expo Go + Chrome で確認済み）。iOS シミュレータは Mac 専用なので物理 iPhone が要る | 局長（iPhone） |
| [#12](https://github.com/kouiso/equus-anatomy/issues/12) | RN で動くことの実証。Web は済。**Expo Go で実機のピンチが滑らかか**を見て、遅ければ reanimated の `animatedProps` で viewBox を動かす。それでもアカンなら Skia | 局長（実機）→ AI |
| #2 | 下書き 66 件（2026-09 時点の件数。今の件数は `pnpm validate:coords` が出す）の境界確認 → **一次レビュー済**（全件を絵に重ねて目視、大きなズレ無し）。残るのは境界の精密さの最終確認だけ | 人（最終確認のみ） |
| #3 | 未配置 6 件（2026-09 時点。今の件数は `pnpm validate:coords` が出す） → **済**（全件「絵が無いから配置不能」と判定。深層筋4・盲腸・膀胱、解説は図鑑で表示維持） | — |
| #4 | 内臓図が解剖学的に怪しい → 具体的な問題を issue コメントに記録済み（肝臓が左側望で目立つ・大結腸フレーム無し・膀胱未描出）。新しい絵が要る | 人（絵の制作） |
| #5 | 関節 → 前肢 4 つ・後肢 4 つの下書きを配置済み（境界と同定は #13）。腱・靱帯・蹄内部・項靱帯 → 今の 12 枚に無いので、新しい絵と座標が要る | 人（絵）→ AI（座標） |
| #9 | 解説文 → **済**（PR [#23](https://github.com/kouiso/equus-anatomy/pull/23)。全52部位を3〜4文に拡充） | — |
| #13 | 獣医解剖学の監修。それまで画面に「学習デモ — 解剖学的正確性は未監修」を出しとく | 人 |
| [#10](https://github.com/kouiso/equus-anatomy/issues/10) | PWA → **やらん**（not_planned）。RN なら画像は同梱でオフラインは最初から効く | — |

## 決めたこと（蒸し返さんように）

| 決定 | 理由 |
|---|---|
| Web で作って後から RN、をやめて最初から Expo | 捨てる側（画面）がこれから増えるだけやった。RN でできんことが最初から書けん |
| Skia は使わん（react-native-svg） | Web で CanvasKit（WASM 数MB）を落とすことになる。SVG で遅いと分かってからでええ |
| NativeWind は使わん（StyleSheet + `theme.ts`） | Tailwind v3 固定と babel/metro 設定が増えるだけで、画面5本に見合わん |
| `/calibrate` はアプリから消す | 測定は `tools/calibrator`（単一 HTML）に一本化。アプリを RN に閉じるため |
| マウスホイールのズームは移植せん | RN に無い。ボタンとピンチで足りる |
| 公開先は Cloudflare Pages（Vercel やない） | 局長指定。adult-ai-app と同じ方式 |
| Node は mise | 局長指定 |
| `devin` ラベル運用を採用（Devin＝devin-ai-integration に任せる issue の目印。ラベルだけで自動着手するかは未検証） | #58。接続は稼働済み（Devin の PR 16 件が全てマージ済み、直近 #218。2026-11-01 数え直し）。ただしラベルを付けただけで自動着手した実績は未確認（#230 には Devin の書き込みが無く、#242 は別経路で作った PR） |

## 商用準備（獣医以外）の棚卸し — 2026-09-18

| 項目 | 状態 |
|---|---|
| アイコン/スプラッシュ/adaptive icon/favicon | **済**。`assets/brand/` + `app.json`、prebuild で AppIcon・splash drawable 生成まで確認 |
| iOS 暗号化申告 | **済**。`ITSAppUsesNonExemptEncryption=false` を app.json に |
| Android 権限 | **済**。INTERNET 以外を blockedPermissions で剥奪（storage/overlay/vibrate） |
| ビルド番号 | **済**。Android `versionCode`・iOS `CFBundleVersion` を `github.run_number` で自動採番（fad.yml）。ストア用は別採番（下の「ストア提出時のバージョン運用」） |
| クラッシュ画面 | **済**。`src/ui/error-boundary.tsx`、Stack を包む。「もう一度開く」で再起。エラー文・版・ビルド番号・発生時刻のクラッシュ情報を画面に出し、利用者がコピー（Web）/共有（native）できる。送信はしない（#40） |
| About / ライセンス表記 | **済**（#40）。ヘッダの i ボタンと表示条件モーダル末尾から `/about`。版・ビルド番号・著作権（ARR）・監修状態・プライバシーポリシー・問い合わせ・同梱フォントの OFL 本文・依存の MIT 表記。本文は `src/ui/licenses.ts` に写してあり、`scripts/in-app-licenses.test.ts` が `assets/licenses/` と `node_modules` の実物に突き合わせる（依存を足したら表記の追加を求めて落ちる）。Android のビルド番号は expo-constants が返さんので「—」（expo-application を足すかは別判断） |
| クラッシュレポート SDK（Sentry 等） | **入れない**（2026-10 判断、#40）。理由: ①プライバシーポリシーとストア申告が「収集ゼロ・通信なし」で、入れるとポリシー改訂・App Store のプライバシー表示（Crash Data / Diagnostics）・Play のデータセーフティの申告変更が要る ②Android は INTERNET 以外の権限を剥奪済みで、送信経路を足すこと自体が設計変更 ③Sentry は無料枠（月 5k エラー）を超えると有料プラン（判断時点で Team $26/月〜）、利用者数が読めん今は費用対効果が不明。代わりに画面のクラッシュ情報を利用者がコピーして Issue に貼る運用。利用者が増えてクラッシュの再現に困るようになったら、オプトイン送信として再検討 |
| 監修状態の表示 | **仕組みのみ済**（#56）。正本は `src/core/data/supervision.ts`（今は空）。空の間はヘッダ・About・部位詳細とも「未監修」。監修を受けたら記録を1件足すだけでヘッダ文言・About の範囲と監修者名・部位詳細の「監修済み」が切り替わる。氏名は `namePublishConsent: true`（本人の掲載許可）の時だけ出す。中身は #13 の監修待ち |
| プライバシーポリシー | **済**。`doc/privacy-policy.md`（収集ゼロ明記、ストア/FAD の URL に使える） |
| ライセンス | **済**。README に All Rights Reserved 明記（商用化未定の間は権利留保が安全側） |
| 依存脆弱性 | `pnpm audit` クリーン |
| iOS PrivacyInfo | アプリ側は直接の required-reason API 使用なし。AsyncStorage は pod 同梱の manifest で担保。**App Store 提出時に警告が出たら app 側 manifest を足す** |
| FAD テスター招待 | 未確認（firebase/gcloud ローカル認証が期限切れ）。iOS 実機は招待受諾→UDID→`provision_ios:true` が要る |
| ストア提出パイプライン | **済（提出はしない）**。`store-build.yml`（AAB / App Store IPA。既定は送信なし）、`fastlane/metadata/` の文言下書き、Data Safety / App のプライバシー回答ドラフト。中身と人が埋める値は [doc/store/README.md](store/README.md)（#39）。実提出は #55 |

## ストア提出時のバージョン運用

番号は2種類ある。

| 番号 | Android | iOS | 決め方 |
|---|---|---|---|
| 表示バージョン | `versionName` | `CFBundleShortVersionString` | `app.json` の `expo.version`（今は `0.1.0`）。ストアへ出すリリースごとに人が上げる |
| ビルド番号 | `versionCode` | `CFBundleVersion` | ワークフローが採番（下表） |

今の採番:

| ワークフロー | ビルド番号 | 用途 |
|---|---|---|
| `fad.yml` | `github.run_number`（fad.yml の通し番号） | FAD |
| `ios-testflight.yml` | `github.run_number`（ios-testflight.yml の通し番号） | TestFlight |
| `store-build.yml` | `100000 + github.run_number`。入力 `build_number` で上書き可 | Play / App Store 提出物 |

**FAD 向けの `run_number` はストア提出には足りない。** ストアは単調増加を強制する:

- Google Play は、そのアプリにこれまで上げたどの AAB（全トラック通算）より大きい `versionCode` しか受け付けない。上限は 2100000000
- App Store Connect は、同じ表示バージョン内で以前より大きい `CFBundleVersion` を要求する（重複は弾かれる）

`run_number` が単調増加を保証できない場面:

- ワークフローごとに別の通し番号なので、`fad.yml` の 57 番と `store-build.yml` の 3 番のように**経路を混ぜると逆転する**
- ワークフローのファイル名を変える・消して作り直すと**1 に戻る**
- 失敗したジョブを「Re-run」しても `run_number` は**変わらない**。一度 Play / ASC に上げた後の再実行は同じ番号で弾かれる

採番案（今は A を入れてある）:

- **A. 経路ごとに桁を分ける**: ストア用は `100000 + run_number`。FAD の番号がストア用を追い越すことはまず無く、FAD 版を入れた端末にもストア版の番号の方が大きい。再実行やファイル名変更の時は `build_number` で手で一段上げる
- B. 毎回 `build_number` を手で入れ、使った番号を git タグ（例 `store/android/100012`）で残す
- C. 日付ベース（`YYMMDDNN`、例 `26100801`）。経路をまたいでも単調だが、1 日 100 本の上限と時刻の扱いに注意

決めること（#55 の時）:

- iOS は TestFlight に上げたビルドをそのまま審査に出すのが普通なので、App Store 提出を `ios-testflight.yml` 経由にするなら、あちらの採番も A と揃える（`100000 + run_number` へ寄せる）。揃えずに `store-build.yml` から上げると番号が逆転する
- 一度でもストアへ上げた番号より小さい番号には戻れない。採番方式を変える時は必ず「今までの最大値より大きい」所から始める

## Mac mini 配置（2026-09-19）

- パス: `ssh macmini-lan` → `~/ghq/kouiso/equus-anatomy`（局長指定の配置。ghq標準の github.com/ 配下ではない）
- mise trust 済み、node22/pnpm10、`pnpm install`・type-check・単体195全緑（2026-09-19 時点の件数）
- **iOS ネイティブ実証済**: `expo prebuild` → `pod install` → xcodebuild（Xcode 26.1.1・iOS26.1シミュレータ）→ install → launch → 解剖画面描画を実写確認
- **`patches/expo-modules-jsi@57.1.0.patch` が必須**: Xcode 26 / Swift 6.2 で upstream が未対応（weak let エラー・SWIFT_SHARED_REFERENCE 前方宣言・sending 診断）。pnpm patch で install 時に自動適用。upstream 58系も同じバグを持つので、消すのは upstream 修正が出てから
- **⚠️ Mac のディスクが 99% だった** — ビルドは 2.5GB ほど食う。`/tmp` の残骸と pnpm/npm キャッシュ掃除で 5GB 確保して通った。今後ビルドする時は `df -h` で残容量を先に見ること（4GB+ 推奨）
- FAD の iOS ビルドをローカルで回すなら: `pnpm expo prebuild --platform ios` → `cd ios && pod install` → `bundle exec fastlane ios fad`（ASC 鍵・match パスワードは 1Password）
- **Maestro on Mac**: `maestro test -p ios --device <sim UDID> .maestro/smoke/` で iOS スモーク実走済み（全COMPLETED）。注意2点: ① mise の openjdk-17 は x86_64 → arm64 の `zulu-17` を mise install して `JAVA_HOME` で指す ② adb サーバーが腐ると **-p ios でも全デバイス列挙でハング** する（jstack で `AdbServer.readString` が見える）→ `adb kill-server && adb start-server` で解消。実機「葛城実由のiPhone」(paired)・実機Android(2A091FDH300C0J)が常時接続されてるのでadb腐りは再発しうる

## Maestro 実機フロー（`.maestro/device/`、2026-11-14）

- `.maestro/smoke/` は CI 用（Maestro Smoke workflow は 2026-10-10 から無効。有効化は持ち主の判断）。`.maestro/device/` は実機で人が回す受け入れ用で、CI の対象に入れていない（workflow は `.maestro/smoke/` だけを指す）
- **持ち主の決まり: 実機だけで回す。Mac mini ではエミュレータ・シミュレータを使わない**（出どころ: 持ち主の 2026-11-14 の指示「エミュレータやシュミレーターはMacmini上でつかわないで！実機があるのでもったいないしPC圧迫するし」）
- 1つの SBI に1本: `263-anatomy-conditions`（解剖画面のチップ）/ `267-catalog-filters`（図鑑の絞り込みと行）/ `271-not-learned-filter`（「まだ」と「覚えた」の札）/ `275-detail-location-map`（詳細の小図）。`common/` は共通の起動手順と詳細の開き方
- 実行（実機を USB で繋ぎ、Expo Go ではなく appId `jp.co.ritmo.equusanatomy` の入ったビルドを入れておく）:
  - `maestro test --device <実機の ID> .maestro/device/263-anatomy-conditions.yaml`（1本ずつ）
  - 全部: `maestro test --device <実機の ID> .maestro/device/`（直下の4本だけが走り、`common/` は走らない想定。Maestro の既定の挙動で、この環境では未確認）
  - 実機の ID は `adb devices`（Android）か `xcrun xctrace list devices`（iOS）で確かめる。**iPhone 実機で `--device` にこの ID を渡して回せるかは未確認**（このリポジトリで iOS 実機に Maestro を回した記録が無い。実走済みなのは上の iOS シミュレータだけ）
- 各所の `takeScreenshot` が証拠。出力先は `~/.maestro/tests/<日時>/`（**未確認**。Maestro の版によっては実行時の作業ディレクトリへ出る。回した後に両方を探す）。PR には直した画面の前後を貼る（AGENTS.md）
- Maestro では測れない項目は人が見る: 押しやすさ・スクロールの滑らかさ・小図の位置が解剖図と合っているか（275-1 と 275-2 を並べる）・図の枠が動かないか（263 の前後の画像を並べる）
- 文字拡大（#263）は端末の設定: 端末の文字サイズを最大にして `263-anatomy-conditions.yaml` を2周目として回す。欄の中でスクロールして全チップに届くかを撮影で見る
- **未確認（後続）: `smoke/view-toggle.yaml` は表示条件の画面（modal）の下にある解剖画面にも同じ `chip-organs`・`chip-right` があり、下の重複を押す恐れがある**。直す案: 画面ごとに入れ物の testID を足し、`childOf` で絞る。この PR では flow を変えていない
- 263 のチップの届かせ方は `common/reveal-chip.yaml`・`reveal-status.yaml`（欄の中だけを swipe）。小さい画面・文字最大での動きは実機で未確認
- iOS 実機では、端末 BACK の項目（267 の閉じる操作・smoke の back-deselect）は Android だけで走る

## 未検証・注意

- **iOS シミュレータでのネイティブ実行は確認済み**（Mac mini・2026-09-19）。**物理実機（iPhone/Android 実デバイス）は未検証** — ジェスチャの滑らかさ・AsyncStorage 実動作は要実機
- **このマシン（WSL2）は `localhostForwarding=false`。** Windows のブラウザから `localhost` / `127.0.0.1` 系の URL は一切届かん（vsock relay storm 対策で意図的に無効）。画面を見せる時は `hostname -I` の WSL IP + ポート直打ち（例: `http://172.x.x.x:4187`）。ブラウザプレビュー系の 127.0.0.1 URL も同じく届かん
- e2e はこのマシンの Chromium（`/opt/pw-browsers/chromium-1194`）を優先して使う設定（`playwright.config.ts`）。CI では `playwright install` の既定
- `test-results/` `playwright-report/` `dist/` `.expo/` は git 管理外

## 経緯（読まんでもええ）

1. grok.me 版のズレを実測で切り分け → 座標の値だけが原因と確定（PR #1 の本文に詳しい）
2. 座標ゲート + core/web 分離で作り直し（PR #1、main にマージ済み）
3. 局長「いつか RN にリプレイス」→「なら最初から RN で」→ Expo に載せ替え（PR #14）
   - Step 1 骨組み `643a8bb` → Step 2 スパイク `b3522f7`（反証3本通過）→ Step 3 全画面 `4dd5339` → Step 4 旧構成撤去 + e2e `00e2e34` → 修正 `8852541`
