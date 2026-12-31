# 第6章 色・深度テスト・アルファブレンド — WebGPU に置き換える

対応するコード：`src/webgl2/ch06/`（01_cube 〜 12_transparency-final）と `src/webgpu/ch06/6_1` 〜 `6_11`

## 1. ひとことで言うと

WebGL2 では、ブレンド・深度テスト・面の裏表の捨て方（カリング）を `gl.enable` や `gl.blendFunc` でその場で切り替える。
WebGPU では、これらはパイプラインを作るときに決めて、あとから変えられない。だから「不透明な物用」「半透明な物用」「両面を描く物用」と、描き方の種類ごとにパイプラインを作っておき、描くときに選ぶ。
この章が、パイプラインを複数持つ設計を学ぶ中心になる。

## 2. この章の WebGL2 の流れ

1. 色を頂点ごと・物ごと（uniform）に持つ。アルファ（不透明度）も色の4つ目として扱う
2. 光を配列で持つ：`uniform vec3 uLightPosition[numLights]` を `gl.uniform3fv` に数値を並べて渡す。スポットライトは向きと「どこまで照らすか（cutoff）」で作る
3. 深度テスト：`gl.enable(gl.DEPTH_TEST)`、`gl.depthFunc(gl.LESS)` または `LEQUAL`
4. ブレンド：`gl.enable(gl.BLEND)`、`gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)`、`gl.blendEquation`、定数色は `gl.blendColor`
5. カリング：`gl.enable(gl.CULL_FACE)`、`gl.cullFace(gl.BACK / gl.FRONT)`。`ch06_10` は、半透明の立方体を「裏面だけ描く → 表面だけ描く」の2回に分けて、正しく透けて見せている
6. 半透明の物は、不透明な物を描いたあとに、奥から手前の順で描く（`ch06_12` は描く順番を入れ替える操作がある）

## 3. WebGPU に置き換えると

