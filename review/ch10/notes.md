# 第10章 応用 — WebGPU に置き換える

対応するコード：`src/webgl2/ch10/`（01_post-process・02_point-sprites・03_normal-map・04_ray-tracing、`common/js/PostProcess.js`）と `src/webgpu/ch10/`（10_1〜10_4。粒子は 10_2_1 点・10_2_2 テクスチャの2つ）

## 1. ひとことで言うと

この章は、これまでの道具を組み合わせた応用の見本を4つ並べる。後処理（ポストプロセス）、粒子、法線の絵（ノーマルマップ）、フラグメントシェーダーだけで描くレイトレーシング。
WebGPU では、ここに計算シェーダー（コンピュートシェーダー）が加わる。「描く」だけでなく「GPU で計算して、その結果で描く」ことができる。描画の速さで効いてくるのは、「どれを描くかを GPU に選ばせる」間接描画。

## 2. この章の WebGL2 の流れ

**後処理（`ch10_01`）**
1. 画面と同じ大きさのテクスチャを持つフレームバッファに、場面を普通に描く（`PostProcess.js`）
2. 画面に戻し、画面いっぱいの四角形（三角形2枚）に、そのテクスチャを貼って描く
3. 貼るときのフラグメントシェーダーを替えると、効果が変わる（白黒・反転・ぼかし・揺れ・粒状ノイズ）。替えるのは、パネルで効果を選んだときだけ（`configureShader`）

**粒子（`ch10_02`）**
- 粒子の位置と残り寿命を CPU で毎フレーム計算し、`bufferData` で送り直す
- `gl.POINTS` で描き、頂点シェーダーの `gl_PointSize` で点の大きさを決める。重なりは加算のブレンド（`blendFunc(SRC_ALPHA, ONE)`）

**法線の絵（`ch10_03`）**
- 頂点に接線（tangent）を足し、法線・接線・従法線で行列（TBN）を作る。光と視線の向きを「面の上の向き」に直して、絵から読んだ法線で光を計算する

**レイトレーシング（`ch10_04`）**
- 画面いっぱいの四角形を描き、フラグメントシェーダーの中で、ピクセルごとに球との交わりを計算する

## 3. WebGPU に置き換えると

```js
// 後処理：パス1で場面をテクスチャへ、パス2でそれを読んで画面へ
const sceneTex = device.createTexture({          // 最初に1回（リサイズ時だけ作り直す）
  size: [w, h], format,
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
});
// 毎フレーム
const enc = device.createCommandEncoder();
const p1 = enc.beginRenderPass({ colorAttachments: [{ view: sceneTex.createView(), loadOp: 'clear', storeOp: 'store' }], /* 深度 */ });
drawScene(p1); p1.end();
const p2 = enc.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
p2.setPipeline(effectPipelines.get(currentEffect));  // 効果ごとのパイプラインは作り置き
p2.setBindGroup(0, postGroup);
p2.draw(3);                                       // 画面を覆う三角形1枚。頂点バッファ無し
p2.end();
device.queue.submit([enc.finish()]);
```

```wgsl
// 見えている物だけを数え、間接描画の引数を GPU が書く
struct DrawArgs { indexCount: u32, instanceCount: atomic<u32>, firstIndex: u32, baseVertex: i32, firstInstance: u32 };
@group(0) @binding(0) var<storage, read>       bounds  : array<vec4f>;   // 物ごとの包む球（中心と半径）
@group(0) @binding(1) var<storage, read_write> visible : array<u32>;     // 見えている物の番号
@group(0) @binding(2) var<storage, read_write> args    : DrawArgs;
@group(0) @binding(3) var<uniform>             frustum : array<vec4f, 6>;

@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&bounds)) { return; }
  let s = bounds[i];
  for (var p = 0u; p < 6u; p++) {
    if (dot(frustum[p].xyz, s.xyz) + frustum[p].w < -s.w) { return; }  // 面の外なら描かない
  }
  let slot = atomicAdd(&args.instanceCount, 1u);
  visible[slot] = i;
}
```

