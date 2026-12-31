# 第1章 はじめに — WebGPU に置き換える

対応するコード：`src/webgl2/ch01/` と `src/webgpu/ch01/`（どちらも 01_canvas 〜 05_attributes-final）

## 1. ひとことで言うと

WebGL2 は「キャンバスから描画の窓口を1つもらえば、すぐ命令を出せる」。
WebGPU は「使う GPU を選び、装置（デバイス）を受け取り、キャンバスをその装置用に設定して、命令を録ってからまとめて送る」。
第1章の「画面を1色で塗る」だけでも、この違いがすべて出てくる。

## 2. この章の WebGL2 の流れ

1. `<canvas>` を置く
2. `canvas.getContext('webgl2', 属性)` で描画の窓口（コンテキスト）を受け取る。失敗すると `null`
3. `gl.clearColor(r, g, b, a)` で「塗る色」を設定する
4. `gl.clear(gl.COLOR_BUFFER_BIT)` で塗る
5. `gl.getParameter(gl.COLOR_CLEAR_VALUE)` で、今の設定を読み戻せる

ポイントは、`gl` が「今の色」「今の設定」を覚えている入れ物であること。設定した値は次に変えるまで残り、どの関数からでも読み書きできる。

## 3. WebGPU に置き換えると

```js
if (!navigator.gpu) { /* WebGPU が使えないブラウザ */ }
const adapter = await navigator.gpu.requestAdapter();   // 使う GPU を選ぶ（非同期）
const device  = await adapter.requestDevice();          // その GPU の装置を受け取る（非同期）

const context = canvas.getContext('webgpu');
context.configure({
  device,
  format: navigator.gpu.getPreferredCanvasFormat(),     // その端末で効率の良い色の並び
  alphaMode: 'opaque',
});

// 塗る：命令を録る → 送る
const encoder = device.createCommandEncoder();
const pass = encoder.beginRenderPass({
  colorAttachments: [{
    view: context.getCurrentTexture().createView(),     // 今フレームの描き先
    loadOp: 'clear',                                    // 始めに塗りつぶす
    clearValue: [0.2, 0.8, 0.2, 1],
    storeOp: 'store',                                   // 結果を残す
  }],
});
pass.end();
device.queue.submit([encoder.finish()]);
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `canvas.getContext('webgl2')` | `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` | WebGPU は最初の2段が非同期（`await`） |
| `gl.clearColor()` ＋ `gl.clear()` | 描画パスの `loadOp: 'clear'` と `clearValue` | 「塗る」は独立した命令ではなく、パスの始め方の指定 |
| `gl.getParameter(gl.COLOR_CLEAR_VALUE)` | なし（JS 側の変数で持つ） | WebGPU は「今の設定」を覚えていない |
| 属性 `antialias: true` | 自分で多重サンプルのテクスチャを作る（第9章） | 既定で自動、がない |
| 属性 `depth` / `stencil` | 自分で深度テクスチャを作る（第4・6章） | 同上 |
| 属性 `alpha` / `premultipliedAlpha` | `configure` の `alphaMode: 'opaque' / 'premultiplied'` | |
| 属性 `preserveDrawingBuffer` | なし | 前の絵を残したいなら自前のテクスチャに描いてコピーする |
| 属性 `powerPreference` | `requestAdapter({ powerPreference })` | GPU を選ぶ段で指定する |
| `gl.getError()` | `device.pushErrorScope()` / `popErrorScope()`、`uncapturederror` イベント | WebGPU のエラーは Promise で後から届く |
| `webglcontextlost` イベント | `device.lost`（Promise） | 失ったら装置を取り直す |

## 4. 何が変わったか、なぜか

**(1) 「覚えている入れ物」から「その場で全部渡す」へ**
WebGL2 の `gl` は、色・深度・ブレンドなどの設定をすべて内部に覚えている。便利だが、どこかで設定を変えたまま戻し忘れると、無関係な描画まで変わる。描く命令が来るたびに、ブラウザは「今の設定の組み合わせで本当に描けるか」を確かめ直す必要もある。
WebGPU は「今の色」を持たない。塗る色は、その描画パスを始めるときに直接渡す。この「必要なものをその場で全部渡す」は、第2章のパイプラインでさらにはっきりする。

**(2) 命令を「すぐ実行」から「録ってからまとめて送る」へ**
WebGL2 の `gl.clear()` は呼んだ瞬間に命令として出ていく（ように見える）。WebGPU は、エンコーダーに命令を録り、`finish()` で1本の命令列にし、`queue.submit()` でまとめて送る。録る作業は GPU を待たずに進むので、1フレーム分を録って1回送る、という形が自然に作れる。

**(3) 「GPU を選ぶ」「何を使うか宣言する」段がある**
WebGPU は、アダプター（GPU）を選んでから装置を受け取る。装置を受け取るときに、使う追加機能（features）と上限値（limits）を宣言する。宣言しなかった機能は、その GPU が持っていても使えない。どの端末でも同じ動きにするための作り。

## 5. 速さの観点

- **GPU の返事を待つ命令は遅い**：WebGL2 の `gl.getError()` や `gl.readPixels()` は、それまでの命令が GPU 側で済むのを待つことがある。毎フレーム呼ぶと、CPU と GPU が交互に待ち合う。WebGPU には、その場で待つ読み出しがそもそもない。エラーも読み戻しも Promise で後から受け取る。
- **送る回数を少なく**：WebGPU では `queue.submit()` を1フレームに1回程度にまとめるのが基本。物ごとに submit すると、そのたびに GPU 側との受け渡しが発生する。
- **上限値は自分で上げる**：WebGPU の上限値（たとえば1つのストレージバッファに入る大きさ）は、既定ではどの端末でも動く控えめな値になっている。大量のデータを1つのバッファに入れたいなら、`adapter.limits` で端末の本当の上限を見て、`requestDevice({ requiredLimits })` で上げておく必要がある。大量のモデルデータでつまずきやすい所。

## 6. この章で扱う WebGPU 独自の機能

- **アダプターと装置**：`navigator.gpu` → `GPUAdapter` → `GPUDevice`。以降のバッファ・テクスチャ・パイプラインは、すべてこの装置から作る。
- **キャンバスの設定（configure）**：キャンバスと装置を結び付け、色の並び（format）を決める。`getPreferredCanvasFormat()` は端末ごとに `bgra8unorm` か `rgba8unorm` を返す。決め打ちせず、これを使う。
- **命令の録り方**：コマンドエンコーダー → 描画パス → `finish()` → `queue.submit()`。第2章以降の描画は、すべてこの枠の中に書く。
- **エラーの受け取り方**：`device.pushErrorScope('validation')` で囲み、`popErrorScope()` の Promise でエラーを受け取る。囲んでいないエラーは `device` の `uncapturederror` イベントに届く。開発中はこのイベントで `console.error` に出しておくと、黙って何も描かれない状態に気づける。

## 7. つまずきやすい所

- **`getCurrentTexture()` は毎フレーム呼ぶ**：描き先は表示のたびに入れ替わる。前のフレームで受け取ったものを使い回してはいけない。
- **既定の設定は何もない**：WebGL2 では、何もしなくてもアンチエイリアスと深度バッファが付いてくる。WebGPU ではどちらも自分で作る。第4章で深度、第9章でアンチエイリアス（MSAA）を扱う。
- **HTTPS でしか使えない**：`navigator.gpu` は安全な接続（HTTPS か localhost）でしか出てこない。
- **初期化が非同期**：`requestAdapter` と `requestDevice` は `await` が要る。描画ループは、装置を受け取ってから始める。
- **`requestAdapter()` は `null` を返すことがある**：`navigator.gpu` があっても、使える GPU が無ければ `null`。両方を確かめる。
- **WebGL2 の `gl.clear()` はビューポートの影響を受けない**：本のコードは塗ったあとに `gl.viewport(0, 0, 0, 0)` を呼んでいるが、塗る範囲には効かない（効くのはシザーテストと書き込みマスク）。WebGPU でも `loadOp: 'clear'` は描き先全体を塗る。

## 8. 2024年のコードの見直し

- `src/webgpu/ch01/ch01_04_showroom.html`：WebGPU 版のフォルダにあるが、中身は WebGL のまま（`utils.getGLContext` を使い、`webgpu/common/js/` に無い `Program.js` などを読み込んでいる）。置き換えていない。
- `src/webgpu/ch01/ch01_05_attributes-final.html`：キーを押すたびにエンコーダーを作って塗っている。この例ならよいが、実際のアプリでは「キーは色の変数を変えるだけ」「塗るのは `requestAnimationFrame` の描画ループの中で1回」に分けたほうがよい。描く場所が1か所にまとまり、第5章のアニメーションにもそのままつながる。
- 同じファイル：`adapter.requestDevice()` に `requiredLimits` も `uncapturederror` の受け取りも無い。今後の章のために、装置を受け取る所に `device.addEventListener('uncapturederror', e => console.error(e.error.message))` を足しておくとよい。
- 同じファイル：WebGL2 版の数字キー判定 `event.keyCode` は古い書き方。WebGPU 版は `event.key` に直してあり、こちらがよい。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu 最初の三角形](https://wno.jp/webgpu/first-triangle)
- [wno.jp/webgpu loadOp / clearValue](https://wno.jp/webgpu/clear-color)
- [wno.jp/webgpu getCurrentTexture](https://wno.jp/webgpu/render-loop)
- [wno.jp/webgpu pushErrorScope](https://wno.jp/webgpu/error-scope)
- wno.jp/webgl コンテキストと属性（記事予定）

**仕様・MDN**
- [WebGPU 仕様](https://www.w3.org/TR/webgpu/)
- [MDN GPU.requestAdapter()](https://developer.mozilla.org/en-US/docs/Web/API/GPU/requestAdapter)
- [MDN GPUAdapter.requestDevice()](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice)
- [MDN GPUCanvasContext.configure()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCanvasContext/configure)
- [MDN GPUDevice.pushErrorScope()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/pushErrorScope)
- [MDN HTMLCanvasElement.getContext()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)（WebGL の属性一覧）
- [MDN WebGLRenderingContext.clear()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/clear)

## 10. 描画を速くする施策

第1章は「描く準備」の章。描く前の設定（いつ描くか・何ピクセル描くか・どの GPU を使うか・何を付けるか）だけでも、大量のモデルデータの表示はかなり軽くなる。

### 必要なときだけ描く
- **何が速くなるか**：CPU と GPU の両方。止まっている間の仕事がゼロになる（発熱と電池も減る）
- **WebGL2 では**：`requestAnimationFrame` を毎フレーム回し続けず、「カメラが動いた」「物が変わった」ときだけ1回描く。描かなかったフレームは、前の絵がそのまま表示される
- **WebGPU では**：同じ考え方。描かないフレームは `getCurrentTexture()` を呼ばず、`queue.submit()` もしない。キャンバスは前の絵を表示し続ける
- **大量のモデルデータでの効きどころ**：図面を眺めている・説明を読んでいる時間が長いので、その間の負荷が無くなる。回転中だけ全力で描けばよい
- **注意**：描く理由（変わったという印）を1か所で管理しないと、「変わったのに描かれない」不具合になる

### 描画の解像度を調整する
- **何が速くなるか**：GPU 側（ピクセルの数＝色の計算とメモリの帯域）
- **WebGL2 では**：`canvas.width = cssWidth * Math.min(devicePixelRatio, 上限)` のように、端末の画素密度に上限を付ける。回転中だけ解像度を下げ、止まったら戻す
- **WebGPU では**：同じく `canvas.width` / `canvas.height` で決まる。深度テクスチャや MSAA 用のテクスチャも同じ大きさで作り直す
- **大量のモデルデータでの効きどころ**：画素密度 3 の端末で上限を 2 にするだけで、ピクセルの数は半分以下になる（3×3=9 → 2×2=4）
- **注意**：大きさを変えると、深度テクスチャなど描き先の作り直しが要る。回転のたびに作り直すと逆に重いので、回転中用と静止用の2組を持つか、表示の範囲（ビューポート）だけを変える

### GPU の選び方と上限値
- **何が速くなるか**：GPU 側（性能の高い GPU を使う）と、データを大きなバッファにまとめられること
- **WebGL2 では**：`getContext('webgl2', { powerPreference: 'high-performance' })`。上限値は `gl.getParameter(gl.MAX_TEXTURE_SIZE)` などで読むだけで、上げることはできない
- **WebGPU では**：`requestAdapter({ powerPreference: 'high-performance' })`。既定の上限値は控えめ（例：`maxBufferSize` 256MiB、`maxStorageBufferBindingSize` 128MiB）なので、`adapter.limits` を見て `requestDevice({ requiredLimits })` で必要な分だけ上げる
- **大量のモデルデータでの効きどころ**：数十万部品の行列・色・頂点を大きなバッファにまとめる設計（第3・5章）は、上限値を上げないと入りきらないことがある
- **注意**：`powerPreference` は希望であって、必ずその GPU になるとは限らない

### 既定で付く重いものを外す
- **何が速くなるか**：GPU 側（メモリの量と帯域）
- **WebGL2 では**：`antialias` は既定で `true`（MSAA の分だけメモリと帯域を使う）。要らない場面では `false` にして、必要なら後処理の軽いアンチエイリアスに置き換える。`preserveDrawingBuffer` は既定の `false` のままにする（仕様は「`true` にすると一部の環境で大きく遅くなりうる」と注意している。描き先を入れ替えるだけで済まず、写す手間が増えるためとされる）
- **WebGPU では**：既定で付くものが無い。深度・MSAA・ステンシルは、要るものだけ自分で作る
- **大量のモデルデータでの効きどころ**：回転中は MSAA を切り、止まったら MSAA を付けて描き直す、という切り替えが WebGPU だと素直に書ける（パイプラインと描き先を2組持つ）
- **注意**：WebGL2 の `antialias` はコンテキストを作るときにしか決められない。途中で切り替えるなら、自前の MSAA 描き先（`renderbufferStorageMultisample`）を使う

## 11. 動画

「設計の考え方」の1本だけ日本語で、ほかは英語（字幕も英語）。チャプター名と字幕で中身を確かめて選んだ（2026-12-31）。第1章は全体像をつかむ章なので、WebGPU 側は「WebGL と何が違うか」を通しで話す動画を選んだ。

### WebGL2
- [Fun with WebGL 2.0 : 001 The first Vertex](https://www.youtube.com/watch?v=J9NC6Zf2uk4)（SketchpunkLabs・11分・2017年）：コンテキストを受け取り、シェーダーとバッファを用意して、点を1つ描くまで。この章の流れとそのまま重なる。

### WebGPU
- [Migration from WebGL to WebGPU](https://www.youtube.com/watch?v=KOuzoUQhhrE)（Conf42・24分・2023年）：アダプター・デバイス・キャンバスの設定から、プログラムとパイプラインの違い、uniform、クリップ空間、テクスチャの向きまでを、WebGL と並べて比べる。
- [Introduction to WebGPU（CIS 565 Fall 2023）](https://www.youtube.com/watch?v=41pC1MLMVdA)（Brandon Jones・1時間57分・2023年）：Chrome の WebGPU 実装側の人による大学の講義。最初の三角形、シェーダーへの資源の渡し方、パイプラインを止まらずに作る方法、render bundle。長いので、章を進めながら分けて見るとよい。

### 設計の考え方
- [【歴史】オブジェクト指向は失敗だったのか。35年のすれ違いの歴史。](https://www.youtube.com/watch?v=XqpQ549I7AM)（直也テック・36分・2026年・日本語）：描画の解説ではなく、設計の歴史の動画。「人が見る形（階層）と、プログラムが速く動く形（配列）は分けてよい」という、ツリー構造と描画リストを分ける理由を説明している。見る所は 1:38〜2:20（部品は番号だけ、データは種類ごとの配列）、4:16〜4:57（編集画面は階層、裏側は配列）、14:09〜14:50（並べて持つと速い理由）、32:00〜32:25。元は Casey Muratori の講演「The Big OOPs」。
