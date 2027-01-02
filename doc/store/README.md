# ストア提出パイプライン（App Store / Google Play）

提出の**仕組みと雛形**だけを置く場所。実際の提出（審査提出・公開）は #55 で人が判断してやる。
このディレクトリと `store-build.yml` は「いつでも提出物を作れる・検証できる」状態を保つためのもの。

| ファイル | 中身 |
|---|---|
| [README.md](README.md) | この文書。経路・secrets・人が埋める値の一覧 |
| [data-safety.md](data-safety.md) | Google Play「データセーフティ」フォームの回答ドラフト |
| [app-privacy.md](app-privacy.md) | App Store「App のプライバシー」質問票の回答ドラフト |
| [screenshots.md](screenshots.md) | ストアスクショ・グラフィックの仕様メモ |
| `fastlane/metadata/` | ストア文言（ja / en-US）。`ja`・`en-US` が App Store（deliver）、`android/ja-JP`・`android/en-US` が Play（supply） |

バージョン番号の採番は [doc/handoff.md](../handoff.md) の「ストア提出時のバージョン運用」。

## 経路

| 経路 | ワークフロー | 何をするか | 外へ送るか |
|---|---|---|---|
| **自動の配布** | **`deliver.yml`** | アプリに入る物が変わって main に入ると、本番の ID の APK / IPA を作って配る（変数 `AUTO_DELIVER` が `true` の時だけ）。手で流して `stores` を付けた時だけ AAB とストア用の IPA も作る | 自動は FAD だけ。`stores` を付けると Google Play 内部テストと TestFlight 内部テストにも送る。審査と一般公開はしない |
| TestFlight の外部テスト | `ios-testflight.yml` | 外部グループへの配布と Beta App Review を手で行う | TestFlight へアップロード（Beta App Review 提出は入力で明示した時だけ） |
| **ストア用ビルド** | **`store-build.yml`** | AAB / App Store 署名 IPA を作る。artifact に残すのは AAB だけで、IPA は job の外に出さない | **既定は送らない**（下表） |

### deliver.yml が送る条件

FAD は Android と iOS の両方がそろった時だけ配る。先に下の物を全部確かめ、片方でも欠ければ足りない物の名前を出して、どちらも配らずに止まる。
ストアのテスト用（`stores`）は FAD の後に送る。揃っていなければそこだけ飛ばし、理由を実行結果のページに出す。

| 行き先 | 要る物 | 無い時 |
|---|---|---|
| FAD | 下の「Google の認証」、Firebase に登録した `com.equusanatomy.app`（Android・iOS）とテスターのグループ、下の「必要な GitHub secrets」、証明書リポジトリの Apple Distribution の証明書と `com.equusanatomy.app` の AdHoc の profile | ビルドの前に止まる |
| Google Play 内部テスト | 下の「初回だけ人がやること」と、GitHub の変数 `PLAY_RELEASE_STATUS` | 変数が空なら warning を出して飛ばす（AAB は artifact に残る） |
| TestFlight 内部テスト | App Store Connect の `com.equusanatomy.app` の枠（API では作れない）と App Store 用の profile。届くには TestFlight の内部テストのグループも要る（「自動配信」を入れて作り、テスターを足す） | 枠か profile が無ければ warning を出して飛ばす。グループが無い時は、送れてもテスターには届かない |

`PLAY_RELEASE_STATUS` は、Play Console にアプリを作って最初の1本を上げたら `draft`、Play の初期設定が終わったら `completed` にする。
初期設定が終わるまで API が `draft`（下書き）しか受け付けないため。`completed` にすると、内部テスターへそのまま届く。
送り先は内部テストに固定してあり、クローズド・オープン・製品版へは出ない。

iOS の最初の profile は、人が `deliver.yml` を main で流して作る。配る前に iOS のビルドと署名を確かめる順にする。

