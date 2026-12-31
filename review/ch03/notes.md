# 第3章 ライト — WebGPU に置き換える

対応するコード：`src/webgl2/ch03/`（01_goraud-lambert 〜 09_showroom-final）と `src/webgpu/ch03/`（`ch03_01` と `3_2`・`3_3`・`3_4`・`3_6`・`3_7` のフォルダ。05_wall、08・09_showroom は無い）

## 1. ひとことで言うと

WebGL2 は「`gl.uniform3fv(場所, 値)` で値を1つずつシェーダーに渡す。渡した値はプログラムが覚えている」。
WebGPU は「値はすべてバッファに詰め、そのバッファを**バインドグループ**という束にしてシェーダーに渡す。1つずつ渡す命令は無い」。
光の計算そのもの（ランバート、フォン）は、GLSL を WGSL に書き直すだけでほぼ同じ。変わるのは、値の渡し方と、その渡し方を速さのためにどう分けるか。

## 2. この章の WebGL2 の流れ

1. 頂点に法線（面の向き）を持たせ、位置と一緒に属性として渡す
2. `gl.getUniformLocation(program, 'uLightDirection')` で値の置き場所を聞いておく
3. `gl.uniform3fv` / `gl.uniformMatrix4fv` で、光の向き・色、マテリアルの色、行列を渡す
4. 法線の変換には、モデルビュー行列の逆行列を転置した「法線行列」を使う（`mat4.invert` → `mat4.transpose`）
5. グーロー：色を頂点シェーダーで計算し、三角形の中は色を補間する
6. フォン：法線や光の向きを補間して渡し、色はフラグメントシェーダーで1画素ずつ計算する
7. 後半は、光の位置を持つ「点光源」と、複数の物を並べた場面

## 3. WebGPU に置き換えると

```wgsl
struct Camera { proj: mat4x4f, view: mat4x4f, lightDir: vec3f, };   // 1フレームに1回変わる
struct Object { model: mat4x4f, normal: mat4x4f, diffuse: vec4f, };  // 物ごとに違う

@group(0) @binding(0) var<uniform> camera: Camera;
@group(2) @binding(0) var<uniform> object: Object;
```

