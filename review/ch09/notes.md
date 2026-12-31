# 第9章 総まとめ（車のショールーム） — WebGPU に置き換える

対応するコード：`src/webgl2/ch09/`（01_scaffolding 〜 04_showroom-delta-ray）と `src/webgpu/ch09/9_3/`

## 1. ひとことで言うと

この章は、これまでの部品（カメラ・光・読み込み・操作パネル）を組み合わせて、車のモデルを表示するアプリにまとめる章。
WebGPU に置き換えるときの主題は「1フレームをどう組み立てるか」。何を最初に1回だけ作り、何を毎フレーム更新し、どの順で描くか。描画の速さは、ほぼここで決まる。
あわせて、WebGL2 では属性1つで済んだアンチエイリアス（MSAA）を、WebGPU では自分で組む。

## 2. この章の WebGL2 の流れ

1. `Program`・`Scene`・`Clock` などの部品で骨組みを作る（`ch09_01_scaffolding`）
2. 車は部品ごとの JSON に分かれていて、`scene.loadByParts(path, partsCount)` で全部読む。車種によって 6〜150 部品（`ch09_03` の `carModelData`）
3. 光は4つ。位置・拡散色・鏡面色を配列の uniform で1回送る
4. 毎フレーム `scene.traverse` で全部品をたどり、部品ごとに次をする
   - 行列の uniform を送る
   - マテリアルの uniform（`uKa`・`uKd`・`uKs`・`uNs`・`uD`・`uIllum`）を送る
   - `bindVertexArray` で頂点をつなぐ
   - `drawElements` で描く（ワイヤーフレームなら `gl.LINES`）
5. 操作パネル（dat.GUI）で、車種・光の色・部品の色を変える

## 3. WebGPU に置き換えると

