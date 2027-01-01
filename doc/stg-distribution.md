# STG 配布の回し方（Firebase App Distribution）

issue #240。EQUUS の検証用配布。本番とは別のアプリ（`.stg` サフィックス）として端末に共存インストールできる。

## 構成

| | 本番 (prod) | 検証 (stg) |
|---|---|---|
| Android package / iOS bundle id | `com.equusanatomy.app` | `com.equusanatomy.app.stg` |
| 表示名 | EQUUS 馬体解剖 | EQUUS 馬体解剖 (STG) |
| Firebase プロジェクト | `equus-anatomy`（番号 `318538396032`。両環境とも同じ） | 同じ |
| FAD アプリ | 上の ID で登録したアプリ | 上の ID で登録したアプリ |
| FAD テスターグループ | `equus-testers-android` / `equus-testers-ios` | `stg-testers`（iOS・Android 共通） |
| iOS 署名 | match adhoc `com.equusanatomy.app` | match adhoc `com.equusanatomy.app.stg`（同じ証明書・同じ登録端末群） |

仕組み:

- `app.config.ts` が `APP_VARIANT=stg` で id と表示名に `.stg` / `(STG)` を付ける。未設定なら app.json の本番値そのまま
- `deliver.yml` の `target` 入力（`prod`/`stg`）が `APP_VARIANT`・FAD app・グループを一括で切り替える
- `scripts/fad-target.mjs` が最初に target・ref を検査し、`app.json` の ID から FAD のアプリを Firebase に聞いて引く。app id を secrets に写して持たんので、ID を変えても古いアプリへ配る事故が起きん
- prebuild 後に生成物の `applicationId` / `CFBundleIdentifier` を期待値と照合する（stg ビルドを本番 id のまま出す事故を止める）

## 配布する

main に入った変更は、自動で stg に届く。見て良ければ、同じ main を `target=prod` で流して本番のテスターとストアのテスト用へ出す。
手で流す時は GitHub Actions → `Deliver` → Run workflow:

| 入力 | 意味 |
|---|---|
| Use workflow from | 配布したいコードのブランチ。prod は `main` 固定（main 以外で prod を選ぶとガードが落とす）。stg は feature ブランチからも回せる |
| platform | android / ios / both |
| target | `stg` = 検証版（既定）。`prod` = 本番 |
| provision_ios | iOS の profile を match で作り直す（stg 初回・端末追加時のみ ON） |
| stores | stg では使わん（ストアへは送らん） |
| release_notes | テスターに見せる文面。空なら `<target> <sha>` |

stg 初回（iOS）は `target=stg` + `provision_ios=true` で `.stg` の adhoc profile を作りながら配布する。
以降は `provision_ios=false` でよい。端末を増やす時だけ再度 true にする。

落ち方の見方: `行き先と認証の確認` が落ちた=target・ref の不一致、Firebase の認証切れ、または Firebase にその ID のアプリが無い。`Verify applicationId/bundle id` が落ちた=ビルド物の id が target と違う（app.config.ts・prebuild の確認）。

## テスターを stg に入れる

`stg-testers` グループに入れると両 OS の stg リリースが届く。片 OS だけにしたい場合は人数が増えてから prod と同じく OS 別グループに割る（下記「判断」）。
招待・追加は `fad-invite` skill の手順どおり（env=stg、project=EQUUS、OS、人を一人一回答える）。招待した人が FAD の案内から UDID を提出すると端末登録の流れに乗る。

## iOS の端末追加（stg）

`.stg` の adhoc profile は本番と同じ Apple 登録端末群を使う。本番テスターの端末は追加手続きなしで stg も入る。

`ios-device-sync.yml` は Firebase のプロジェクト単位で端末の UDID を読むので、stg にしか居ないテスターの端末も登録する。新しい端末があれば stg の iOS を配り直す（毎日の定期実行か、`rebuild` を付けた手動実行）。

起動した配布が失敗した時や `rebuild` を外して流した時も、端末の一覧は保存されることがあり、同じ一覧では配り直さない。起動された `deliver.yml` の結果を確かめ、届いていなければ `target=stg` + `provision_ios=true` で直接流す。

定期実行を待たずに手で足す時:

1. 端末を登録する:

   ```bash
   # 先に gcloud auth application-default login で Firebase に入っておく
   FIREBASE_IOS_APP_ID=<stg の app id> ASC_API_KEY_PATH=<asc key json> \
     bundle exec fastlane ios register_devices_from_firebase
   ```

   （lane は `app:` 引数も取れる。`firebase_app_distribution_get_udids` が stg アプリの端末一覧を取り、`register_devices` が Apple Portal へ登録する）
2. `deliver.yml` を `target=stg` + `provision_ios=true` で回すと match が `.stg` profile を新端末込みで作り直してから署名・配布する

## secrets 一覧

Firebase へは鍵なしで入る（`doc/store/README.md` の「Google の認証」）。feature ブランチから配る時は、そのブランチを認証の許可に足してから流す。

| secret | 用途 |
|---|---|
| `ANDROID_KEYSTORE_*` | Android 署名（stg も同じ upload key で署名する） |
| `ASC_*` `MATCH_*` | iOS 署名（`ritmo-inc/apple-certificate` の match repo。.stg 用 profile もここに置く） |

## 判断とその理由

- **別 FAD アプリ（`.stg`）にした**: 同一アプリの別グループだと「本番と同じアプリ id の別ビルド」になり端末で見分けがつかん。バリアント分離でホーム画面に2つ並ぶ。2026-10 の develop 運用でも同じ形で実配布できた（iOS 2026-10-11 run 成功）
- **stg グループは `stg-testers` 共通**: 2026-10 に作った既存グループで、当面の名簿は内部のみ。prod は OS 別（#232: 共通だと使わん OS の通知が届く）だが、stg の人数が増えたら `stg-testers-android` / `stg-testers-ios` を作って同じ形に割る
- **prod は main 限定**: 未マージのコードを本番テスターへ出せないようにする。stg は検証用途なので feature ブランチからの試し配布を許す
- **device-sync の配り直し先は stg**: 新しい ID の本番をまだ配っていないので、無人の実行から本番のテスターへは出さない。本番へは人が `deliver.yml` を `target=prod` + `provision_ios=true` で流す

## 残件（局長待ち）

実装はこの PR で揃った。実行系は資格情報と Firebase コンソールが要るので局長の判断を待つ:

- [ ] `target=stg` の初回 dispatch 実行（iOS は `provision_ios=true` を推奨。先に Firebase へ `com.equusanatomy.app.stg` のアプリを登録しておく）
- [ ] stg テスターの名簿決め（誰を `stg-testers` に入れるか。現状は kouiso のみ想定）
- [ ] iOS stg 専用端末が出た時の端末登録実行（上記 fastlane 手順）

## 参照

- 先行実装: 削除済み `develop` ブランチ（`7cbc57c` 系。2026-10-11 に stg の iOS 配布が 1 回成功）。本 PR はそれを main の現行構成（run.mjs 経由・OS 別グループ・choice 入力）へ移植したもの
- `deliver.yml` / `scripts/fad-target.mjs` / `app.config.ts` / `fastlane/Fastfile`（`tester_ipas`・`match_adhoc`・`register_devices_from_firebase` lanes）
- 検証証跡: `doc/evidence/240/`