```js
// 作るのは起動時だけ
const camBuf = device.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const camGroup = device.createBindGroup({
  layout: cameraLayout,                           // 自分で作った共有のレイアウト
  entries: [{ binding: 0, resource: { buffer: camBuf } }],
});

// 毎フレーム：中身を書き換えるだけ。バインドグループは作り直さない
device.queue.writeBuffer(camBuf, 0, cameraData);
pass.setBindGroup(0, camGroup);                   // パスの中で1回
for (const obj of objects) {
  pass.setBindGroup(2, obj.group);                // 物ごと
  pass.drawIndexed(obj.count);
}
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `gl.getUniformLocation` | `@group(n) @binding(m)` を WGSL に書く | 場所は聞くのではなく、自分で番号を決める |
| `gl.uniform3fv` / `uniformMatrix4fv` | `queue.writeBuffer` でバッファに書く | 値を1つずつ送る命令は無い |
| プログラムが値を覚えている | バインドグループが「どのバッファか」を覚えている | 中身はバッファ側。書き換えればすぐ反映 |
| `out` / `in` の変数（varying） | 構造体の `@location(n)` | 頂点の出力と色の入力で番号を合わせる |
| `flat` / `smooth` / `centroid` | `@interpolate(flat)` / `perspective` / `linear`、`center` / `centroid` / `sample` | 既定は `perspective, center` |
| GLSL の `inverse()` | WGSL には行列の逆行列が無い | 法線行列は JS 側で計算して渡す |
| ユニフォームブロック（UBO） | uniform バッファ | WebGL2 にもあるが、本では1つずつ渡す書き方 |

## 4. 何が変わったか、なぜか

**(1) 値を1つずつ渡すのをやめた**
WebGL2 の `gl.uniform*` は、呼ぶたびにブラウザが値を確かめて GPU 側へ送る。物が多いと、物ごとに何本も呼ぶことになる。
WebGPU では、値はバッファの中に並べておき、描くときは「このバッファの束を使う」と1回言うだけ。何十個の値でも、渡す命令は `setBindGroup` の1回で済む。

**(2) バインドグループは「束」で、束ごとに差し替えられる**
WGSL では、値を `@group(0)`・`@group(1)`・`@group(2)` と最大4つの束に分けて置ける（既定の上限 `maxBindGroups` は 4）。束ごとに `setBindGroup` で差し替えるので、「変わる頻度」で束を分けると、変わらない束は差し替えずに済む。

| 束 | 中身 | 差し替える頻度 |
|---|---|---|
| group 0 | カメラの行列、光 | 1フレームに1回（パスの最初に1回 `setBindGroup`） |
| group 1 | マテリアル（色、テクスチャ） | マテリアルが変わったとき |
| group 2 | 物ごとの行列、法線行列 | 物ごと |

第2章の「パイプライン → バインドグループ → バッファ」の並べ替えと組み合わせると、同じマテリアルの物を続けて描くことで group 1 の差し替えも減る。

**(3) レイアウトを「共有」すると、束をパイプラインどうしで使い回せる**
バインドグループには、形を表す「バインドグループレイアウト」がある。`device.createBindGroupLayout` で自分で作り、`device.createPipelineLayout` で全部のパイプラインに同じものを渡すと、group 0 のカメラの束は、面用のパイプラインでも線用のパイプラインでもそのまま使える。パイプラインを切り替えても、合う束は差し直す必要がない。

## 5. 速さの観点

- **バインドグループは起動時に作る**：中身を変えたいときは `writeBuffer` でバッファを書き換える。毎フレーム `createBindGroup` を呼ぶと、そのたびに確かめる作業が走り、捨てた束のごみも増える。
- **書き込みはまとめる**：物ごとに `writeBuffer` を呼ぶより、全部の物の値を1つの大きな `Float32Array` に並べて、1回の `writeBuffer` で送るほうが軽い。
- **物が10万個あったら**：物ごとにバッファと束を10万組作るのは重い。手は2つある。
  - **動的オフセット**：1本の大きな uniform バッファに物ごとの値を 256 バイトおきに並べ、束は1つだけ作る。描くときに `setBindGroup(2, group, [i * 256])` と、ずらす量だけ変える。レイアウトに `hasDynamicOffset: true` が要る。256 は既定の `minUniformBufferOffsetAlignment`。
  - **ストレージバッファ ＋ インスタンス番号**：物ごとの値を配列にして1本のストレージバッファに入れ、シェーダーが `instance_index` で自分の分を読む。束の差し替えそのものが無くなる（第5章）。
  - uniform バッファ1つで見える大きさには上限がある（既定の `maxUniformBufferBindingSize` は 64KiB）。大量のデータはストレージバッファに置く。
- **グーローとフォンの重さ**：グーローは頂点の数だけ、フォンは画素の数だけ光を計算する。画面いっぱいの物ならフォンが重い。逆に、細かい三角形が大量にある CAD データでは、頂点の数が画素の数を上回ることもあり、どちらが重いかは場面で変わる。

## 6. この章で扱う WebGPU 独自の機能

- **uniform バッファ**：`usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST`。WGSL では `var<uniform>`。
- **バインドグループとレイアウト**：レイアウト＝「何番に何の種類の資源が来るか、どのシェーダーから見えるか（`visibility`）」。バインドグループ＝そのレイアウトに実物のバッファやテクスチャを当てはめたもの。
- **`layout: 'auto'` の落とし穴**：
  - 自動で作られたレイアウトは、そのパイプライン専用になる。中身が同じでも、別のパイプラインの `getBindGroupLayout(0)` で作った束は使えない。
  - シェーダーが実際に使っていない binding は、レイアウトから外される。その binding を束に入れるとエラーになる。
  - 練習では便利だが、パイプラインを複数持つなら、レイアウトは自分で作って共有する。
- **uniform の並び方（16バイト境界）**：WGSL の型には「置ける位置」の決まりがある。
  - `vec3f` は 16 バイトの位置から始まり、大きさは 12 バイト。次に `vec3f` が来ると 4 バイトの隙間ができる
  - `vec3f` の直後の `f32` は、その隙間（13〜16 バイト目）に入る
  - `mat4x4f` は 64 バイト。`mat3x3f` は列ごとに 16 バイトで計 48 バイト（36 ではない）
  - uniform の配列は、要素が 16 バイトおきでないといけない。`array<f32, N>` は uniform では使えないので `array<vec4f, N>` にする（WGSL の言語機能 `uniform_buffer_standard_layout` が使える環境では、この制限は外れる）
- **`@interpolate`**：頂点シェーダーの出力を三角形の中でどう補間するか。整数の出力は `@interpolate(flat)` が必須（補間できないため）。物の番号を色シェーダーに渡すときに使う（第8章のピッキング）。

## 7. つまずきやすい所

- **JS 側の詰め方と WGSL の並びがずれる**：エラーは出ず、光の色や向きがおかしくなるだけなので気づきにくい。WGSL の構造体ごとに「何バイト目に何があるか」の表を書いてから詰める。全部 `vec4f` にそろえるのも手。
- **`visibility` の付け忘れ**：レイアウトの `visibility` が `VERTEX` だけなのに色シェーダーで uniform を読むと、パイプラインを作るときにエラーになる。フォンでは `VERTEX | FRAGMENT` が要る。
- **束の大きさ**：束に当てるバッファの範囲（`size`）は、WGSL の構造体の大きさ以上でなければならない。
- **補間された法線は長さが1ではない**：フォンでは、色シェーダーで `normalize` し直す。
- **方向は w = 0**：法線や光の向きを行列で変換するときは `vec4f(n, 0.0)`。位置は `1.0`。

## 8. 2024年のコードの見直し

- `src/webgpu/ch03/3_3/ch03_03_goraud-phong.html`：
  - GUI の値を変えるたびに `setupUniforms(); render();` を呼んでいる。`render()` は中で `requestAnimationFrame(render)` を呼ぶので、変えるたびに描画ループが1本ずつ増える。回転が速くなり、1フレームに何度も描くことになる。値を変えたときは `writeBuffer` だけ呼び、ループは増やさない。
  - 同じく `setupUniforms()` は呼ぶたびに `createBuffer` で新しいバッファと束を作り、古いものを捨てていない。
  - カメラ・光・マテリアルをすべて1つの構造体に入れ、毎フレーム光とマテリアルまで書き直している。変わるのはモデルビュー行列だけなので、束を分けると書く量が減る。
  - 毎フレーム、確認用の `debugBuffer` にも同じ値をコピーしている。確認が済んだら外す。
- `src/webgpu/ch03/3_7/ch03_07_positional-lighting.html`：
  - 毎フレーム `updateUniforms` の中で、物ごとに `createBindGroup` を呼んでいる。束は起動時に1回作れば、中身を書き換えるだけで反映される。
  - 光の値を物ごとのバッファに1つずつ複製している。光は group 0 に1つ置けばよい。
  - `pass.drawIndexed(indexLength, objects.length)` と、2番目の引数（インスタンスの数）に物の数を渡している。シェーダーはインスタンス番号を使っていないので、すべての物が同じ場所に物の数だけ重ねて描かれる。絵は変わらないが、描く量が物の数倍になっている。1 にする。
- `ch03_01`・`3_2`・`3_3` は gl-matrix、`3_4` 以降は wgpu-matrix を使っていて、奥行きの扱いが混ざっている（第4章）。
- 法線を `vec4f(normal, 1.0)` で変換している（`3_3`・`3_7`）。法線行列の作り方上、結果の xyz は変わらないが、方向なので `0.0` のほうが意図がはっきりする。
- `src/webgpu/ch03/` に `ch03_05_wall`・`ch03_08_showroom`・`ch03_09_showroom-final` が無い。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu uniform のバッファ](https://wno.jp/webgpu/uniform-buffer)
- [wno.jp/webgpu bind group](https://wno.jp/webgpu/bind-group)
- [wno.jp/webgpu @interpolate](https://wno.jp/webgpu/interstage-interpolate)
- [wno.jp/webgpu 光の計算](https://wno.jp/webgpu/lighting)
- wno.jp/webgpu uniform の並び方（16バイト境界）（記事予定）
- wno.jp/webgpu 動的オフセット（記事予定）
- wno.jp/webgl uniform と getUniformLocation（記事予定）

**仕様・MDN**
- [WGSL 仕様 メモリの並び（Memory Layout）](https://www.w3.org/TR/WGSL/#memory-layouts)
- [WebGPU 仕様 バインドグループ](https://www.w3.org/TR/webgpu/#bind-groups)
- [MDN GPUDevice.createBindGroupLayout()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createBindGroupLayout)
- [MDN GPUDevice.createPipelineLayout()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createPipelineLayout)
- [MDN GPURenderPassEncoder.setBindGroup()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/setBindGroup)
- [MDN GPUSupportedLimits](https://developer.mozilla.org/en-US/docs/Web/API/GPUSupportedLimits)
- [MDN WebGLRenderingContext.uniform\[1234\]\[fi\]\[v\]()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/uniform)

## 10. 描画を速くする施策

第3章は「シェーダーに値（行列・光・色）を渡す」章。値の渡し方を工夫すると、渡す回数が減るうえ、第2章の「結合」もしやすくなる。

### 値を更新の頻度で分ける
- **何が速くなるか**：CPU 側（値を書き込む回数と、束を付け替える回数）
- **WebGPU では**：毎フレーム変わるもの（カメラ・光）を group 0、マテリアルごとのものを group 1、物ごとのものを group 2 に分ける。group 0 はフレームの最初に1回付ければ、パイプラインを切り替えても（レイアウトが合っていれば）付け直さなくてよい。全パイプラインで group 0 のレイアウトを共通にしておく
- **WebGL2 では**：カメラと光を uniform ブロックにまとめ、`uniformBlockBinding` で全シェーダーの同じ結び付け番号につなぐ。1本の uniform バッファを毎フレーム1回書けば、全シェーダーから読める
- **大量のモデルデータでの効きどころ**：カメラの行列を部品の数だけ書く、という無駄が消える。部品が数万あると、この差は大きい
- **注意**：WebGPU の `layout: 'auto'` はパイプラインごとに別のレイアウトになり、束を使い回せない。共有したいなら、レイアウトを自分で作って渡す

### 物ごとの行列を1本の大きなバッファに入れる
- **何が速くなるか**：CPU 側（バッファや束を作る回数、書き込みの回数）
- **WebGPU では**：2つのやり方がある。(1) 動的オフセット：1本の uniform バッファに物ごとの値を 256 バイトおきに並べ、`setBindGroup(2, group, [offset])` で位置だけずらす（束は1つで済む）。(2) storage バッファ＋番号：全部の行列を storage バッファに並べ、シェーダーで番号（`instance_index` など）を使って引く
- **WebGL2 では**：1本の uniform バッファに並べ、`bindBufferRange(gl.UNIFORM_BUFFER, 番号, buffer, offset, size)` で範囲を切り替える。オフセットは `UNIFORM_BUFFER_OFFSET_ALIGNMENT` の倍数にする
- **大量のモデルデータでの効きどころ**：物ごとに束やバッファを作らずに済む。書き込みも、全部の行列を1回の `writeBuffer` / `bufferSubData` でまとめて送れる
- **注意**：(1) の動的オフセットは、1つの値が小さくても 256 バイトおきになるので、メモリの無駄が出る。数が多いなら (2) の storage が向く

### 色（マテリアル）を表にして、番号で引く
- **何が速くなるか**：CPU 側（色の違いで描画を分けなくてよくなる）
- **WebGPU では**：全部の色を storage バッファに表として並べ、頂点やインスタンスに持たせた番号で引く
- **WebGL2 では**：storage バッファが無いので、色の表をテクスチャに入れて `texelFetch` で引くか、uniform ブロックの配列に入れる（uniform ブロックの大きさは、保証されている最小が 16KB なので、数が多いならテクスチャ）
- **大量のモデルデータでの効きどころ**：CAD はテクスチャより色の違いが主なので、色さえ表にすれば、色違いの部品も第2章の「結合」で1つにできる。選択ハイライトも、表の色を書き換えるだけで済む
- **注意**：半透明の色は、不透明と同じ描画にまとめられない（第6章）。表に「半透明か」の印も持たせ、描画を分ける

### 光の計算を絞る
- **何が速くなるか**：GPU 側（ピクセルごとの計算）
- **WebGL2 / WebGPU とも**：光の数をシェーダーの中で固定し、ループや分岐を減らす。CAD の表示は、視点に付いた光（カメラと一緒に動く光）1つと環境光で足りることが多い
- **大量のモデルデータでの効きどころ**：画面いっぱいに部品が並ぶので、ピクセルごとの計算の軽さがそのまま効く
- **注意**：見た目の要望（金属の質感など）とのかね合いで決める

### シェーダーの種類を管理する
- **何が速くなるか**：GPU 側（使わない処理を含まない、短いシェーダーになる）
- **WebGPU では**：WGSL の `override` 定数を使い、パイプラインを作るときに `constants: { ... }` で値を決める。同じシェーダーの文字列から、「断面あり」「断面なし」などの違うパイプラインを作れる
- **WebGL2 では**：シェーダーの文字列の `#version 300 es` の次の行に `#define` を足して（`#version` は必ず1行目に置く決まりなので、その前には足せない）、種類ごとに別のシェーダーとしてコンパイルする
- **大量のモデルデータでの効きどころ**：何でも入りのシェーダーに条件分岐を詰めるより、必要な種類だけの短いシェーダーのほうが速い
- **注意**：種類を増やすほどパイプラインも増え、切り替えも増える。第2章の「並べて描く」と合わせて、種類の数を抑える

**この節の出典**
- [MDN WebGL2RenderingContext.uniformBlockBinding()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/uniformBlockBinding)
- [MDN WebGL2RenderingContext.bindBufferRange()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/bindBufferRange)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Directional diffuse lighting](https://www.youtube.com/watch?v=EcLagI5JWHs)（Andrew Adamson・33分・2022年）：法線、内積、法線用の行列（逆行列の転置）、なめらかな陰影まで。

### WebGPU
- [WebGPU for Beginners: Bind Groups and Bindings](https://www.youtube.com/watch?v=mk8ZeEXsRvc)（GetIntoGameDev・14分）：1つにまとめていたバインドグループを「フレームごと」と「マテリアルごと」に分け直す。10 節の「更新頻度で分ける」の実演になっている。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