```js
// 描く側：CPU は数を知らないまま、1回呼ぶだけ
pass.drawIndexedIndirect(argsBuffer, 0);   // 頂点シェーダーは visible[instance_index] で物の番号を引く
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| フレームバッファを切り替えて2回描く | 1つのエンコーダーにパスを2つ並べる | |
| 効果を替えたら `useProgram` を替える | 効果ごとのパイプラインを作り置きして切り替える | |
| `gl.POINTS` ＋ `gl_PointSize` | 点は常に1ピクセル。四角形をインスタンスで描く | 大きさの指定が無い |
| CPU で粒子を動かし `bufferData` | 計算シェーダーでストレージバッファの中を直接動かす | CPU から送り直さない |
| TBN 行列（同じ考え方） | 同じ。テクスチャとサンプラーをバインドグループで渡す | |
| `sampler2DShadow` で影 | `texture_depth_2d` ＋ `sampler_comparison` ＋ `textureSampleCompare` | |
| なし | 計算シェーダー、`atomic`、`var<workgroup>`、storage texture、`drawIndirect` / `drawIndexedIndirect` | WebGL2 には計算シェーダーが無い |

## 4. 何が変わったか、なぜか

**(1) GPU で「計算だけ」ができる**
WebGL2 で GPU に計算させるには、「計算結果を色としてテクスチャに描く」という回り道が要った。WebGPU には計算シェーダーがあり、ストレージバッファを直接読み書きできる。粒子の移動、見えている物の選別、画像の加工を、描画と同じ装置の上で、CPU に戻さずに続けられる。

**(2) 描く数を GPU が決められる**
`drawIndexed(count, instances)` は、数を CPU が知っている必要がある。`drawIndexedIndirect` は、数をバッファから読む。計算シェーダーがそのバッファに「見えている物の数」を書けば、CPU は読み戻さずに描画を命令できる。読み戻しの待ち（第8章の `mapAsync`）が要らない。

**(3) 点の大きさが無い**
WebGPU の `point-list` は、常に1ピクセルの点になる（`gl_PointSize` に当たるものが無い）。下で使う API の1つ Direct3D 12 に点の大きさの指定が無く、すべての環境で同じに動かせないため、と説明されることが多い。大きな粒子は、四角形（三角形2枚）をインスタンスで描き、頂点シェーダーでカメラの方へ向けて広げる。

## 5. 速さの観点

- **後処理のパイプラインは効果の数だけ作り置き**：効果を切り替えるのは `setPipeline` 1回で済む。毎フレーム作り直すと、そのたびにシェーダーの変換が走る。
- **後処理は「描くピクセル数」で効く**：後処理はピクセルごとに1回走る。ぼかしのように1ピクセルで何回も読むものは、横と縦の2回に分ける。小さいテクスチャで描いてから広げる、という手もある。
- **粒子は CPU に戻さない**：CPU で動かすと、毎フレーム粒子の数だけ JS で計算し、全部を送り直す。計算シェーダーなら、データは GPU に置いたまま。描画は `draw(6, 粒子の数)` の1回。
- **物が10万個なら、見えない物を描かない**：視錐台（カメラに写る範囲）の外の物を描かないのが一番効く。CPU で10万個を判定すると JS が重い。計算シェーダーで判定し、`drawIndexedIndirect` で描けば、CPU の仕事は「判定を1回頼む」「描画を1回頼む」だけになる。形が何種類もあるなら、ジオメトリーごとに引数を用意し、その数だけ間接描画を呼ぶ。
- **間接描画をまとめて1回にする機能**：いくつもの間接描画を1回の呼び出しにまとめる「multi-draw-indirect」は、標準の仕様にはまだ入っていない。Chrome で実験的な機能として試されている段階。今使えるのは、間接描画を形の数だけ呼ぶ形。
- **影は「光から見た深度」をもう1回描く**：シャドウマップは場面をもう1回描くので、描画の数が倍になる。影を落とす物だけを描く、影の描き先の解像度を必要なだけにする、で抑える。

## 6. この章で扱う WebGPU 独自の機能

- **複数のパス**：1つのコマンドエンコーダーに描画パスを並べると、前のパスの描き先を、次のパスでテクスチャとして読める。テクスチャの `usage` に `RENDER_ATTACHMENT` と `TEXTURE_BINDING` を両方付ける。同じパスの中で、同じテクスチャの同じ部分（同じ mip・同じ層）を描き先と読み先の両方にはできない。
- **画面を覆う三角形**：`@builtin(vertex_index)` から3頂点の位置を計算すれば、頂点バッファ無しで `draw(3)` で画面を覆える。四角形2枚より頂点が少なく、継ぎ目も無い。
- **粒子（インスタンスの四角形）**：頂点バッファの `stepMode: 'instance'` で、粒子ごとの位置を1つずつ進める。四角形の角は `vertex_index` で決める。
- **法線の絵**：考え方は WebGL2 と同じ。法線の絵は色ではなくデータなので、`format` に `-srgb` の付かない形式（`rgba8unorm`）で読み込む。
- **シャドウマップ**：光から見た深度を `depth32float` などに描く。本番のパスで `texture_depth_2d` と `sampler_comparison` を使い、`textureSampleCompare` で「影の中か」を比べる。WebGPU の深度は 0〜1 なので、WebGL2 の「-1〜1 を 0〜1 に直す」変換のうち、深度の部分は要らない。
- **計算シェーダー**：`device.createComputePipeline` で作る。`pass = encoder.beginComputePass()` → `setPipeline` → `setBindGroup` → `dispatchWorkgroups(n)`。1グループの人数は `@workgroup_size` で決める。人数の上限は既定で 256（`maxComputeInvocationsPerWorkgroup`）。
- **間接描画**：引数のバッファは `GPUBufferUsage.INDIRECT` を付けて作る。計算シェーダーから書くなら `STORAGE` も付ける。`drawIndexedIndirect` の引数は5つの数（`indexCount`・`instanceCount`・`firstIndex`・`baseVertex`・`firstInstance`）。`firstInstance` を 0 以外にするには `indirect-first-instance` の機能を宣言する。
- **atomic**：たくさんのスレッドが同じ数を同時に足すときに使う（`atomicAdd`）。`atomic<u32>` か `atomic<i32>` だけで、ストレージか workgroup の変数にしか置けない。
- **`var<workgroup>`**：同じグループのスレッドだけで共有する速いメモリ。書いた後に `workgroupBarrier()` でそろえてから読む。大きさの上限は既定で 16KB（`maxComputeWorkgroupStorageSize`）。ぼかしのように近所のピクセルを何度も読む処理で、読み込みを減らすのに使う。
- **storage texture**：計算シェーダーからテクスチャに直接書く（`texture_storage_2d<rgba8unorm, write>`）。後処理を計算シェーダーでやるときに使う。

## 7. つまずきやすい所

- **画面の形式は storage texture にできないことがある**：`getPreferredCanvasFormat()` が `bgra8unorm` を返す端末では、そのままでは storage texture に使えない（`bgra8unorm-storage` の機能が要る）。計算シェーダーで書くのは `rgba8unorm` などの別のテクスチャにして、最後に描画パスで画面に写す。
- **テクスチャの上下**：WebGPU のテクスチャ座標は左上が原点。WebGL 向けに作った四角形の UV をそのまま使うと、上下が逆になる。
- **atomic の型は構造体ごと決まる**：`atomic<u32>` を含むバッファは `read_write` で宣言する。CPU から 0 に戻すのは `writeBuffer` か `clearBuffer` で、毎フレーム判定の前に行う。
- **dispatch の数は切り上げ**：物の数を `@workgroup_size` で割り、切り上げる。余ったスレッドは、シェーダーの先頭で `if (i >= 数) { return; }` で抜けさせる。
- **加算の粒子は深度を書かない**：深度を書くと、後ろの粒子が前の粒子の四角形に隠れる。`depthWriteEnabled: false` にする（2024年の `10_2_2` はこうしている）。
- **シャドウマップの UV**：光の空間の xy（-1〜1）を UV（0〜1）に直すとき、y は反転する（`uv = vec2(x * 0.5 + 0.5, -y * 0.5 + 0.5)`）。

## 8. 2024年のコードの見直し

- **`10_1/ch10_01_post-process.html` が毎フレーム全部作り直している**：`draw()` が毎フレーム次をしている。
  - 後処理用のテクスチャを `createTexture` する
  - `setupPostProcess` を呼ぶ。この中では毎回、シェーダーのファイルを `fetch` して `createShaderModule` し、バインドグループのレイアウト・uniform バッファ・バインドグループ・パイプライン・四角形の頂点バッファを全部作っている

  ネットワークの読み込みとシェーダーの変換が、毎フレーム走っている形。しかも `draw` が `async` で中に `await` があるので、前のフレームが終わる前に次のフレームが始まりうる。
  WebGL2 版は、効果を選んだときだけ `configureShader` でシェーダーを替えている。WebGPU 版は次のように直したい。
  - 効果ごとのパイプラインを最初に作り置きする
  - テクスチャはリサイズのときだけ作り直す
  - 毎フレームは `time` の uniform を `writeBuffer` するだけにする

  第9章の「パイプラインのキャッシュ」の一番分かりやすい悪い例。
- **`10_4/ch10_04_ray-tracing.html` も毎フレーム作っている**：uniform バッファ・バインドグループ・四角形の頂点バッファを毎フレーム作り、`destroy()` していない。GC 任せになり、GPU のメモリが解放されるのが遅れる。作るのは1回にして、毎フレームは時刻を `writeBuffer` するだけにする。
- **`10_2/10_2_1`（点の粒子）**：`topology: 'point-list'` なので、粒子は1ピクセルの点にしかならない。WebGL2 版の `gl_PointSize` の大きさは再現できていない。`10_2_2` で四角形をインスタンスで描く形に直していて、こちらが正しい置き換え。
- **`10_2/10_2_2`（テクスチャの粒子）**：粒子の移動は CPU で計算し、毎フレーム `writeBuffer` で全部送っている。計算シェーダーに移せば、送り直しが無くなる。
- **WebGL2 版の粒子（`ch10_02`）**：毎フレーム更新するのに `gl.bufferData(..., gl.STATIC_DRAW)` を呼んでいる。毎回バッファを作り直すことになる。`DYNAMIC_DRAW` で作って `bufferSubData` で中身だけ替えるのが本来の形。
- **`10_1` のぼかし（`blurFragmentShader.wgsl`）**：`1.0 - texcoord.y` で上下を反転している。四角形の UV が WebGL の向きのままだから。画面を覆う三角形に変え、UV を WebGPU の向きで作れば反転は要らない。
- **書いていないもの**：シャドウマップ、計算シェーダー、間接描画は、2024年のコードには無い（本の範囲外）。wno.jp/webgpu の見本で補う。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu 複数のパス](https://wno.jp/webgpu/multiple-passes)
- [wno.jp/webgpu 粒子](https://wno.jp/webgpu/particles)
- [wno.jp/webgpu 法線の絵](https://wno.jp/webgpu/normal-map)
- [wno.jp/webgpu シャドウマップ](https://wno.jp/webgpu/shadow-map)
- [wno.jp/webgpu 計算シェーダー](https://wno.jp/webgpu/compute-basics)
- [wno.jp/webgpu drawIndirect](https://wno.jp/webgpu/indirect-draw)
- [wno.jp/webgpu ライフゲーム](https://wno.jp/webgpu/game-of-life)
- [wno.jp/webgpu atomicAdd](https://wno.jp/webgpu/atomics)
- [wno.jp/webgpu var&lt;workgroup&gt;](https://wno.jp/webgpu/workgroup-memory)
- [wno.jp/webgpu storage texture](https://wno.jp/webgpu/storage-texture)
- wno.jp/webgpu 計算シェーダーで見えない物を省く（記事予定）
- wno.jp/webgl gl_PointSize と点の粒子（記事予定）

**仕様・MDN**
- [WebGPU 仕様 drawIndexedIndirect](https://www.w3.org/TR/webgpu/#dom-gpurendercommandsmixin-drawindexedindirect)
- [WGSL 仕様 アトミック](https://www.w3.org/TR/WGSL/#atomic-builtin-functions)
- [MDN GPUDevice.createComputePipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createComputePipeline)
- [MDN GPUComputePassEncoder.dispatchWorkgroups()](https://developer.mozilla.org/en-US/docs/Web/API/GPUComputePassEncoder/dispatchWorkgroups)
- [MDN GPURenderPassEncoder.drawIndexedIndirect()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexedIndirect)
- [MDN GPUDevice.createSampler()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createSampler)（比較サンプラー `compare`）
- [MDN WebGL2RenderingContext.bufferSubData()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/bufferSubData)

## 10. 描画を速くする施策

応用の章で扱った計算シェーダー・複数のパス・影は、大量のモデルデータを速く描く仕組みの中心にもなる。ここでは「描かない物を GPU に選ばせる」「重い効果は止まったときだけ」「読み込みで画面を止めない」の3つの向きでまとめる。

### GPU 駆動の描画（計算シェーダーでカリング → 間接描画）
- **何が速くなるか**：CPU 側。部品ごとの見える／見えないの判定と、描画の命令を出す仕事を GPU に移す
- **WebGL2 では**：計算シェーダーも間接描画も無い。見える部品の判定は CPU で行い、拡張 `WEBGL_multi_draw` があれば、複数の描画を1回の呼び出しにまとめられる（中身の数は CPU が渡す）
- **WebGPU では**：部品の箱（バウンディングボックス）を storage バッファに入れ、計算シェーダーで視錐台と比べ、見える物だけを並べ直して、描画の引数（`indexCount`・`instanceCount` など5つの32ビット整数。`baseVertex` だけ符号付き）を書く。それを `drawIndexedIndirect` で描く。引数の `firstInstance` に 0 以外を使うなら機能 `'indirect-first-instance'` が要る。1回の呼び出しで多数の間接描画を出す multi-draw-indirect は標準の仕様に無く、Chrome では実験中の機能（フラグの裏）
- **大量のモデルデータでの効きどころ**：同じ部品（ボルトなど）を種類ごとにインスタンスで描く形と組み合わせると、部品が数十万でも、CPU が出す命令は部品の種類の数程度に収まる
- **注意**：multi-draw-indirect が使えない今は、間接描画1回につき命令1回。種類が多いと、その数だけ `drawIndexedIndirect` を呼ぶことになる

### 遮蔽カリング（隠れている部品を描かない）
- **何が速くなるか**：GPU 側（頂点とピクセル）。CAD の組立品は内部の部品が外装に隠れていることが多く、描く量が大きく減る
- **WebGL2 では**：クエリ `gl.ANY_SAMPLES_PASSED`（または `ANY_SAMPLES_PASSED_CONSERVATIVE`）で、部品の箱を描いて1ピクセルでも見えたかを調べる。結果は、ブラウザに制御を返した後でないと届かない（同じフレームの中では読めない）
- **WebGPU では**：描画パスの `occlusionQuerySet` に `type: 'occlusion'` のクエリの集まりを渡し、`beginOcclusionQuery(i)` 〜 `endOcclusionQuery()` で囲んで描く。`resolveQuerySet` → `copyBufferToBuffer`（読み出し用のバッファへ）→ `mapAsync` で読み、0 なら隠れている。計算シェーダーで、前のフレームの深度を縮小した段々の絵（Hi-Z）と箱を比べて判定する方法もある
- **大量のモデルデータでの効きどころ**：外装に囲まれた機械や建物の設備など、隠れた部品が多いデータで効く
- **注意**：結果は1フレーム以上遅れて使うので、急に回したときに、さっきまで隠れていた部品が一瞬欠けることがある。見え始めた物は、判定を待たずに描くなどの工夫が要る

### 後処理は軽く、重い効果は止まったときだけ
- **何が速くなるか**：GPU 側のピクセルの計算
- **WebGL2 では**：後処理用のフレームバッファを画面より小さく作り、その大きさで計算してから引き伸ばす
- **WebGPU では**：後処理用のテクスチャを小さく作る。カメラが止まったら、SSAO（隙間を暗くする効果）などの重い効果を足して描き直す
- **大量のモデルデータでの効きどころ**：回転中はとにかく滑らかさを優先し、止まったら質を上げる、という切り替えが自然に受け入れられる
- **注意**：止まった直後に重い1フレームが入るので、その間に操作されても引っかからないよう、描き直しを途中で打ち切れる作りにしておく

### 影は動かないなら一度だけ作る
- **何が速くなるか**：GPU 側。影を作るパス（光から全部品を描くパス）を毎フレーム描かずに済む
- **WebGL2 では**：影の深度テクスチャを、光か部品が動いたときだけ描き直す
- **WebGPU では**：同じ。影のパスを毎フレームのエンコーダーに入れるかどうかを、変更の有無で決める
- **大量のモデルデータでの効きどころ**：組立データは光も部品もほぼ止まっているので、全部品を2回描く費用がほぼ無くなる
- **注意**：部品を動かす操作（分解表示など）の間は、描き直しが要る

### 読み込みで画面を止めない
- **何が速くなるか**：読み込み。最初の表示までの時間と、読み込み中のカクつき
- **WebGL2 では**：ファイルの解析を Web Worker で行い、できた頂点の `ArrayBuffer` を Transferable として渡す（コピーせずに持ち主を移す）。メインスレッドは `gl.bufferData` で GPU に送るだけにする
- **WebGPU では**：同じく Worker で解析し、`device.queue.writeBuffer`、または `mappedAtCreation: true` で作ったバッファに書き込んで送る
- **大量のモデルデータでの効きどころ**：大きい部品・近い部品から順に読んで先に表示し、細かい部品は後から足す。データを範囲で区切って（タイル）、見えている範囲から読む
- **注意**：部品を1つずつ GPU に送ると、送る回数そのものが重くなる。ある程度まとめて送る

**この節の出典**
- [MDN GPURenderPassEncoder.drawIndexedIndirect()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexedIndirect)
- [MDN GPURenderPassEncoder.beginOcclusionQuery()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/beginOcclusionQuery)
- [MDN WebGL2RenderingContext.beginQuery()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/beginQuery)
- [MDN WEBGL_multi_draw](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_multi_draw)
- [MDN Transferable objects](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects)
- [WebGL 2.0 仕様（クエリの結果が届く時期）](https://registry.khronos.org/webgl/specs/latest/2.0/)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Transform Feedback](https://www.youtube.com/watch?v=ro4bDXcISms)（Andrew Adamson・28分・2022年）：頂点シェーダーの計算結果をバッファへ書き戻す。書き方、バッファの扱い、`fenceSync`。

### WebGPU
- [WebGPU Compute Shaders Crash Course](https://www.youtube.com/watch?v=47bgA5TQwmc)（arya 3d・20分・2024年）：ストレージバッファ、作業グループの大きさ、`dispatchWorkgroups`。題材は行列計算で、描画の話ではない。
- [Speaking your GPU's Language! | Indirect Rendering](https://www.youtube.com/watch?v=YS_t3FtnQXw)（Aurailus・16分）：Vulkan と C++ の動画。描画命令の手間、インスタンス描画、間接描画の順に説明していて、考え方は WebGPU でも同じ。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