```js
// ── 最初に1回 ──
const frameLayout    = device.createBindGroupLayout({ /* group 0：カメラ・光 */ });
const materialLayout = device.createBindGroupLayout({ /* group 1：マテリアル */ });
const objectLayout   = device.createBindGroupLayout({ /* group 2：物の行列（dynamic offset） */ });
const layout = device.createPipelineLayout({ bindGroupLayouts: [frameLayout, materialLayout, objectLayout] });

const pipelines = new Map();                             // パイプラインのキャッシュ
function getPipeline(key) {                              // key 例："opaque|triangle|msaa4"
  if (!pipelines.has(key)) pipelines.set(key, device.createRenderPipeline(describe(key, layout)));
  return pipelines.get(key);
}
// 物ごとのバインドグループも、ここで作って持っておく

// ── 毎フレーム ──
device.queue.writeBuffer(frameUniform, 0, cameraAndLights);   // 1回
device.queue.writeBuffer(objectUniform, 0, allMatrices);      // 動いた物の分だけ、まとめて1回

const pass = encoder.beginRenderPass({
  colorAttachments: [{ view: msaaView, resolveTarget: context.getCurrentTexture().createView(),
                       loadOp: 'clear', storeOp: 'discard' }],
  depthStencilAttachment: { /* sampleCount 4 の深度 */ },
});
pass.setBindGroup(0, frameGroup);                        // 1回
for (const batch of sortedDraws) {                       // pipeline → マテリアル → 頂点 の順に並べ替え済み
  if (batch.pipeline !== current.pipeline) pass.setPipeline(batch.pipeline);
  if (batch.material !== current.material) pass.setBindGroup(1, batch.material);
  pass.setBindGroup(2, objectGroup, [batch.offset]);
  pass.setVertexBuffer(0, batch.vertex);
  pass.setIndexBuffer(batch.index, 'uint16');
  pass.drawIndexed(batch.count);
}
pass.end();
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `getContext('webgl2', { antialias: true })` | 多重サンプルのテクスチャ（`sampleCount: 4`）に描き、`resolveTarget` に画面を渡す | パイプラインの `multisample.count` も 4 にする |
| `useProgram` ＋ `enable/disable` の組み合わせ | パイプライン（作ったら変えられない） | 組み合わせの数だけパイプラインを作る |
| `gl.uniform3fv` を部品ごとに何回も | uniform バッファに書き、バインドグループで渡す | 更新の頻度で group を分ける |
| `scene.traverse` の順に描く | 描く前に並べ替える | 切り替えを減らすため |
| なし | render bundle（決まった描画の列を録って使い回す） | |
| `EXT_disjoint_timer_query_webgl2`（使えない環境も多い） | `timestamp-query`（使えるなら装置を受け取るときに宣言） | GPU の時間を測る |

## 4. 何が変わったか、なぜか

**(1) 「切り替え」が高い理由が、形になって見える**
WebGL2 では、`useProgram` や `enable(BLEND)` をいつ呼んでも、エラーにはならない。どれが高くつくかは見えにくい。WebGPU では、シェーダー・頂点の並び・ブレンド・深度・描き先の形式を、全部まとめて1つのパイプラインに固める。作るのは重く（シェーダーの変換が走る）、切り替えるのは比較的軽い。だから「パイプラインは最初に作って使い回す」「描く順を並べ替えて切り替えを減らす」が設計の中心になる。

**(2) uniform は「値を送る」から「バッファを差し込む」へ**
WebGL2 は `gl.uniform*` で値を1つずつ送る。WebGPU は値をバッファに書き、バッファをバインドグループに束ねて、描く前に差し込む。差し込みはグループ単位なので、変わる頻度で分けると差し込む回数が減る。
- group 0：フレームごと（カメラ・光）
- group 1：マテリアルごと
- group 2：物ごと

**(3) アンチエイリアスは自分で組む**
WebGL2 は属性 `antialias: true` で、画面のバッファが自動で多重サンプルになる。WebGPU では次の4つを自分でそろえる。
- `sampleCount: 4` のテクスチャを作る
- それを描き先にする
- 描き終わりに1サンプルの画面へまとめる（resolve）ため、`resolveTarget` を渡す
- 深度テクスチャもパイプラインも 4 にそろえる

手間は増えるが、「ピッキング用の描き先は MSAA にしない」のような使い分けが自由にできる。

## 5. 速さの観点

物の数を N とすると、毎フレームの CPU の仕事は「N × 1回の描画に必要な命令の数」で決まる。減らす方向は2つ。

**1回あたりの命令を減らす**
- **並べ替え**：パイプライン → マテリアルのバインドグループ → 頂点バッファ、の順にキーを作って並べ替える。同じパイプラインの物が続けば、`setPipeline` は種類の数だけで済む。半透明の物だけは見た目の正しさのために「奥から手前」の順にする。これは速さのためではない。
- **更新頻度で分ける**：カメラと光は group 0 に入れ、フレームに1回だけ差し込む。物ごとに毎回送り直さない。
- **物ごとの行列は1本のバッファにまとめる**：物ごとにバッファを作らず、1本の大きなバッファに並べる。ずらし位置（dynamic offset）で指すか、ストレージバッファにして `instance_index` で引く。書き込みも `writeBuffer` 1回で済む。dynamic offset は 256 バイト（`minUniformBufferOffsetAlignment` の既定値）の倍数にそろえる。
- **毎フレーム作らない**：バッファ・バインドグループ・パイプライン・シェーダーは最初に作る。毎フレーム作るのは、コマンドエンコーダーと描画パスだけ。

**命令の数そのものを減らす**
- **同じジオメトリーはインスタンスで**：同じジオメトリーの物は `drawIndexed(count, instanceCount)` の1回にまとめる（第5章）。
- **render bundle**：変わらない描画の列を一度録っておき、毎フレーム `executeBundles` で再生する。JS で命令を組み立て直す手間と、検証の手間が減る。中で使うバッファの中身は書き換えてよいので、カメラが動いても録り直さずに済む。
- **GPU に選ばせる**：見えている物の選別まで GPU に任せる（第10章の間接描画）。

**測る**
- `timestamp-query` で、描画パスの始めと終わりの GPU の時刻を取る。CPU の時間（`performance.now()`）と比べて、どちらが詰まっているかを見る。CPU が詰まっているなら命令を減らす。GPU が詰まっているなら描くピクセルや頂点を減らす。

**物が10万個なら**
物ごとに `setBindGroup` と `drawIndexed` を呼ぶ形は、それだけで CPU が足りなくなる。形の種類ごとにインスタンスにまとめ、物ごとの行列や色はストレージバッファに入れる。描画の回数を「形の種類 × パイプラインの種類」まで減らすのが基本の形。

## 6. この章で扱う WebGPU 独自の機能

- **MSAA の組み方**：テクスチャの `sampleCount: 4`、パイプラインの `multisample: { count: 4 }`、パスの `resolveTarget`。多重サンプルのテクスチャ自体は resolve した後は要らないので、`storeOp: 'discard'` にできる。WebGPU で選べるサンプル数は 1 か 4。
- **パイプラインのキャッシュ**：組み合わせ（不透明か半透明か、三角形か線か、MSAA かどうか…）をキーにして、作ったパイプラインを `Map` に持つ。最初の描画の前に作っておくと、途中でカクつかない。作るときに待ちたくないなら `createRenderPipelineAsync` を使う。
- **パイプラインのレイアウトを共有する**：`layout: 'auto'` ではなく、`createBindGroupLayout` と `createPipelineLayout` を明示する。そうすると、別のパイプラインでも同じバインドグループをそのまま使える。パイプラインを切り替えても、同じ group 番号に同じレイアウトが入っていれば、差し込んだバインドグループは有効なまま。
- **render bundle**：`device.createRenderBundleEncoder({ colorFormats, depthStencilFormat, sampleCount })` で録り、`pass.executeBundles([bundle])` で再生する。形式とサンプル数は、再生するパスと一致させる。再生の後は、パイプラインやバインドグループの設定が消えるので、続けて描くなら設定し直す。
- **timestamp-query**：`adapter.features.has('timestamp-query')` を確かめてから `requestDevice({ requiredFeatures: ['timestamp-query'] })`。描画パスの `timestampWrites` に書き込み先を渡す。`resolveQuerySet` で `QUERY_RESOLVE` 用のバッファに移し、読み取り用のバッファ（`COPY_DST | MAP_READ`）へコピーしてから `mapAsync` で読む。値はナノ秒の整数（`BigUint64Array` で読む）。プライバシー対策で精度が落とされている場合がある。

## 7. つまずきやすい所

- **MSAA は全部そろえる**：描き先、深度テクスチャ、パイプラインのサンプル数が1つでも違うとエラー。`resolveTarget` の方は1サンプルで、形式は描き先と同じにする。
- **半透明は別のパイプライン**：ブレンドを付け、深度の書き込み（`depthWriteEnabled`）を切ったパイプラインを用意する。不透明を全部描いた後に、奥から順に描く。
- **リサイズで作り直すもの**：MSAA のテクスチャと深度テクスチャ。古いものは `destroy()` する。
- **`configure` に `size` は無い**：画面の大きさは `canvas.width` と `canvas.height` で決まる。`size` を渡している例を見かけるが、今の仕様には無い（渡しても使われない）。
- **uniform の並びの詰め物**：WGSL の `vec3<f32>` は 16 バイト境界にそろう。JS 側で詰め物（パディング）を入れ忘れると、値が1つずつずれる。
- **描いた後に更新すると1フレーム遅れる**：「uniform を書く → 描く」の順にする。

## 8. 2024年のコードの見直し

`src/webgpu/ch09/9_3/ch09_03_showroom-controls.html` は、この章の主題「1フレームの組み立て」の悪い例として、そのまま教材になる。WebGPU 版は 9_3 の1つだけで、WebGL2 版の `ch09_01`・`02`・`04` に当たるものは書いていない。

- **描画ループ（`draw`）**：部品ごとに `setPipeline`・`setBindGroup`・`setVertexBuffer`・`setIndexBuffer`・`drawIndexed` を全部呼んでいる。ほとんどの部品は三角形のパイプラインなのに、毎回 `setPipeline` している。直し方は次の3つ。
  1. 部品を「パイプライン → 頂点」の順に並べ替える
  2. 直前と同じなら `setPipeline` を呼ばない
  3. 部品の行列は全部同じ（車全体で1つの `modelViewMatrix`）なので、group 0 に1回だけ入れる。部品ごとに差し込むのはマテリアルだけにする
- **`updateUniforms`**：毎フレーム、部品ごとに次の3つをしている。150 部品の車なら毎フレーム 150 個のバインドグループが作られては捨てられる。
  - `new Float32Array` を作る
  - `writeBuffer` で書く
  - `createBindGroup` でバインドグループを作り直す

  バッファは同じものを使い続けているので、バインドグループは `setupBuffers` で1回作れば十分。
- **同じ値を部品の数だけ書いている**：光の位置・拡散色・鏡面色（4つ × 3種類）と、カメラの行列が、全部品の uniform に入っている。どれも全部品で同じ値。group 0 にまとめれば、書くのはフレームに1回。
- **`render`**：`draw()` の後に `updateUniforms()` を呼んでいるので、画面に出るのは1フレーム前の値になる。順番を逆にする。
- **半透明**：三角形のパイプラインはブレンドをコメントアウトしている（WebGL2 版も `gl.enable(gl.BLEND)` が無いのに合わせた、とコメントにある）。そのため、uniform の `alpha`（`object.d`）は画面に効いていない。半透明の部品があるなら、不透明用と半透明用の2つのパイプラインに分ける。
- **`autoResizeCanvas`**：リサイズのたびに深度テクスチャを作り直しているが、古いものを `destroy()` していない。`context.configure` に `size` を渡しているが、今の仕様には無い。
- **MSAA が無い**：WebGL2 版は既定でアンチエイリアスが効いているので、見比べると WebGPU 版は線がギザギザに見えるはず。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu multisample](https://wno.jp/webgpu/msaa)
- [wno.jp/webgpu render bundle](https://wno.jp/webgpu/render-bundle)
- [wno.jp/webgpu timestamp-query](https://wno.jp/webgpu/timestamp-query)
- [wno.jp/webgpu bind group](https://wno.jp/webgpu/bind-group)
- [wno.jp/webgpu blend](https://wno.jp/webgpu/blending)
- [wno.jp/webgpu インスタンス](https://wno.jp/webgpu/instancing)
- wno.jp/webgpu パイプラインのキャッシュと描く順の並べ替え（記事予定）
- wno.jp/webgl antialias 属性と多重サンプルのレンダーバッファ（記事予定）

**仕様・MDN**
- [WebGPU 仕様 GPUMultisampleState](https://www.w3.org/TR/webgpu/#dictdef-gpumultisamplestate)
- [MDN GPUDevice.createRenderPipelineAsync()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync)
- [MDN GPURenderPassEncoder.setBindGroup()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/setBindGroup)（dynamic offset）
- [MDN GPUDevice.createRenderBundleEncoder()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderBundleEncoder)
- [MDN GPURenderPassEncoder.executeBundles()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/executeBundles)
- [MDN GPUCommandEncoder.resolveQuerySet()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCommandEncoder/resolveQuerySet)
- [Khronos EXT_disjoint_timer_query_webgl2](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)

## 10. 描画を速くする施策

総まとめの章なので、ここでは個々の技より「どこが遅いかを測って見つけ、1フレームを組み立て直す」進め方をまとめる。大量のモデルデータでは、遅さの原因が CPU 側（命令の数）か GPU 側（頂点・ピクセル）かで、効く施策がまったく違う。

### 測ってから直す
- **何が速くなるか**：直接は何も速くならない。効かない施策に時間を使わずに済む
- **WebGL2 では**：Chrome DevTools の Performance で、JS とブラウザの GPU 処理の時間を見る。GPU の時間は拡張 `EXT_disjoint_timer_query_webgl2`（`TIME_ELAPSED_EXT`）で測る（Chrome と Edge は対応、Firefox は無効）。命令の列を1フレーム分取り出して見るなら Spector.js
- **WebGPU では**：機能 `'timestamp-query'` を頼み、パスの `timestampWrites` で始めと終わりの時刻を書き、`resolveQuerySet` でバッファに書き出し、`copyBufferToBuffer` で読み出し用のバッファに写してから `mapAsync` で読む（`QUERY_RESOLVE` のバッファは `MAP_READ` を併せ持てないため）。Chrome は通常、時刻を 100 マイクロ秒単位に丸める（`chrome://flags` の WebGPU Developer Features を有効にすると丸めが外れる。開発用）。命令の列を見るなら、Chrome 拡張の WebGPU Inspector がある
- **大量のモデルデータでの効きどころ**：部品数・表示モード（稜線・断面・半透明）ごとに時間を記録しておくと、どの表示で遅くなるかが分かる
- **注意**：GPU の時間は描画を出してから後で届く。1フレームの中で待って読まない