1. `target=prod`・`profile_only` で流す。Apple 側に App ID と profile を作って止まる。ビルドも配布もしない
2. `target=prod`・`dry_run` で流す。両方の OS のビルドと署名を確かめる。配らない
3. `target=prod` で流す。両方の OS を FAD の本番のテスターへ配る
4. 両方の OS が届いたのを見てから、リポジトリの変数 `AUTO_DELIVER` を `true` にする。ここから自動の配布が始まる

`AUTO_DELIVER` が `true` になるまで、`main` への push と毎日の `ios-device-sync.yml`（日本時間 12:07）からは、iOS も Android も配らない。実行結果のページに「配っていない（自動の配布を止めている）」と出る。
止めている間に `main` へ入った変更は、`true` にしただけでは配られない。次の push を待つか、3 をもう一度流す。先に新しい端末が見つかると、端末の確認が今の `main` の iOS だけを配るので、Android もそろえる時は 3 を流す。
`true` から戻すと、自動の配布はまた止まる。止める前に始まっていた配布は、そのまま最後まで動く。

配る直前に、FAD の最新のリリースと自分のコミットを OS ごとに比べる。人が流した時も、再実行した時も、`AUTO_DELIVER` の値が何でも同じ。最新の方が新しければ配らない。stg で別の枝の版が最新の時は、後から流した実行だけが配る。再実行しても流した順は変わらない。配った直後に FAD を読み直し、自分のコミットと番号が最新になっていなければ赤で止まる。FAD へ手で上げた物や `fad-external.yml` で配った物とは、同時に動いた時の順番までは守れない。

`deliver.yml` が main に入った瞬間にも push の実行が動く。profile が無い間は、前提の確認が赤で止まる。
`profile_only` も、前提の確認で Google の認証・Firebase の iOS のアプリとグループ・配布用の証明書がそろっていなければ、作らずに止まる。
`provision_ios` を選ぶと、profile を作った後にそのまま配る。端末を足す時に使う。

### いつ何を流すか

| 場面 | 流す物 | 起きる事 |
|---|---|---|
| ふだんの PR | 何もしない（`ci.yml`） | 型・単体・e2e だけ。アプリは配らない |
| 配布に関わるファイルを変えた PR | 何もしない（`deliver.yml` が dry run で動く） | 前提の確認と、そろっている OS のビルドと署名の検査だけ。配らず、成果物も残さない |
| main に入った後 | 何もしない（`deliver.yml`） | `AUTO_DELIVER` が `true` なら、FAD の本番のテスターへ両方の OS が届く |
| ストアへ出す直前 | `deliver.yml` を main で `target=prod`・`stores` | FAD に加えて、Google Play と TestFlight の内部テストへ送る。審査と公開は人が各コンソールで行う |
| 配らずに全部確かめたい | `deliver.yml` を main で `dry_run` | Google の認証と Firebase の登録まで見て、ビルドと署名を確かめる。`provision_ios` を一緒に選んでも、Apple 側には何も作らない |

失敗した時と、動いている途中で時間切れや手動で止まった時は、Google Chat の通知スペースに実行の URL が届く（PR の dry run では送らない）。実行結果のページの上に出る「足りない」「配っていない」の行を先に見る。

