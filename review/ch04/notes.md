# 第4章 カメラ — WebGPU に置き換える

対応するコード：`src/webgl2/ch04/`（01_model-view-translation 〜 06_projection-modes）と `src/webgpu/ch04/`（`4_1` 〜 `4_6` のフォルダ。6本そろっている）

## 1. ひとことで言うと

行列の考え方（モデル・ビュー・射影、カメラ＝ビュー行列の逆）は、WebGL2 と WebGPU でまったく同じ。
違うのは**奥行きの範囲**。WebGL2 は画面の奥行きを -1〜1 で表し、WebGPU は 0〜1 で表す。だから WebGL2 用に作られた射影行列をそのまま使うと、WebGPU では正しくない。
もう1つ、WebGPU には深度バッファが自動で付かないので、深度テクスチャを自分で作る。

## 2. この章の WebGL2 の流れ

1. モデルビュー行列で物を動かす（平行移動・回転）。`mat4.translate` / `mat4.rotate`
2. カメラの行列はモデルビュー行列の逆。カメラを右に動かすことは、世界を左に動かすことと同じ
3. 周回カメラ（物の周りを回る）と追跡カメラ（自分が動く）の2種類を作る
4. 射影行列で、遠近（`mat4.perspective`）と平行（`mat4.ortho`）を切り替える
5. `gl.enable(gl.DEPTH_TEST)` と `gl.depthFunc(gl.LEQUAL)` で、手前の物が奥の物を隠すようにする
6. 行列は1フレームに1回 `gl.uniformMatrix4fv` で渡し、物ごとにはマテリアルの色だけを変えて描く

## 3. WebGPU に置き換えると