### CPU と GPU のどちらが詰まっているか見分ける
- **何が速くなるか**：施策の選び方。ねらいを外さない
- **WebGL2 では**：キャンバスの解像度（`canvas.width/height`）を下げる。速くなれば GPU のピクセルの計算が重い。変わらなければ、CPU 側の描画の命令の数か、頂点の数が効いている。DevTools で JS の時間が長ければ CPU 側
- **WebGPU では**：同じ見分け方が使える。CPU 側なら `setPipeline`・`setBindGroup`・`draw` の回数を数える。timestamp-query でパスごとの GPU の時間を見て、どのパスが重いかを絞る
- **大量のモデルデータでの効きどころ**：部品が多いと、まず CPU 側（描画の命令の数）が詰まることが多い。その場合、シェーダーを軽くしても速くならず、インスタンス描画・結合・GPU 駆動の描画（第10章）が効く
- **注意**：キャンバスの大きさを `devicePixelRatio` に合わせると、2 の画面ではピクセル数が4倍になり、GPU 側が詰まりやすい

### 1フレームの組み立てを整える
- **何が速くなるか**：CPU 側。命令の数と、毎フレーム作り直す物が減る
- **WebGL2 では**：プログラム・VAO・テクスチャの切り替えが少なくなる順に並べ替える。uniform は変わった時だけ送る。UBO（uniform ブロック）でまとめて送る
- **WebGPU では**：パイプラインとバインドグループは起動時に作ってキャッシュし、毎フレームは作らない。描く順をパイプライン → バインドグループ → バッファで並べる。バインドグループは更新の頻度で分ける（group 0＝フレームごと、1＝マテリアルごと、2＝物ごと）。`queue.submit` は1フレームに1回程度。中身が変わらない描画の列は render bundle にして再生する
- **大量のモデルデータでの効きどころ**：部品の数だけ毎フレーム何かを作ると、それだけで1フレームの時間を使い切る。カメラが動くだけなら、毎フレーム書き換えるのは group 0 のカメラの行列だけで済む作りにする
- **注意**：並べ替え自体にも CPU の時間がかかる。部品が変わらない間は、並べ替えた結果を使い回す