| 表示 | 直し方 |
|---|---|
| 足りない（android / ios） | 名前の出た物を用意して「全部を再実行」。iOS の最初の profile を `provision_ios` の実行で作った時は、その実行が両方の OS を配るので、止まった方の再実行は要らない |
| 配っていない（自動の配布を止めている） | 最初の配布を確かめる前なら直さなくてよい。確かめた後なら `AUTO_DELIVER` を `true` にする |
| 配っていない（FAD に、このコミットより新しい版がある） | 直さなくてよい。`provision_ios` で流した物なら、今の main で流し直す |
| 最新のリリースにコミットの行が無い | Firebase でそのリリースを見る。元のコミットが分かれば、ノートの最後に `commit: <40桁のコミット>` の行を足す。分からなければリリースを消す。どちらかの後に再実行する |
| 最新のリリースとコミットが一直線に並んでいない | main に無いコミットが配られている。Firebase でそのリリースを消してから再実行する |
| この APK の番号が FAD の最新より小さい | Android は番号の小さい版を上書きで入れられない。「失敗した job だけ」ではなく「全部の job を再実行」で番号を付け直す |
| 最新のリリースは別の枝の物で、この実行より後に流された | stg だけで出る。この版を配りたい時は、再実行ではなく、その枝で `target=stg` を新しく流す。流し直しても出る時は、Firebase で最新のリリースを消してから流す |
| 配った物が FAD の最新になっていない | Firebase で最新のリリースを見る。その後に「全部の job を再実行」する |
| 自動の配布を止めているので、再実行からは配らない | 今の main で `target=prod` を流す |
| 足りない（Google の認証） | `main` の `dry_run` でも赤で終わる。下の「Google の認証」を直して流し直す |
| `iOS を作って配る`・`Android を配る` の失敗 | 上のどれでもなければ「失敗した job だけ再実行」。FAD の最新が同じコミットなら新しく作らず、同じ番号の AAB が Google Play の内部テストにあれば送らない |

### Google の認証（鍵なし）

FAD と Google Play へは、GitHub が job ごとに出す短い身分証で入る（Workload Identity Federation）。期限の切れる token も、JSON の鍵も持たない。

| 物 | 名前 |
|---|---|
| 身分証を確かめる所 | プロジェクト `equus-anatomy` の `workloadIdentityPools/github/providers/github` |
| 配信用のサービスアカウント | `app-delivery@equus-anatomy.iam.gserviceaccount.com` |

- 使えるのは、登録したリポジトリの `main` で動く job だけ。フォークや PR からは入れない（PR の dry run では Google の認証と Firebase の登録を確かめられない）。stg を feature ブランチから配る時は、そのブランチを一時的に足す
- 権限は、Firebase App Distribution の管理・Firebase の閲覧と、Play Console の「テストトラックへのリリース」だけ。本番リリースの権限は付けない
- Firebase の権限は、下のプロジェクトにそれぞれ付ける

| Firebase のプロジェクト | 使うワークフロー |
|---|---|
| `equus-anatomy`（番号 `318538396032`） | `deliver.yml`・`ios-device-sync.yml` |
| `r2-gallery-c0ca` | `r2-flutter-build.yml` |
| 番号 `452308374396`・`380147062326` | `fad-testers-watch.yml`（テスター一覧と表示名を読む） |
| `firebase_app_id` の入力で指すプロジェクト | `fad-external.yml` |

### store-build.yml の入力

`workflow_dispatch` のみ（Actions 画面から手動）。既定値のまま流すと **Android の AAB を作って artifact に置くだけ**。

| 入力 | 既定 | 意味 |
|---|---|---|
| `platform` | `android` | `android` / `ios` / `both` |
| `android_play` | `none` | `none`: Play に送らない。`validate`: Play API で edit を作って検証するだけ（commit しない＝Console 上に何も残らない）。`internal-draft`: **内部テストトラックに下書き**として登録（テスターへの公開・本番・審査提出はしない） |
| `ios_verify` | `false` | `true` で App Store Connect のパッケージ検証（`deliver verify_only`）まで。アップロードはしない |
| `build_number` | 空 | versionCode / CFBundleVersion を明示。空なら `scripts/build-number.sh` の番号 |

- secrets が揃っていない時は、送信や iOS ビルドを **warning を出して飛ばす**（失敗にはしない）。
- debug 署名の AAB は Play へは送らない（upload key の secrets が無ければ送信を飛ばす）。
- PR でも `fastlane/`・`app.json`・依存（`package.json`/`pnpm-lock.yaml`）・`patches/`・署名パッチを触った時は Android の AAB ビルドだけ走る。PR では secrets を使わず debug 署名で、どこにも送らない。
- Play の track は lane 側で `internal` に固定している。このワークフローからは `draft` で送る。production や段階公開へ進めるのは Play Console で人がやる。

