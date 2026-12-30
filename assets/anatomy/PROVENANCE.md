# 解剖図の来歴（PROVENANCE）

このディレクトリの 14 枚のうち、12 枚（skin/muscle/skeleton/organs × left/front/rear）は **AI 生成**。
残る 2 枚（`organs_female.jpg`・`organs_male.jpg`）は **1914 年の書籍の挿図**で、下の「雌雄の生殖器の図」に分けて書く。
次の「生成モデル」から「結論」までは AI 生成の 12 枚の話。

## 生成モデル（2026-10 確定）

**xAI「Grok Imagine」で生成**（version 表記 `0.0.0`、署名ライブラリ `org.contentauth.c2pa_rs 0.76.2`）。

一次証拠: `muscle_left.jpg`・`organs_left.jpg`・`skeleton_left.jpg`・`skin_left.jpg` の JPEG APP11 領域に C2PA manifest が埋め込まれ、`claim_generator_info.name = "Grok Imagine"`、`actions[].action = "c2pa.created"`、`softwareAgent = "Grok Imagine"` と記録されている。C2PA は画像の改竄耐性のある署名なので、生成ツールとしての一次情報になる。

- `_left` の4枚にのみ C2PA 署名が残る。`_front`・`_rear`（各 view の正面・背面）は署名が無く、左側望の加工派生か別途生成かはファイルからは確定できない（絵柄は同一系統）
- 生成日時の記録は manifest 内に見当たらない（git 履歴上の初出は 2026-09-07 頃）
- プロンプトの記録は残っていない

## 権利関係（一次情報）

- xAI Consumer Terms of Service（2026-10-08 時点、<https://x.ai/legal/terms-of-service>）: 「You Own Your User Content」「as between you and SpaceXAI, you retain your ownership rights to the User Content」。出力（Output）は利用者に所有権が認められ、商用利用を禁じる文言はない。SpaceXAI の名称・ブランド要素の使用には別途許可と帰属表示が要る
- ただし、AI 生成物に著作権が発生するかは法域によって未確定。ToS は契約上の権利移転であって、著作権の成立自体を保証するものではない

## 結論

**権利関係は「ToS 上は利用者所有」だが、AI 生成物の著作権成立自体が不透明なため、商用化では差替えを推奨**（#54 の商用化方針と #13 の監修と合わせて判断）。現状の学習デモ用途では xAI ToS の範囲内で使用可能と解釈できる。

### 差替え候補

| 候補 | ライセンス根拠 | 備考 |
|---|---|---|
| Ellenberger / Baum『Handbuch der Anatomie der Tiere für Künstler』旧版スキャン | 著作権保護期間満了（著者没後70年超）のパブリックドメイン | 馬の解剖図版が豊富。スキャン元（archive.org 等）の利用条件を確認 |
| Sisson『Anatomy of the Domestic Animals』旧版スキャン | 同上（パブリックドメイン） | 獣医解剖学の定番。図版はモノクロで切り抜き要 |
| 獣医師・イラストレーターへの依頼制作 | 制作契約で権利帰属を明文化 | 最も確実。監修（#13）と同時に進められる |

## 雌雄の生殖器の図（organs_female.jpg・organs_male.jpg、#215）

出典は Septimus Sisson『The Anatomy of the Domestic Animals』（W. B. Saunders、Philadelphia / London、1914 年）。
米国議会図書館の蔵書を Internet Archive が公開しているスキャン
<https://archive.org/details/anatomyofdomesti01siss>（PDF `anatomyofdomesti01siss.pdf`、2026-12-31 取得）を使った。

権利（2026-12-31 確認）

- 同じ頁の書誌（metadata）の `possible-copyright-status` は「The Library of Congress is unaware of any copyright restrictions for this item.」
- 1914 年の米国刊行で、米国ではパブリックドメイン
- 著者 Sisson は 1865–1924（上の metadata の creator）。挿図の「After …」に出る人は、Ellenberger が 1848–1929（<https://www.deutsche-biographie.de/sfz13049.html>）、Baum が 1864–1932（<https://www.deutsche-biographie.de/pnd117568740.html>）、Leisering が 1820–1892（<https://onlinebooks.library.upenn.edu/webbin/who/Leisering%2c%20August%20Gottlob%20Theodor%2c%201820%2d1892>）で、いずれも没後 70 年を超える
- 図517・518・520 は図の説明に他の出典の表示が無い。描いた人の名前は確かめていない（未確認）
- 序文によると、Sisson は Ellenberger・Baum・Schmaltz の図を許諾を得て使っている。ここで使う根拠は当時の許諾ではなく、上の刊行年と没年

| 板 | 図 | 頁（本 / PDF） | 図の説明にある出典 | 400dpi の頁画像から切り抜いた範囲（左, 上, 右, 下） | 板の上での幅 |
|---|---|---|---|---|---|
| organs_female | Fig. 530 牝馬の生殖器と周囲（側面） | 596 / 600 | After Ellenberger, in Leisering's Atlas | 290, 1320, 1600, 2110 | 1310 |
| organs_male | Fig. 517 雄の内部生殖器（背面） | 578 / 582 | 表示なし | 210, 400, 1030, 2020 | 656 |
| organs_male | Fig. 515 右の精巣と精索 | 573 / 577 | After Ellenberger-Baum | 940, 860, 1450, 1560 | 408 |
| organs_male | Fig. 520 包皮と陰茎の一部の矢状断 | 583 / 587 | 表示なし | 130, 864, 1610, 1670 | 608 |
| organs_male | Fig. 518 陰茎（側面） | 580 / 584 | 表示なし | 120, 1080, 1760, 1720 | 1312 |

加工は、PDF の頁を 400dpi で描いた画像からの矩形の切り抜き、Lanczos での縮小、暗色（RGB 20,20,20）の地への配置、
JPEG（品質 88）への保存だけ。描き足し・消去・色の変更はしていない。引き出し線の番号と図中の英字は原図のまま。

部位の座標は、図の凡例の番号・記号か図中の文字が指す形を AI がなぞった下書き（`source: draft`）で、人の確認を受けていない。

| 部位 | 図と凡例 |
|---|---|
| 卵巣・卵管・子宮角・子宮体・子宮頸・膣・外陰部・尿道（雌） | Fig. 530 の 1・2・3・5・5'・7・8/9・16 |
| 精巣・副精巣 | Fig. 515 の a'・g/h/i |
| 輸精管・前立腺・尿道球腺 | Fig. 517 の図中の文字 Vas deferens・Prostate、番号 3 |
| 陰茎 | Fig. 518（図全体が陰茎の側面） |
| 尿道（雄） | Fig. 520 の図中の文字 Urethra |

置いていない部位は 2 つ。乳腺は牝馬の図に描かれていない。精管膨大部は、本文が Fig. 517 を指すものの、図の中では
Vas deferens とだけ書かれていて範囲が分けて示されていない。

## assets/brand/

アイコン・スプラッシュ・favicon は `muscle_left.jpg`（上記 Grok Imagine 生成物）の頭頸部を切り出して作った派生物。同じ権利上の注意が適用される。
