# 第5章 アニメーション — WebGPU に置き換える

対応するコード：`src/webgl2/ch05/`（01_simple-animation 〜 06_interpolation-final）と `src/webgpu/ch05/5_1` 〜 `5_6`

## 1. ひとことで言うと

アニメーションは「時間を進めて、位置を変えて、描き直す」の繰り返し。ここまでは WebGL2 も WebGPU も同じ。
違いが出るのは、物の数が増えたとき。WebGL2 の本の例は、ボール1個ごとに uniform を変えて1回ずつ描く。WebGPU では、ボール全部の位置を1つのバッファに入れ、1回の描画命令で全部を描く（インスタンス描画）。
この章は、「描画命令の回数（ドローコール）を減らす」話の入口になる。

## 2. この章の WebGL2 の流れ

1. 時間を測る（本の例は `new Date().getTime()` と `setInterval`）
2. 経過時間から何ステップ進めるかを決め、物の位置を更新する（シミュレーションの間隔と、描く間隔を分ける考え方）
3. 物ごとに `gl.uniform3fv(program.uTranslation, ball.position)` で位置を渡し、`gl.drawElements` で描く
4. `ch05_03` はボール50個に同じジオメトリーのモデルを50回読み込む。`ch05_04`（optimized）はジオメトリーを1回だけ読み込み、500個のボールを「uniform を変えて描く」を500回くり返す
5. `ch05_05`・`ch05_06` は、決めた点の間を直線・多項式・B スプラインでつないで動かす（補間）。これは CPU の計算で、GPU の話ではない

`ch05_04` の「最適化」は、ジオメトリーを使い回してメモリと読み込みを減らしたもの。描画命令の回数は、ボールの数だけ残っている。

## 3. WebGPU に置き換えると

```wgsl
struct Ball { color: vec4f, position: vec4f };
@group(0) @binding(1) var<storage, read> balls: array<Ball>;   // 全ボールの位置と色

@vertex
fn vertexMain(input: VertexInput, @builtin(instance_index) i: u32) -> VertexOutput {
  let ball = balls[i];                                         // 何個目のボールか
  let p = vec4f(input.position + ball.position.xyz, 1.0);
  ...
}
```