### fastlane lane

| lane | 中身 | 外へ送るか |
|---|---|---|
| `ios tester_ipas` | 1回の archive から AdHoc 用と App Store 用の IPA を書き出す | 送らない |
| `ios match_adhoc` | App ID の登録と AdHoc の profile の作成・更新だけを行う | 送らない（Apple 側に profile を作る） |
| `ios testflight_internal` | `tester_ipas` の IPA を TestFlight の内部テストへ | TestFlight |
| `ios appstore_ipa` | match(appstore) + gym(app-store) で IPA を作る | 送らない |
| `ios store_dry_run` | `appstore_ipa` → `verify:true` なら ASC のパッケージ検証 | 送らない |
| `ios beta` | `appstore_ipa` → TestFlight アップロード | TestFlight |
| `android play_internal` | AAB を内部テストトラックへ（`status:` は `draft` か `completed`。`validate_only:true` で検証のみ。`version_code:` の番号がもうあれば送らない） | Play（内部テスト） |

`bundle exec fastlane lanes` で一覧が出る。メタデータ・スクショをストアへ上げる lane は**置いていない**（文言・スクショの確定は提出時の判断なので、#55 で `deliver` / `supply` を手で流す）。

## 必要な GitHub secrets

secrets の値はリポジトリに置かない。作成・更新はリポジトリ管理者が GitHub の Settings → Secrets and variables → Actions で行う。

| secret | 使う所 | 状態 |
|---|---|---|
| `ANDROID_KEYSTORE_BASE64` | upload key（`.jks` を base64） | 既存（`deliver.yml` で使用中） |
| `ANDROID_KEYSTORE_PASSWORD` | 同上 | 既存 |
| `ANDROID_KEY_ALIAS` | 同上 | 既存 |
| `ANDROID_KEY_PASSWORD` | 同上 | 既存 |
| `ASC_KEY_ID` / `ASC_ISSUER_ID` / `ASC_KEY_P8` | App Store Connect API キー | 既存（`deliver.yml` / `ios-testflight.yml`） |
| `MATCH_PASSWORD` / `MATCH_SSH_KEY` | match の証明書リポジトリ（`ritmo-inc/apple-certificate`） | 既存 |

## Google Play の初回だけ人がやること

- Play Console でアプリ（`com.equusanatomy.app`）を作成する。API ではアプリを作れない。**「無料」で作る**（下の「価格」）。下線入りの ID で作った枠は ID を変えられないので使わない
- 配信用のサービスアカウントを「ユーザーと権限」で招待する
- **最初の 1 本の AAB は Play Console から手でアップロードする**。Play API は「一度も AAB が上がっていないアプリ」への送信を受け付けない。`deliver.yml` を `stores` 付きで流し、artifact に残る AAB を落として Console の内部テストに上げる
- Play App Signing の登録（下記）

### Play App Signing（提出時に決めること）

今の `ANDROID_KEYSTORE_*` は **upload key** として扱う。AAB は upload key で署名して Play へ送り、Play が配信用のアプリ署名鍵で署名し直す。
初回アップロード時に Console でどちらかを選ぶ:

- **(推奨) Google にアプリ署名鍵を生成させる**。鍵を失くしても upload key のリセットで復旧できる。ただし Play 経由の APK と FAD の APK（upload key 署名）は**署名が違う**ので、FAD 版を入れた端末は Play 版へ上書きできない（一度アンインストールが要る）
- 今の鍵をアプリ署名鍵として Play へ預ける（PEPK）。FAD 版と Play 版の署名が揃うが、その鍵を Google に渡すことになる

どちらにするかは提出時（#55）に決めて、ここに結果を書く。