### アンチエイリアスの費用を選ぶ
- **何が速くなるか**：GPU 側のピクセルの処理とメモリの量
- **WebGL2 では**：コンテキスト属性 `antialias: true`（ブラウザ任せの MSAA）。自前なら `gl.renderbufferStorageMultisample` と `gl.blitFramebuffer`。後処理の FXAA はシェーダー1枚で済む
- **WebGPU では**：パイプラインの `multisample: { count: 4 }`、描き先を `sampleCount: 4` のテクスチャにして `resolveTarget` に解決する（サンプル数は 1 か 4）。後処理の FXAA も使える
- **大量のモデルデータでの効きどころ**：稜線（細い線）が多いので、アンチエイリアスは見た目に効く。回転中は切って、止まったら MSAA で描き直す、という切り替えもある
- **注意**：MSAA は描き先のメモリが4倍になる。WebGPU では、MSAA の有無を切り替えるとパイプラインも別のものが要る（`multisample.count` が焼き込まれるため）

**この節の出典**
- [Chrome：WebGPU developer features（timestamp の丸め）](https://developer.chrome.com/docs/web-platform/webgpu/developer-features)
- [Khronos：EXT_disjoint_timer_query_webgl2](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/)
- [Spector.js](https://spector.babylonjs.com/)
- [WebGPU Inspector（GitHub）](https://github.com/brendan-duncan/webgpu_inspector)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。パイプラインを止まらずに作る方法と render bundle は、第1章に挙げた Brandon Jones さんの講義の後半（WebGPU tips）にある。

### WebGL2
- [WebGL2: Multisample anti-aliasing（framebuffer object technique 4）](https://www.youtube.com/watch?v=fAERZC4PjnI)（Andrew Adamson・20分）：自前の描き先で MSAA を使う。マルチサンプルのレンダーバッファに描き、`blitFramebuffer` でテクスチャへ写す。MSAA が効かない場面の話もある。

### WebGPU
- [WebGPU (56): Anti-Aliasing: MSAA](https://www.youtube.com/watch?v=lQdNdLEUB4M)（Dr. Xu・18分・2022年）：サンプル数 4 のテクスチャに描き、`resolveTarget` で画面へ写す。コードを貼りながら進む形式で、2022年のコード。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