```js
// 深度テクスチャ：キャンバスと同じ大きさで作る。大きさが変わったら作り直す
const depthTexture = device.createTexture({
  size: [canvas.width, canvas.height],
  format: 'depth24plus',
  usage: GPUTextureUsage.RENDER_ATTACHMENT,
});

// パイプラインに深度の設定を焼き込む
const pipeline = device.createRenderPipeline({
  /* … */
  depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
});

// パスに深度テクスチャを付ける
const pass = encoder.beginRenderPass({
  colorAttachments: [/* … */],
  depthStencilAttachment: {
    view: depthTexture.createView(),
    depthClearValue: 1.0,
    depthLoadOp: 'clear',
    depthStoreOp: 'store',
  },
});

// 射影行列は 0〜1 用を使う
mat4.perspective(fov, aspect, near, far);       // wgpu-matrix（WebGPU 用。0〜1）
mat4.perspectiveZO(out, fov, aspect, near, far); // gl-matrix 3.4 以降（ZO = 0〜1）
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| 奥行き -1〜1 | 奥行き 0〜1 | x と y は両方 -1〜1、上が +y |
| gl-matrix の `mat4.perspective` / `ortho` | wgpu-matrix の `perspective` / `ortho`、gl-matrix の `perspectiveZO` / `orthoZO` | WebGL2 用の行列を使うと手前が欠ける |
| 深度バッファは自動で付く | `createTexture({ format: 'depth24plus' })` を自分で | 大きさが変わったら作り直す |
| `gl.enable(gl.DEPTH_TEST)` ＋ `gl.depthFunc` ＋ `gl.depthMask` | パイプラインの `depthStencil`（`depthCompare`、`depthWriteEnabled`） | 描く途中で変えられない |
| `gl.clearDepth(1.0)` ＋ `gl.clear(DEPTH_BUFFER_BIT)` | `depthClearValue: 1.0` ＋ `depthLoadOp: 'clear'` | |
| `gl.viewport(x, y, w, h)`（y は下から） | `pass.setViewport(x, y, w, h, minDepth, maxDepth)`（y は上から） | 画面を分割するときに上下が逆になる |
| 行列は列優先の `Float32Array` | WGSL の `mat4x4f` も列優先 | gl-matrix / wgpu-matrix の配列をそのまま書ける |

## 4. 何が変わったか、なぜか

**(1) 奥行き 0〜1 にそろえた**
Direct3D・Metal・Vulkan は奥行きを 0〜1 で扱う。WebGPU はこれらの上で動くので、同じ決まりにそろえた。WebGL2 の -1〜1 は OpenGL の決まり。

**(2) WebGL2 用の射影行列を WebGPU で使うと何が起きるか**
WebGL2 用の行列は、手前の面（near）を -1 に、奥の面（far）を 1 に写す。WebGPU は奥行きが 0 より小さい所を捨てるので、near から「奥行き 0 に写る所」までが欠ける。far が near よりずっと大きいとき、その境目はおよそ near の2倍の距離になる。カメラのすぐ前の物が消える、平行投影なら手前半分が消える、という形で出る。
また、0〜1 のうち使われる範囲が狭くなるぶん、深度の細かさも損をする。

**(3) 深度も「パイプラインに焼き込む」と「パスに付ける」に分かれた**
深度の比べ方と書くかどうかはパイプラインに、深度テクスチャそのものはパスに付ける。パイプラインの `depthStencil.format` と、パスに付けた深度テクスチャの形式は一致していなければならない。深度テクスチャを付けたパスでは、深度の設定が無いパイプラインは使えない（逆も同じ）。

## 5. 速さの観点

- **カメラの行列は1つだけ置く**：射影・ビューの行列は、全部の物で同じ。第3章の group 0 に1つ置き、1フレームに1回 `writeBuffer` する。物ごとのバッファに同じ行列を複製すると、物の数だけ書き込みが増える。
- **手前から描く**：不透明な物を手前から奥へ順に描くと、奥の物の画素は深度テストで先に捨てられ、色の計算（フラグメントシェーダー）を飛ばせる。多くの GPU はこれを色の計算の前に行う。ただし、シェーダーで深度を書き換えたり `discard` したりすると、この早い段階の判定が効かなくなることがある。
- **使わない深度は残さない**：深度をそのパスの後で使わないなら `depthStoreOp: 'discard'` にする。タイル型の GPU（スマホ・タブレット）では、深度をメモリへ書き戻す手間が省ける。
- **物が10万個あったら**：
  - 物ごとに JS で `ビュー × モデル` を毎フレーム計算すると、それだけで重い。動かない物のモデル行列は起動時に一度だけ GPU に送り（第5章のストレージバッファ）、カメラの行列と掛けるのはシェーダーに任せる。
  - カメラに映らない物は描かない（視錐台カリング）。物ごとの箱（バウンディングボックス）を視錐台と比べる。10万個を毎回全部比べる代わりに、空間をツリー構造で分けて、映らない枝ごと飛ばす。

## 6. この章で扱う WebGPU 独自の機能

- **深度テクスチャと `depthStencil`**：形式は `depth24plus`（24ビット以上の深度）、`depth32float`（32ビット浮動小数）、ステンシル付きの `depth24plus-stencil8` など。`depth24plus` は実際の中身が端末で変わるので、中身を読みたいときは `depth32float` を使う。
- **reversed-Z（奥行きの反転）**：`depth32float` を使い、近い所を 1、遠い所を 0 に写す射影行列を作る。`depthClearValue: 0`、`depthCompare: 'greater'` にする。
  - なぜ効くか：浮動小数は 0 に近いほど細かく表せる。普通の写し方では遠くの物が 1 の近くに押し込まれ、細かさが足りずに面がちらつく（Z ファイティング）。反転すると、遠くの物が細かく表せる 0 の近くに来て、この2つの偏りが打ち消し合う。
  - WebGPU は最初から 0〜1 なので、この方法がそのまま使える。WebGL2 の -1〜1 の決まりでは、そのままでは同じ効果が得にくい。
- **大きな座標と float32 の精度**：
  - float32 の有効桁はおよそ7桁。座標が 300,000（m）なら、表せる間隔はおよそ 0.03m（3cm）になる。測量座標をそのまま頂点に入れると、頂点が3cm単位にそろってしまい、カメラを動かすと形が震える。
  - 対策は**原点移動（RTC：Relative To Center）**。頂点は「物やタイルの中心からの差」で持つ（小さい数なので float32 で足りる）。大きな数どうしの引き算（中心 − カメラの位置）は JS の数値（float64）で行い、結果の小さい数だけを GPU に送る。
  - これは深度の細かさとは別の問題。震えは頂点の位置、ちらつきは深度、と分けて考える。
  - 10万個の物すべてで中心を変えると、毎フレームの計算が増える。タイルごとに中心を1つ持ち、タイル単位で `ビュー × 中心の移動` を計算するのが実用的。

## 7. つまずきやすい所

- **深度テクスチャの作り直し忘れ**：キャンバスの大きさを変えたのに深度テクスチャが古い大きさのままだと、パスを始めるときにエラーになる。色と深度は同じ大きさ。
- **WebGL2 の `gl.clearDepth()` は 0〜1 に丸められる**：本のコード（`ch04_06`）は `gl.clearDepth(100)` としているが、実際には 1 として扱われる。
- **ビューポートの y は上から**：画面を上下に分けて描くとき、WebGL2 と逆になる。
- **射影行列のライブラリを混ぜない**：同じプロジェクトで gl-matrix の `perspective`（-1〜1）と wgpu-matrix の `perspective`（0〜1）を混ぜると、ページによって奥行きの扱いが違ってしまう。
- **near を小さくしすぎない**：深度の細かさは主に near で決まる（far を縮めるより near を上げるほうが効く）。near を 0.1 から 1 に上げるだけで、遠くのちらつきが大きく減ることがある。

## 8. 2024年のコードの見直し

- **良かった点**：`src/webgpu/ch04/` はすべて wgpu-matrix を使っていて、奥行き 0〜1 の行列になっている。大きさが変わったときに深度テクスチャも作り直している。
- 一方、第2章（`ch02_05`〜`09`）と第3章（`ch03_01`・`3_2`・`3_3`）はリポジトリ内の gl-matrix 2.7.0 の `mat4.perspective` を使っていて、-1〜1 用の行列のまま。gl-matrix 2.7.0 には `perspectiveZO` が無い。
- `4_5/ch04_05_car.html` と `4_6/ch04_06_projection-modes.html`：
  - `updateUniforms()` が毎フレーム、同じビュー・法線の行列（`4_6` は射影も）を、車の部品ごとのバッファ（約180個）に1つずつ書いている。さらに部品ごとに `createBindGroup` を毎フレーム呼んでいる。WebGL2 版は行列を1フレームに1回渡すだけ。カメラの行列は group 0 に1つ置き、物ごとの束は起動時に1回だけ作る。
  - `pass.drawIndexed(indexLength, objects.length)` で、インスタンスの数に物の数を渡している（`4_1`〜`4_4` も同じ）。インスタンス番号を使っていないので、すべての部品が同じ場所に約180回ずつ重ねて描かれている。1 にする。
  - 部品ごとに `wireframe ? linePipeline : trianglePipeline` を選んで `setPipeline` している。線の物と面の物を先に分けて並べておけば、パイプラインの切り替えは2回で済む。
  - 束を作るときも `object.wireframe` でどちらのパイプラインの `getBindGroupLayout(0)` を使うか分けているが、両方のパイプラインに同じ `uniformBindGroupLayout` を渡しているので、どちらで作っても両方で使える。
  - `loadByParts()` が Promise を返していないので、`Promise.all` は車の部品の読み込みを待っていない。`setupBuffers()` の時点で部品が読み込み途中のことがある。
- `src/webgl2/ch04/ch04_06_projection-modes.html`：`gl.clearDepth(100)` は 1 に丸められる（上の 7 節）。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu 物・見る・写すの行列](https://wno.jp/webgpu/mvp-matrices)
- [wno.jp/webgpu depthStencil](https://wno.jp/webgpu/depth-test)
- wno.jp/webgpu reversed-Z（記事予定）
- wno.jp/webgpu 大きな座標と原点移動（RTC）（記事予定）
- wno.jp/webgl 射影行列と奥行き -1〜1（記事予定）

**仕様・MDN**
- [WebGPU 仕様 座標系（Coordinate Systems）](https://www.w3.org/TR/webgpu/#coordinate-systems)
- [MDN GPUDevice.createTexture()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createTexture)
- [MDN GPUCommandEncoder.beginRenderPass()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCommandEncoder/beginRenderPass)
- [MDN GPURenderPassEncoder.setViewport()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/setViewport)
- [MDN WebGLRenderingContext.clearDepth()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/clearDepth)
- [MDN WebGLRenderingContext.depthFunc()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/depthFunc)
- [gl-matrix mat4.perspectiveZO](https://glmatrix.net/docs/module-mat4.html)
- [wgpu-matrix](https://wgpu-matrix.org/)

## 10. 描画を速くする施策

第4章は「カメラから何が見えるか」の章。見えない物・小さすぎる物を描かないのが、大量のモデルデータでいちばん効く施策になる。最後の「深度の精度と大きな座標」は速さではなく正しさの話だが、カメラと行列の話なのでここで扱う。

### 見えない部品を描かない（視錐台カリング）
- **何が速くなるか**：CPU 側（描く命令の数）と GPU 側（頂点の数）
- **WebGL2 / WebGPU とも**：API の機能ではなく、アプリ側で行う。部品ごとの境界箱をツリーの形（BVH・オクツリー（octree））にまとめ、カメラの見える範囲（視錐台）と重ならない枝は、まとめて飛ばす。完全に内側の枝は、中の部品を1つずつ調べずに全部描く
- **大量のモデルデータでの効きどころ**：拡大して一部を見ているとき、画面の外の数万部品を一度に省ける。ツリーにしておけば、調べる回数も部品数より大幅に少ない
- **注意**：結合（第2章）した塊は丸ごと見えるか見えないかになる。塊を大きくしすぎると、少しだけ見えている塊も全部描くことになる。空間的に近い部品どうしで結合する。
- **補足**：画面の中にあっても他の部品に隠れている物を省くには、隠れ判定のクエリを使う（WebGL2 は `beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, query)`、WebGPU は描画パスの `occlusionQuerySet` と `beginOcclusionQuery`）。結果はすぐには届かず、1フレーム以上遅れる（数フレームかかることもある）ので、前のフレームまでに届いた結果で判断する

### 画面で小さすぎる部品を描かない
- **何が速くなるか**：CPU 側と GPU 側。ほとんど見えない物の頂点処理が消える
- **WebGL2 / WebGPU とも**：境界球の半径を画面上のピクセル数に直し、数ピクセル未満なら描かない
- **大量のモデルデータでの効きどころ**：全体を見たとき、ボルトやワッシャーなど小さな部品は点にしか見えないのに、頂点の数は多い。ここを省くだけで頂点の数が大きく減る
- **注意**：省いた部品が消えたり出たりしてちらつくことがある。止まったら全部描く（第5章の「操作中は簡易表示」）と組み合わせる

### 遠い・小さい部品は粗いジオメトリーにする（LOD）
- **何が速くなるか**：GPU 側（頂点と三角形の数）
- **WebGL2 / WebGPU とも**：部品ごとに細かさの違うジオメトリーを何段階か用意し、画面上の大きさで選ぶ。同じ頂点バッファに段階ごとの番号の範囲を並べておけば、描くときに範囲（`firstIndex` と数）を変えるだけで切り替えられる
- **大量のモデルデータでの効きどころ**：曲面の多い部品（配管・ねじ）は三角形が多いので、遠くでは粗いジオメトリーで十分
- **注意**：粗いジオメトリーを作るのは読み込み前のデータ変換で行う。表示中に作ると重い

### 不透明な物を手前から描く
- **何が速くなるか**：GPU 側（隠れるピクセルの色の計算）
- **WebGL2 / WebGPU とも**：不透明な物を、カメラに近い順に描く。深度テストで奥のピクセルが先に落とされ、色の計算（フラグメントシェーダー）を省ける GPU が多い。深度だけを先に描き、2回目で色を塗る「深度の先描き」という手もある
- **大量のモデルデータでの効きどころ**：組立品は中の部品が外装に隠れることが多いので、隠れるピクセルが多い
- **注意**：シェーダーで深度を書き換えたり `discard` を使ったりすると、この省略が効かなくなる GPU がある。また、第2章の「切り替えの順に並べる」とぶつかるので、どちらを優先するかは測って決める。Apple の GPU のように描く順に関係なく隠れた面を省く GPU では、この並べ替えの効果は小さい

### 深度の精度と大きな座標（速さではなく正しさの施策）
- **何を直すか**：遠くの面がちらつく（深度の精度不足）、座標が大きいと形が震える（float32 の精度不足）
- **WebGL2 では**：near を上げる（深度の細かさは主に near で決まる）。大きな座標は、CPU 側（float64）でカメラからの相対座標にしてから GPU に渡す（RTC・原点の移動）。WebGL2 は深度が -1〜1 の決まりなので、reversed-Z（遠くを 0、近くを 1 にする）は効果が出にくい
- **WebGPU では**：深度が 0〜1 の決まりなので、reversed-Z が素直に使える。深度テクスチャを `depth32float` にし、near と far を入れ替えた射影行列を使い、深度の比較を `'greater'`、クリア値を 0 にする。大きな座標の扱いは WebGL2 と同じ
- **大量のモデルデータでの効きどころ**：工場やプラントのように広い範囲と細かい部品が同居するデータでは、どちらも起きやすい
- **注意**：RTC は行列を毎フレーム CPU 側で作り直す必要がある。部品ごとにやると重いので、近い部品をまとめた塊ごとに基準点を持たせる

**この節の出典**
- [MDN GPURenderPassEncoder.beginOcclusionQuery()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/beginOcclusionQuery)
- [MDN WebGL2RenderingContext.beginQuery()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/beginQuery)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Cameras & Perspective（Part 1）](https://www.youtube.com/watch?v=s6xGZy2FIMo)（Andrew Adamson・13分・2022年）：モデル・ビュー・投影の行列、lookAt、透視投影と平行投影、near / far での切り取り。
- [WebGL 2: Cameras & Perspective（Part 2）](https://www.youtube.com/watch?v=cWl4M0vsiSA)（Andrew Adamson・10分・2022年）：クリップ空間を目で見える形にして、面のちらつき（z-fighting）を説明する。深度の精度は far より near で決まる、という話が 10 節と重なる。

### WebGPU
- [WebGPU for Beginners: Depth Testing](https://www.youtube.com/watch?v=LpilBGSVRo0)（GetIntoGameDev・13分・2022年）：深度テクスチャを作り、パイプラインの `depthStencil` とレンダーパスの設定（`depthClearValue` など）を、仕様を読みながら足していく。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