```js
// 毎フレーム：位置をまとめて書き込み、1回で全部描く
device.queue.writeBuffer(storageBuffer, 0, ballData);          // ボール2000個分
pass.setPipeline(trianglePipeline);
pass.setBindGroup(0, bindGroup);
pass.setVertexBuffer(0, vertexBuffer);
pass.setIndexBuffer(indexBuffer, 'uint16');
pass.drawIndexed(indexCount, ballCount);                       // 2つ目の引数＝何個描くか
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `setInterval` / `requestAnimationFrame` | `requestAnimationFrame` | 同じ。描くのは rAF の中で1回にする |
| 物ごとに `gl.uniform3fv` → `gl.drawElements` | storage バッファに全部入れて `drawIndexed(数, 個数)` | 描画命令が「物の数」回から1回になる |
| `gl.drawElementsInstanced(…, 個数)` | `pass.drawIndexed(indexCount, instanceCount)` | どちらもインスタンス描画 |
| `gl.vertexAttribDivisor(loc, 1)`（属性を1個ごとに進める） | 頂点バッファの配置で `stepMode: 'instance'` | 頂点バッファで渡す方法 |
| （相当なし。WebGL2 の頂点シェーダーは大きな配列を自由には読めない） | `var<storage, read>` ＋ `@builtin(instance_index)` | 好きな形の構造体を、番号で引ける |
| `gl.bufferSubData` | `device.queue.writeBuffer` | 毎フレームの更新 |
| （相当なし） | 計算シェーダーで位置を GPU 上で更新 | CPU からの書き込み自体を無くせる |
| （相当なし） | render bundle（命令列を録って再生） | 毎フレーム同じ命令を JS で組み立て直さない |

## 4. 何が変わったか、なぜか

**(1) 「1個ずつ描く」から「まとめて描く」へ**
描画命令1回ごとに、CPU 側でブラウザの確認作業と、GPU 側への受け渡しが発生する。WebGPU は WebGL2 より1回あたりは軽いが、それでも10万回は重い。インスタンス描画は「同じジオメトリーを、データだけ変えて何個も描く」を1回の命令で頼む方法。WebGL2 にも `drawElementsInstanced` があるが、本の例では使っていない。

**(2) 頂点シェーダーが「大きな配列」を読めるようになった**
WebGL2 で物ごとのデータを渡すには、uniform（大きさの上限が小さい）か、`vertexAttribDivisor` の付いた頂点属性（決まった形式の数値だけ）しかない。テクスチャに詰めて読む工夫もあるが、扱いにくい。
WebGPU の storage バッファは、構造体の配列をそのまま置いて `balls[i]` で読める。`instance_index` は「今描いているのは何個目か」を教える組み込みの値。これで、位置・色・行列など、好きなデータを物ごとに持てる。

**(3) 計算を GPU に任せられる**
WebGPU には計算シェーダー（compute shader）がある。ボールの位置の更新を GPU 上で行い、その結果のバッファを、そのまま描画で読める。CPU で計算して毎フレーム書き込む必要がなくなる。

## 5. 速さの観点

- **描画命令の回数**：物が10万個なら、1個ずつ描くと1フレームに10万回の命令になり、JS の処理だけで 1フレーム（約16ms）を超えやすい。同じジオメトリーの物はインスタンス描画で1回にまとめる。形が違う物は、第9・10章の「並べ替え」「描画命令を GPU に作らせる方法（drawIndirect）」につながる。
- **書き込む量**：`writeBuffer` は CPU から GPU へのコピー。2000個 × 32バイトなら小さいが、10万個 × 行列（64バイト）なら毎フレーム数MBになる。動く物だけを書き込む、または計算シェーダーで GPU 上で更新する。
- **毎フレームの作り直しを避ける**：バッファ・バインドグループ・パイプラインは、作るのが重い。初めに作っておき、毎フレームは中身の書き込みだけにする。
- **render bundle**：`setPipeline`〜`drawIndexed` の命令列を一度録っておき、毎フレーム `pass.executeBundles([bundle])` で再生する。録るのはバッファへの参照なので、`writeBuffer` で中身を変えれば動きも反映される。物の数が多く、描き方の組み合わせが毎フレーム同じ場面で、JS 側の負担を減らせる。
- **描く回数は1フレーム1回**：時間を何ステップ進めても、描くのは最後に1回でよい。進めるたびに描くと、見えない絵を何枚も描くことになる。

## 6. この章で扱う WebGPU 独自の機能

- **storage バッファと `instance_index`**：`GPUBufferUsage.STORAGE` で作ったバッファを、シェーダーで `var<storage, read>` として読む。インスタンス描画の各回が、自分の番号でデータを引く（`src/webgpu/ch05/5_4/vertexShader.wgsl` が実例）。
- **頂点バッファの `stepMode: 'instance'`**：WebGL2 の `vertexAttribDivisor(loc, 1)` に当たる。データが決まった数値の並びなら、こちらでもよい。storage バッファのほうが形の自由度が高く、計算シェーダーとも共有しやすい。
- **計算シェーダー**：`device.createComputePipeline` で作り、計算パス（`beginComputePass`）で `dispatchWorkgroups` を呼ぶ。同じバッファを、計算では `read_write`、描画では `read` として使う。
- **render bundle**：`device.createRenderBundleEncoder` で録り、描画パスで `executeBundles` で再生する。
- **`device.queue.onSubmittedWorkDone()`**：送った命令が GPU で終わったら解決する Promise。処理時間を大まかに測るときに使える（正確に測るなら第9章の timestamp-query）。

## 7. つまずきやすい所

- **頂点シェーダーからは storage バッファに書き込めない**：`read_write` で使えるのは計算シェーダー（とフラグメントシェーダー）。位置の更新は計算シェーダーで行う。
- **storage バッファの並び**：WGSL の構造体は、`vec3f` が16バイト境界に揃う。`vec3f` を並べると JS 側の詰め方とずれやすいので、`vec4f` にして4つ目を使わない、が安全（5_4 も `position: vec4<f32>` にしている）。
- **インスタンス数を間違えると、黙って重くなる**：シェーダーで `instance_index` を使っていないのに `drawIndexed(数, N)` とすると、同じ物を同じ場所に N 回描く。見た目は変わらないので気づきにくい（下の「見直し」を参照）。
- **render bundle の中ではできないことがある**：ビューポート・シザー・ブレンド定数・ステンシル参照値の設定は bundle に入れられない。また `executeBundles` のあとは、パイプラインやバインドグループの設定が消えるので、続けて描くなら設定し直す。
- **時間は `requestAnimationFrame` の引数を使う**：rAF のコールバックは時刻を受け取る。前回との差で動かせば、画面の更新が 60Hz でも 120Hz でも同じ速さで動く。
- **`setInterval` の間隔の単位はミリ秒**：本の例の `setInterval(onFrame, animationRate / 1000)` は 0.3ミリ秒の指定になり、ブラウザが下限まで切り上げて、とても頻繁に呼ぶ。

## 8. 2024年のコードの見直し

- **使っていないインスタンス数**：`src/webgpu/ch05/5_1`・`5_2`・`5_3`・`5_5`・`5_6` の html は、どの物も `pass.drawIndexed(indexLength, objects.length)` で描いている。シェーダーは `instance_index` を使っていないので、物を「物の数」回ずつ重ねて描いている。5_3 ならボール50個と床・軸で、各物を約50回ずつ描いている。2つ目の引数は消す（`drawIndexed(indexLength)`）。第6章の 6_1・6_10 にも同じ書き方がある。
- **5_4 の `updateBuffers()` が毎フレーム重い**：物（床・軸・ボール）ごとのループの中で、毎回 `Float32Array` を作り、全ボールの位置を詰め直して storage バッファに書き、`createBindGroup` を呼んでいる。全ボールの書き込みはループの外で1フレーム1回でよい。バインドグループは、バッファが変わらない限り初めに1回作れば足りる（中身を `writeBuffer` で変えても、作り直しは要らない）。
- **5_4 の時間の進め方**：`sceneTime += 33 / 1000` を描くたびに足しているので、120Hz の画面では2倍の速さで動く。rAF の時刻の差を使う。
- **5_2 は1回の `onFrame` で何度も描く**：`animate()` の中で `draw()` を呼び、それを `steps` 回くり返している。位置の更新は `steps` 回、描くのは最後に1回に分ける。5_6 も `setInterval(animate, 30 / 1000)` の中で毎回描いている。
- **5_4 の `async function draw()`**：中に `await` が無いので `async` は要らない。
- **よかった点**：5_4 は本の例（500回の描画命令）を超えて、2000個のボールを storage バッファとインスタンス描画で1回で描いている。この章の WebGPU らしさを正しくつかんでいる。次の一歩は、位置の更新を計算シェーダーに移すこと。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu インスタンス](https://wno.jp/webgpu/instancing)
- [wno.jp/webgpu storage のバッファ](https://wno.jp/webgpu/storage-buffer)
- [wno.jp/webgpu 計算シェーダー](https://wno.jp/webgpu/compute-basics)
- [wno.jp/webgpu render bundle](https://wno.jp/webgpu/render-bundle)
- [wno.jp/webgpu 粒子](https://wno.jp/webgpu/particles)
- wno.jp/webgl インスタンス描画（drawElementsInstanced と vertexAttribDivisor）（記事予定）

**仕様・MDN**
- [WebGPU 仕様](https://www.w3.org/TR/webgpu/)
- [WGSL 仕様](https://www.w3.org/TR/WGSL/)
- [MDN GPURenderPassEncoder.drawIndexed()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexed)
- [MDN GPUQueue.writeBuffer()](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/writeBuffer)
- [MDN GPURenderBundleEncoder](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderBundleEncoder)
- [MDN GPURenderPassEncoder.executeBundles()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/executeBundles)
- [MDN GPUDevice.createComputePipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createComputePipeline)
- [MDN WebGL2RenderingContext.drawElementsInstanced()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/drawElementsInstanced)
- [MDN WebGL2RenderingContext.vertexAttribDivisor()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/vertexAttribDivisor)
- [MDN Window.requestAnimationFrame()](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)

## 10. 描画を速くする施策

第5章は「毎フレーム描き直す」章。毎フレームの仕事をどれだけ減らせるかが、回転中の滑らかさを決める。

### 同じ部品はインスタンス描画で1回にする
- **何が速くなるか**：CPU 側（描く命令の回数）とメモリ（同じジオメトリーを1つだけ持てばよい）
- **WebGL2 では**：形は1つだけ持ち、置く位置（行列）をインスタンスごとの属性にして `vertexAttribDivisor(loc, 1)` を付け、`drawElementsInstanced(mode, count, type, offset, 個数)` で描く
- **WebGPU では**：`drawIndexed(indexCount, 個数)`。置く位置は、頂点バッファの `stepMode: 'instance'` で渡すか、storage バッファに並べてシェーダーで `@builtin(instance_index)` を使って引く
- **大量のモデルデータでの効きどころ**：ボルト・ナット・ワッシャーなど同じ部品が何千個もあるので、その種類の数だけの描画で済む。形のデータも1つ分で済み、メモリと読み込みが軽くなる
- **注意**：インスタンスごとに表示・非表示を変えたいときは、描く物の並び（行列の表）を詰め直すか、計算シェーダーで描く物を選ぶ（第10章）

### 変わった所だけ書き換える
- **何が速くなるか**：CPU 側と転送（GPU へ送るデータの量）
- **WebGL2 では**：バッファは最初に1回作り、変わった範囲だけ `bufferSubData(target, offset, data)` で書き換える。毎フレーム `bufferData` で作り直さない
- **WebGPU では**：同じく、バッファや束（バインドグループ）は最初に作り、`writeBuffer(buffer, offset, data)` で変わった範囲だけ書く。毎フレーム `createBuffer` や `createBindGroup` をしない
- **大量のモデルデータでの効きどころ**：部品を1つ動かした・1つ選んだときに、全部品のデータを送り直さずに済む
- **注意**：`writeBuffer` の書き込み位置と大きさは 4 バイトの倍数にする

### 操作中は簡易表示にする
- **何が速くなるか**：CPU 側と GPU 側の両方。回転中の1フレームの仕事を減らす
- **WebGL2 / WebGPU とも**：回転・移動の操作中は、小さい部品を省く・粗いジオメトリー（LOD）にする・稜線を消す・解像度を下げる（第1章）などで軽く描く。操作が止まったら、全部を細かく描き直す
- **大量のモデルデータでの効きどころ**：全部を描くと1フレームに間に合わないデータでも、操作中の滑らかさを保てる。止まっている間は第1章の「必要なときだけ描く」で負荷がゼロになる
- **注意**：切り替わったときに見た目が大きく変わると違和感がある。何を省くかは、見た目と速さを見比べて決める

### 変わらない命令列を記録して再生する（WebGPU の render bundle）
- **何が速くなるか**：CPU 側（毎フレーム命令を組み立てる JS の処理と検証）
- **WebGPU では**：`createRenderBundleEncoder` で描画の命令列（`setPipeline`・`setBindGroup`・`drawIndexed` など）を1回だけ記録し、毎フレームは `pass.executeBundles([bundle])` で再生する。カメラが動いても、カメラの値をバッファで渡していれば、記録し直さなくてよい
- **WebGL2 では**：同じ仕組みは無い。毎フレーム JS から命令を出し直す
- **大量のモデルデータでの効きどころ**：描く物の並びが変わらない間（回転だけしている間）は、数千の描画命令の組み立てを省ける
- **注意**：見える部品が変わる（カリングの結果が変わる）と記録し直しが要る。bundle の中ではビューポートなどは設定できない。また再生の後はパイプライン・束（バインドグループ）・頂点バッファ・番号のバッファの設定が消えるので、続けて描くなら付け直す（ビューポートは消えない）

### 重い作業を数フレームに分ける
- **何が速くなるか**：画面が止まらない（1フレームの時間が長くなりすぎない）
- **WebGL2 / WebGPU とも**：データの読み込みや解析は Web Worker で行い、メインの処理を止めない。GPU への転送は「1フレームにこの量まで」と決めて小分けにし、届いた部品から順に表示する
- **大量のモデルデータでの効きどころ**：数十万部品を一度に GPU へ送ると、その間画面が固まる。少しずつ送れば、読み込み中も操作できる
- **注意**：WebGPU のパイプライン作りも重い作業なので、`createRenderPipelineAsync` を使って待たずに進める（第2章）

**この節の出典**
- [MDN GPUDevice.createRenderBundleEncoder()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderBundleEncoder)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Instanced Drawing](https://www.youtube.com/watch?v=Ude1zZbf20s)（Andrew Adamson・13分・2022年）：同じジオメトリーを1回の命令でたくさん描く。まとめ描き（バッチ）との違い、`drawArraysInstanced`、`vertexAttribDivisor`。

### WebGPU
- [WebGPU for Beginners: Multiple Objects](https://www.youtube.com/watch?v=8rpfdjksXn8)（GetIntoGameDev）：複数のジオメトリーとマテリアルを描く。物ごとのモデル行列を1本のストレージバッファにまとめ、インスタンスの番号で引く。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