## 提出時に人が埋める値（一覧）

### 共通

| 項目 | 値 / 状態 |
|---|---|
| プライバシーポリシー URL | `https://equus-anatomy-84f.pages.dev/privacy-policy.html`（**#45 で 404 を解消してから**。`fastlane/metadata/*/privacy_url.txt` に仮置き） |
| サポート URL | 仮に GitHub Issues（`fastlane/metadata/*/support_url.txt`）。独自のサポートページ・連絡先メールにするかは要判断 |
| 連絡先メール | 未定（審査・Play のデベロッパー連絡先に要る） |
| 画像の権利 | `assets/anatomy/PROVENANCE.md` の確認（#42）が済むまで提出不可 |
| 獣医監修 | #13 の結果に合わせて説明文の【ご注意】を更新する |
| ストア文言 | `fastlane/metadata/` は下書き。最終化は人 |
| 価格 | **無料で公開し、後から買い切りのアプリ内課金を足す。金額は未定。** Google Play は、一度無料で出したアプリを有料に変えられない（[公式](https://support.google.com/googleplay/android-developer/answer/6334373)）ので、売るのはアプリ本体ではなくアプリ内課金にする |
| 配信国 | 未定 |

### App Store Connect

| 項目 | 値 / 状態 |
|---|---|
| Apple Developer Program / ASC のアプリレコード | `com.equusanatomy.app` の枠を新しく作る。前の ID（`jp.co.ritmo.equusanatomy`）の枠はビルドを上げてあるので、ID だけ替えることはできない |
| ASC API キー | 既存 secrets（上表） |
| カテゴリ | 下書き: プライマリ `EDUCATION`、セカンダリ `REFERENCE`（`fastlane/metadata/*_category.txt`） |
| 著作権表記 | 下書き: `2026 kouiso / ritmo`（`fastlane/metadata/copyright.txt`） |
| 年齢制限（Age Rating） | 質問票は人が回答。暴力・性的表現・課金・UGC・Web 閲覧はいずれも「なし」。「医療・治療情報」は解剖図・解説を含むので頻度の答え方を要判断 |
| App のプライバシー | [app-privacy.md](app-privacy.md) のとおり「データの収集なし」 |
| 輸出コンプライアンス | `ITSAppUsesNonExemptEncryption=false`（app.json）で申告済み |
| App Review 用の連絡先 | 氏名・電話番号・メール（未定） |
| デモアカウント | 不要（ログイン機能なし） |
| レビューメモ | 「通信なし・ログインなし・学習用教材。解剖学的正確性は未監修である旨をアプリ内に表示」程度 |
| iPad スクショ | `supportsTablet: true` なので必須（[screenshots.md](screenshots.md)） |

### Google Play Console

| 項目 | 値 / 状態 |
|---|---|
| デベロッパーアカウント | 未確認（登録料・本人確認が要る） |
| サービスアカウント | `app-delivery@equus-anatomy.iam.gserviceaccount.com`（上の「Google の認証」） |
| アプリのアクセス権 | 全機能がログイン不要で使える |
| 広告 | 含まない |
| コンテンツのレーティング（IARC） | 人が回答。暴力・性・薬物・ギャンブル・UGC はいずれも「なし」。解剖図（内臓を含む）の扱いは質問の文言を見て判断 |
| ターゲット層 | 要判断（子ども向けにしない場合は 13 歳以上などを選ぶ。ファミリー向けにするとポリシーが増える） |
| データセーフティ | [data-safety.md](data-safety.md) のとおり「収集・共有なし」 |
| 健康アプリ申告 | 学習用の教材で、診断・治療機能は無い旨で回答する想定（要確認） |
| ストアの掲載情報 | `fastlane/metadata/android/` の下書き。アイコン 512×512・フィーチャーグラフィック 1024×500・スクショは [screenshots.md](screenshots.md) |
