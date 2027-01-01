# 再学習の記録（2026）

『初めての WebGL 2』（オライリー・ジャパン）を第1章から読み直し、各章の中身を WebGPU に置き換えて違いを確かめる。
このリポジトリの `src/webgl2/` と `src/webgpu/` は、2024年に同じ本で書いたコード。

計画の全体は [plan.html](plan.html)（`npx serve` で開く）。

## 1章の進め方

1. 本の章を読む。分からない所はその場で質問する
2. 読み終えたら、その章の話題に関係する「描画を速くする施策」の説明を受ける（`chNN/notes.md` の 10 節）
3. 教本 `chNN/notes.md`（その章を WebGPU に置き換えた解説。全章ぶん先に書いてある）を読む。質問への答えは `chNN/qa.md` に足す（教本とは分け、公開ページには載せない）
   - 読むときは `chNN/index.html`（`notes.md` から作った写し。動画はサムネイル付き）と `chNN/qa.html`（`qa.md` の写し）。直したら `node review/build.mjs` で作り直す
   - 11 節に、その章に合う YouTube の動画（WebGL2・WebGPU）を並べてある
4. 問題を解く（3問 × WebGL2 版・WebGPU 版。4択）→ `chNN/quiz.md`
5. 採点と解説を受ける → `chNN/quiz.md`
6. 質問した所・間違えた所を [questions.md](questions.md) に足す

## 進み具合

| 章 | 題 | 読了 | 正答 | ノート | 問題 |
|---|---|---|---|---|---|
| 1 | はじめに | 2026-12-31 | 5/6 | [教本](ch01/notes.md)・[HTML](ch01/index.html) | [問題](ch01/quiz.md) |
| 2 | 描画 | 2027-01-01 | | [教本](ch02/notes.md)・[HTML](ch02/index.html) | [問題](ch02/quiz.md) |
| 3 | ライト | | | [教本](ch03/notes.md)・[HTML](ch03/index.html) | |
| 4 | カメラ | | | [教本](ch04/notes.md)・[HTML](ch04/index.html) | |
| 5 | アニメーション | | | [教本](ch05/notes.md)・[HTML](ch05/index.html) | |
| 6 | 色・深度テスト・アルファブレンド | | | [教本](ch06/notes.md)・[HTML](ch06/index.html) | |
| 7 | テクスチャ | | | [教本](ch07/notes.md)・[HTML](ch07/index.html) | |
| 8 | ピッキング | | | [教本](ch08/notes.md)・[HTML](ch08/index.html) | |
| 9 | 総まとめ（車のショールーム） | | | [教本](ch09/notes.md)・[HTML](ch09/index.html) | |
| 10 | 応用 | | | [教本](ch10/notes.md)・[HTML](ch10/index.html) | |

## quiz.md の書き方

1問ごとに、WebGL2 版と WebGPU 版を並べる。どちらも4択で、いちばん正しいものを1つ選ぶ。各問題の最後に「参考」として、その問題を詳しく説明している記事へのリンクを付ける。

```markdown
## 問1 〈論点の名前〉

### WebGL2 版
〈問題〉

- A. 〈選択肢〉
- B. 〈選択肢〉
- C. 〈選択肢〉
- D. 〈選択肢〉

- 解答：〈kusano の答え（A〜D）〉
- 採点：○ / △ / ×
- 解説：〈なぜそうなるか〉

### WebGPU 版
〈問題〉

- A. 〜 D. 〈選択肢〉

- 解答：
- 採点：
- 解説：

**参考**
- [wno.jp/webgpu 〈項目名〉](https://wno.jp/webgpu/〈slug〉)
- [wno.jp/webgl 〈項目名〉](https://wno.jp/webgl/〈slug〉)（記事予定）
- [MDN 〈ページ名〉](〈URL〉)
```

- 参考は、wno.jp の記事 → [WebGPU Fundamentals](https://webgpufundamentals.org/webgpu/lessons/ja/)・[WebGL2 Fundamentals](https://webgl2fundamentals.org/webgl/lessons/ja/)（そこに載っている話題）→ MDN・仕様・Chrome の解説、の順に並べる
- まだ記事が無い論点は「（記事予定）」と書き、[questions.md](questions.md) に候補として積む。記事ができたら注記を外す
- wno.jp/webgl はまだ無い（2026-12-26 時点で 404）。WebGL2 の記事はここに作っていく

## 記事の決まりごと

- 記事には動くデモを入れる
- 記事はまず手元で作って確認する。公開する前に毎回「公開してよいか」を確かめ、OK が出てから公開する

## 公開ページ

- GitHub Pages（https://kusanogithub.github.io/study-webgpu/）で公開するのは、`published-pages.txt` に書いたページだけ（各章の教本 `index.html` と、第1章の図解2ページ）
- 質問への答え（`qa.md`・`qa.html`）、問題、計画、この README は公開ページに載せない（リポジトリは公開なので、GitHub 上では見える）
- 公開ページを更新するときは `review/publish.sh` を実行する

## 復習のしかた

- まず [questions.md](questions.md) を上から見る。間違えた所と質問した所だけが並んでいる
- 章を見返すときは `quiz.md` の問題だけを読み、答えを隠して解き直す
- コードで確かめたいときは、`notes.md` に書いてある `src/webgl2/`・`src/webgpu/` の該当ファイルを開く