```js
// 描き方の種類ごとにパイプラインを作っておく（共通部分は使い回す）
const base = { layout: pipelineLayout, vertex: { module, entryPoint: 'vertexMain', buffers: [vertexLayout] } };

const opaquePipeline = device.createRenderPipeline({
  ...base,
  fragment: { module, entryPoint: 'fragmentMain', targets: [{ format }] },
  primitive: { topology: 'triangle-list', cullMode: 'back' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
});

const transparentPipeline = device.createRenderPipeline({
  ...base,
  fragment: { module, entryPoint: 'fragmentMain', targets: [{
    format,
    blend: {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    },
  }] },
  primitive: { topology: 'triangle-list', cullMode: 'none' },
  depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' },  // 深度は比べるが書かない
});

// 描くとき：不透明をまとめて → 半透明を奥から順に
pass.setPipeline(opaquePipeline);       for (const o of opaque) draw(o);
pass.setPipeline(transparentPipeline);  for (const o of sortedBackToFront) draw(o);
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `gl.enable(gl.DEPTH_TEST)` ＋ `gl.depthFunc` | `depthStencil.depthCompare` | パイプラインに入る |
| `gl.depthMask(false)` | `depthStencil.depthWriteEnabled: false` | 同上 |
| `gl.disable(gl.DEPTH_TEST)` | `depthCompare: 'always'` ＋ `depthWriteEnabled: false` | GL は深度テストを切ると深度も書かない。WebGPU では両方指定する |
| `gl.enable(gl.BLEND)` ＋ `gl.blendFunc` ＋ `gl.blendEquation` | `targets[].blend` の `srcFactor`・`dstFactor`・`operation` | 色とアルファを別々に指定する |
| `gl.blendColor` | `pass.setBlendConstant` | 数少ない「パス中に変えられる設定」 |
| `gl.enable(gl.CULL_FACE)` ＋ `gl.cullFace` | `primitive.cullMode: 'back' / 'front' / 'none'` | パイプラインに入る |
| `gl.frontFace(gl.CCW)` | `primitive.frontFace: 'ccw' / 'cw'` | 同上 |
| `uniform vec3 uLightPosition[4]` ＋ `gl.uniform3fv` | WGSL の `array<vec4f, 4>` を uniform バッファに詰める | 並びの詰め方を自分で合わせる |
| `out vec3 vLightRay[4]`（頂点→フラグメントへ配列で渡す） | 配列は渡せない。`@location(1)`〜`(4)` に分ける | 下の「つまずき」参照 |
| ステンシル：`gl.stencilFunc`・`gl.stencilOp` | `depthStencil.stencilFront/stencilBack` ＋ `pass.setStencilReference` | 比べ方はパイプライン、参照値はパス中に変えられる |

## 4. 何が変わったか、なぜか

**(1) 描き方の設定が「状態」から「パイプラインの中身」へ**
WebGL2 では、描く直前に `gl.enable(gl.BLEND)` などを切り替える。ブラウザとドライバは、描画命令のたびに「今の設定の組み合わせで描けるか」を確かめ、必要ならシェーダーの裏の準備をやり直すこともある。
WebGPU は、ブレンド・深度・カリング・図形の種類・描き先の形式を、シェーダーと一緒にパイプラインに固める。確かめるのは作るときの1回だけで、描くときは「どのパイプラインを使うか」を選ぶだけになる。
変えられるのは、ビューポート・シザー・ブレンド定数・ステンシル参照値だけ（パス中に `set…` で変える）。

**(2) 物の種類ごとに複数のパイプラインを持つ設計になる**
パイプラインの中身を変えられない以上、描き方の組み合わせごとに1本ずつ作る。

| 物の種類 | 違うところ |
|---|---|
| 不透明 | ブレンドなし、深度を書く、裏面を捨てる |
| 半透明 | ブレンドあり、深度は比べるが書かない |
| 両面（薄い板・断面） | `cullMode: 'none'` |
| 線（ワイヤーフレーム・稜線） | `topology: 'line-list'` |
| 選択中の強調 | ステンシルを使う |

組み合わせが増えすぎないよう、「パイプラインを作る鍵（シェーダーの種類＋ブレンド＋カリング＋…）」で一度作ったものを使い回す（キャッシュ）。作るのは重いので、`createRenderPipelineAsync` で前もって作っておくと、初めて使う瞬間のカクつきを避けられる。

**(3) 光の配列は「自分で詰める」**
WebGL2 の `gl.uniform3fv(loc, 数値の並び)` は、ドライバが中で並びを合わせてくれる。WebGPU の uniform バッファはバイトの並びそのものなので、WGSL の並びの決まり（`vec3f` は16バイト境界に揃う、uniform の配列は要素の間隔が16バイトの倍数。ただし WGSL の言語機能 `uniform_buffer_standard_layout` が使える環境では、この配列の制限は外れる）に JS 側で合わせて詰める。WebGL2 の uniform ブロック（std140）に近い考え方。

## 5. 速さの観点

- **並べ替えは2種類ある**：
  - 不透明な物は「パイプライン → バインドグループ → バッファ」の順に並べ替えて、切り替えの回数を減らす。これは CPU 側の速さのため。手前から奥へ並べると、奥の物が深度テストで早めに捨てられ、GPU の塗る量も減る。
  - 半透明な物を奥から手前に並べるのは、正しく透けて見せるため。速さのためではない。この順番はパイプラインごとにまとめられないので、半透明の物が多いほど切り替えが増える。
- **パイプラインの数とシェーダーの分岐**：パイプラインを細かく分けるほど、1本ごとのシェーダーは単純になるが、切り替えと作る手間が増える。逆に、なんでも入りのシェーダー（uber shader）1本に uniform の目印で分岐させると、パイプラインは減るが、シェーダーの中の分岐が増える。下の `override` は、その中間の手段。
- **光の数**：uniform バッファは既定で1つ64KiB までで、固定の長さの配列しか置けない。光が数百個になるなら、storage バッファに `array<Light>`（長さを決めない配列）として置き、`arrayLength()` で数を知る。
- **10万個の物で**：描き方の種類が5つなら、パイプラインは5本程度。物は種類ごとにまとめてインスタンス描画（第5章）すれば、1フレームの切り替えは数回で済む。物ごとにブレンドや両面の設定がばらばらだと、それだけ描画命令が分かれる。

## 6. この章で扱う WebGPU 独自の機能

- **ブレンド・深度・カリングを持つパイプライン**：上の通り。
- **パイプラインの作り分けとキャッシュ**：設定の組み合わせを文字列などの鍵にして、`Map` で使い回す。
- **`override` 定数**：WGSL で `override useTexture: bool = false;` と書き、パイプラインを作るときに `fragment: { constants: { useTexture: 1 } }` で値を決める。uniform の目印と違い、作るときに値が決まるので、使わない分岐を取り除いたシェーダーにできる。「テクスチャあり／なし」「光の計算の種類」など、物の種類で決まる違いに向く。毎フレーム変わる切り替えには向かない（変えるにはパイプラインを作り直す）。
- **ステンシル**：深度テクスチャを `depth24plus-stencil8` で作り、パイプラインの `stencilFront`/`stencilBack` に比べ方と書き方を入れ、参照値は `pass.setStencilReference` で渡す。選んだ部品の輪郭線を描く、断面を塗る、などに使う。
- **ブレンド定数**：`pass.setBlendConstant([r, g, b, a])`。`srcFactor: 'constant'` などで使う。

## 7. つまずきやすい所

- **`layout: 'auto'` のバインドグループは、そのパイプライン専用**：パイプラインを `layout: 'auto'` で作ると、そのパイプラインから取ったレイアウトで作ったバインドグループは、別のパイプラインでは使えない。不透明用と半透明用で同じバインドグループを使い回すなら、`createBindGroupLayout` と `createPipelineLayout` で同じレイアウトを明示して、両方のパイプラインに渡す。
- **頂点からフラグメントへ配列を渡せない**：WGSL の段の間で受け渡す値は、数値か数値のベクトルだけ。GLSL の `out vec3 vLightRay[4]` は、`@location(1)`〜`@location(4)` に分けて書くことになる。受け渡せる数にも上限（既定で16個）がある。光が多いなら、頂点の位置だけを渡し、光の向きはフラグメントシェーダーで計算する。
- **半透明の物に深度を書かせない**：半透明のパイプラインで `depthWriteEnabled: true` のままだと、手前の半透明な物が奥の半透明な物を深度テストで消してしまう。比べるが書かない（`false`）にする。
- **両面の半透明は2回描く**：`cullMode: 'none'` で1回描くと、裏面と表面の重なり順は三角形の並び順まかせになり、透け方が崩れる。`cullMode: 'front'`（裏面だけ）のパイプラインで描いてから、`cullMode: 'back'`（表面だけ）のパイプラインで描く。
- **アルファの合成式**：色は `src-alpha / one-minus-src-alpha` でよいが、アルファも同じ式にすると、描き先のアルファが薄くなっていく。キャンバスが `alphaMode: 'premultiplied'` のとき、ページの背景が透けて見える原因になる。アルファは `one / one-minus-src-alpha` が無難。

## 8. 2024年のコードの見直し

- **6_10 は両面の描き方が WebGL2 版と違う**：`src/webgl2/ch06/ch06_10_culling.html` は、裏面（`cullFace(gl.FRONT)`）→表面（`cullFace(gl.BACK)`）の2回に分けて描いている。`src/webgpu/ch06/6_10/ch06_10_culling.html` は、両方表示のとき `cullMode: 'none'` のパイプライン1本で1回描いているので、半透明の重なり順が崩れうる。`cullMode: 'front'` と `'back'` の2本を作り、同じ物を2回描くのが正しい置き換え。「物の描き方ごとにパイプラインを分ける」のよい練習になる。
- **6_10 の `cullMode()` が `alpha` を書き換えている**：パイプラインの設定を返す関数の中で、透明度の変数を変えている。設定を決める処理と、値を変える処理を分ける。
- **使っていないインスタンス数**：`6_1` と `6_10` の html は `pass.drawIndexed(indexLength, objects.length)` で、物を物の数だけ重ねて描いている（第5章の見直しと同じ）。
- **6_9 は UI を触るたびに作り直す**：`setupShadersAndPipeline()` が、WGSL ファイルを `fetch` し直し、シェーダーとパイプライン2本を作り直している。ブレンドの組み合わせは選択肢が決まっているので、作ったパイプラインを鍵で使い回すか、少なくともシェーダーは初めの1回だけ作る。
- **6_11 の半透明が深度を書いている**：`src/webgpu/ch06/6_11/ch06_11_transparency-final.html` は、三角形を描くパイプラインが1本だけで `depthWriteEnabled: true`、`cullMode: 'none'`。不透明用（ブレンドなし・深度を書く）と半透明用（ブレンドあり・深度を書かない）の2本に分けると、描く順番に頼る部分が減る。
- **6_5 の光の配列**：段の間の値を `lightRay0`〜`lightRay3` に分け、フラグメントシェーダーで `if (i == 0) … else if …` と選んでいる。光の数を変えると、両方のシェーダーを書き直すことになる。頂点の位置を渡し、光の位置は uniform の配列から読んで、フラグメントシェーダーで向きを計算する形にすると、ループだけで済む。
- **欠番**：WebGL2 版は12ファイル（`ch06_11_transparency-initial` と `ch06_12_transparency-final`）だが、WebGPU 版は 6_11（final に当たる）までで、transparency-initial に当たるものが無い。
- **uniform の目印が `f32`**：`wireframe` などを `f32` にして `== 1.0` で比べている。物の種類で決まる目印なら `override` にすると、使わない分岐を取り除ける。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu blend](https://wno.jp/webgpu/blending)
- [wno.jp/webgpu cullMode](https://wno.jp/webgpu/cull-mode)
- [wno.jp/webgpu front_facing](https://wno.jp/webgpu/front-facing)
- [wno.jp/webgpu depthStencil](https://wno.jp/webgpu/depth-test)
- [wno.jp/webgpu override](https://wno.jp/webgpu/override-constants)
- [wno.jp/webgpu ステンシル](https://wno.jp/webgpu/stencil)
- [wno.jp/webgpu uniform のバッファ](https://wno.jp/webgpu/uniform-buffer)
- wno.jp/webgl ブレンド・深度・カリングの状態の切り替え（記事予定）
- wno.jp/webgl uniform の配列と uniform ブロック（記事予定）

**仕様・MDN**
- [WebGPU 仕様](https://www.w3.org/TR/webgpu/)
- [WGSL 仕様](https://www.w3.org/TR/WGSL/)（メモリの並び：Memory Layout）
- [MDN GPUDevice.createRenderPipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipeline)
- [MDN GPUDevice.createRenderPipelineAsync()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync)
- [MDN GPURenderPipeline.getBindGroupLayout()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPipeline/getBindGroupLayout)
- [MDN GPURenderPassEncoder.setBlendConstant()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/setBlendConstant)
- [MDN GPURenderPassEncoder.setStencilReference()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/setStencilReference)
- [MDN WebGLRenderingContext.blendFunc()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/blendFunc)
- [MDN WebGLRenderingContext.cullFace()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/cullFace)
- [MDN WebGLRenderingContext.depthFunc()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/depthFunc)

## 10. 描画を速くする施策

この章で扱った「色・深度・ブレンド・裏面」は、WebGPU ではすべてパイプラインに焼き込まれる。だから、どの組み合わせを何本持つかが、そのまま切り替えの回数と速さに効く。前提は大量のモデルデータ（部品が数万〜数十万、色の違いが主、稜線・断面・選択ハイライトあり）。

### 状態の組み合わせを少数に絞る
- **何が速くなるか**：CPU 側。パイプライン（WebGL2 では状態とプログラム）を切り替える回数が減る
- **WebGL2 では**：`gl.useProgram`・`gl.enable(gl.BLEND)`・`gl.cullFace` などの呼び出しを、同じ組み合わせの物を続けて描いて減らす
- **WebGPU では**：「不透明」「半透明」「両面」「線（稜線）」程度のパイプラインだけを用意し、この順に `setPipeline` してから、その種類の物をまとめて描く
- **大量のモデルデータでの効きどころ**：部品ごとの違いを、色などの「値」の違いに寄せられれば、数十万の部品が数本のパイプラインに収まる
- **注意**：マテリアルごとにパイプラインを作ると、数がすぐ増える。違いは値（uniform や storage）で持たせる

### 不透明 → 半透明の順で描き、半透明は深度を書かない
- **何が速くなるか**：GPU 側。不透明を先に描いて深度を埋めると、後ろに隠れた半透明は深度テストで捨てられる
- **WebGL2 では**：不透明を描いたあと `gl.depthMask(false)` にして、`gl.BLEND` を有効にして半透明を描く
- **WebGPU では**：半透明用のパイプラインを `depthWriteEnabled: false`、`blend` 付きで作り、不透明のパイプラインの後に描く
- **大量のモデルデータでの効きどころ**：半透明の外装の奥に部品が詰まっている形で効く
- **注意**：半透明を奥から順に並べ替えるのは、見た目を正しくするためで、速さのためではない。並べ替えを避けたいなら、重ね順に左右されない半透明（weighted blended OIT）がある。浮動小数のテクスチャに描くので、WebGL2 では `EXT_color_buffer_float` が要る

### 閉じた立体は裏面を省く
- **何が速くなるか**：GPU 側。見えない裏向きの三角形が、ピクセルの計算に進む前に捨てられる
- **WebGL2 では**：`gl.enable(gl.CULL_FACE)` と `gl.cullFace(gl.BACK)`
- **WebGPU では**：パイプラインの `primitive: { cullMode: 'back', frontFace: 'ccw' }`
- **大量のモデルデータでの効きどころ**：ソリッドの部品はほぼ閉じているので、ほとんどの部品に使える
- **注意**：断面表示で切り口から中が見えるときや、閉じていない面（板金の片面など）では、裏面も描く必要がある。「両面」用のパイプラインに分けておく

### 断面表示（クリップ面）
- **何が速くなるか**：GPU 側。切り落とす部分を、ピクセルの計算より前の段で捨てられる
- **WebGL2 では**：標準には `gl_ClipDistance` が無い。拡張 `WEBGL_clip_cull_distance` がある環境ではそれを使う。無ければフラグメントシェーダーで `discard` する。`discard` を使うと、ピクセルの計算より先に深度テストする最適化（early-z）が効かなくなることがある
- **WebGPU では**：機能 `'clip-distances'` を付けて装置を受け取り、WGSL で `enable clip_distances;` と書くと、頂点シェーダーで `@builtin(clip_distances)` を出力できる。Chrome 131 から使える（アダプターがこの機能を持つ場合）
- **大量のモデルデータでの効きどころ**：断面は CAD の定番の表示。部品数が多いほど、`discard` との差が出やすい
- **注意**：切り口の「ふた」はクリップ面だけでは塗れない。ステンシルで切り口の内側を数え、ふたの面を塗る

### override 定数か、なんでも入りシェーダーか
- **何が速くなるか**：GPU 側（分岐を消せる）と CPU 側（パイプラインが減る）の釣り合い
- **WebGL2 では**：`#define` を変えてシェーダーを別々に組むか、uniform の値で `if` 分岐する
- **WebGPU では**：WGSL の `override` 定数を、パイプラインを作るときの `constants` で決める。値ごとにパイプラインが1本増える代わりに、定数で決まる分岐をシェーダーを作る段で取り除ける（取り除くかは実装しだいで、仕様の保証ではない）。逆に、uniform で分岐する1本のシェーダー（なんでも入りシェーダー、uber shader）にすれば、パイプラインは少なく済む
- **大量のモデルデータでの効きどころ**：「断面あり／なし」「稜線あり／なし」のように、画面全体で一斉に切り替わるものは override に、部品ごとに違うものは値と分岐に寄せる
- **注意**：override の組み合わせを増やしすぎると、パイプラインを作る時間とキャッシュの数が膨らむ

**この節の出典**
- [Chrome：New in WebGPU 131（Clip distances in WGSL）](https://developer.chrome.com/blog/new-in-webgpu-131)
- [Khronos：WEBGL_clip_cull_distance](https://registry.khronos.org/webgl/extensions/WEBGL_clip_cull_distance/)
- [MDN GPUDevice.createRenderPipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipeline)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Transparency & Depth](https://www.youtube.com/watch?v=B2z0FhUk8gc)（Andrew Adamson・13分・2022年）：深度バッファの働き、アルファブレンド、描く順（不透明を先に、半透明を奥から手前へ）、同じ面に重なる物の扱い。

### WebGPU
- [WebGPU for Beginners: Alpha Blending](https://www.youtube.com/watch?v=-mUnWcxXkbc)（GetIntoGameDev）：画面に重ねる表示用のパイプラインを作り、最後に色の出力先へブレンドの設定（演算と係数）を足す。ブレンドの話は後半だけ。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
