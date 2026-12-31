# 第8章 ピッキング — WebGPU に置き換える

対応するコード：`src/webgl2/ch08/`（01_picking 〜 04_picking-final、`common/js/Picker.js`）と `src/webgpu/ch08/8_1/`

## 1. ひとことで言うと

ピッキングは「物ごとに違う色（番号）で、見えない画面にもう一度描き、クリックした1ピクセルを読む」仕組み。
WebGL2 も WebGPU も考え方は同じ。違いは読み方で、WebGL2 の `readPixels` はその場で GPU を待つ。WebGPU は「コピーを頼む → 後で受け取る」の非同期になる。
もう1つの違いは描き先の選択肢。WebGPU なら、番号を色ではなく整数（`r32uint`）のまま描ける。さらに、画面用の色と番号を1回の描画で同時に描ける。

## 2. この章の WebGL2 の流れ

1. 画面と同じ大きさのテクスチャと深度用のレンダーバッファを作り、フレームバッファにまとめる（`Picker.js` の `configure`）
2. 物ごとに「ピッキング用の色」を決めておく（`ch08_04` の `objectLabelGenerator`）
3. 毎フレーム、まずそのフレームバッファへ、光を当てずにピッキング用の色で全部描く（`uOffscreen = true`）
4. 次に画面（フレームバッファ `null`）へ、普通に全部描く
5. クリックしたら `gl.readPixels` でその1ピクセルを読み、全部の物の色と比べて当たりを探す（`Picker.find`）
6. 読む座標は左下が原点なので、`canvas.height - y` で上下を反転する（`Controls.js`）

## 3. WebGPU に置き換えると

```js
// 番号を描く先（画面には出さない）
const idTexture = device.createTexture({
  size: [canvas.width, canvas.height],
  format: 'r32uint',                                    // 色ではなく整数を1つ
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
});

// クリックしたら：1ピクセルをバッファへコピー → 後で読む
const readBuf = device.createBuffer({ size: 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
const enc = device.createCommandEncoder();
enc.copyTextureToBuffer(
  { texture: idTexture, origin: { x, y } },             // 左上が原点。上下反転は要らない
  { buffer: readBuf, bytesPerRow: 256 },                // 256 の倍数
  [1, 1],
);
device.queue.submit([enc.finish()]);
await readBuf.mapAsync(GPUMapMode.READ);                // ここで待つのは JS だけ。描画は止まらない
const id = new Uint32Array(readBuf.getMappedRange())[0];
readBuf.unmap();
```

```wgsl
// 色と番号を1回で描く（複数の描き先）
struct Out {
  @location(0) color: vec4f,
  @location(1) id: u32,
};
@fragment fn fs(in: VSOut) -> Out {
  var o: Out;
  o.color = shade(in);
  o.id = in.objectId;                                   // 頂点シェーダーから @interpolate(flat) で渡す
  return o;
}
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `createFramebuffer` ＋ `framebufferTexture2D` | 描画パスの `colorAttachments` にテクスチャのビューを渡す | 「フレームバッファ」という入れ物が無い。パスを始めるときに描き先を全部渡す |
| `createRenderbuffer`（深度） | `depthStencilAttachment` に深度テクスチャ | |
| `gl.bindFramebuffer(..., null)` で画面に戻す | 画面用のパスを別に始める（`getCurrentTexture()`） | |
| ピッキング用の色（RGBA 8bit） | `r32uint` に番号をそのまま | 色の丸めで1ずれる問題が無くなる |
| `gl.readPixels`（その場で待つ） | `copyTextureToBuffer` ＋ `mapAsync`（後で届く） | |
| 原点は左下（`height - y`） | 原点は左上 | |
| `gl.drawBuffers([...])` で複数の描き先 | `colorAttachments` を複数並べ、パイプラインの `targets` も同じ数にする | |

## 4. 何が変わったか、なぜか

**(1) 「待つ読み出し」が無い**
`gl.readPixels` は、それまでに積んだ描画が GPU で終わるまで JS を止める。WebGPU にはこれに当たる関数がそもそも無い。CPU から GPU の中身を読むには、必ず「読み取り用のバッファへコピーする命令を送る → `mapAsync` の Promise を待つ」になる。止まらない代わりに、クリックから結果まで少し遅れて届く。

**(2) 描き先は「入れ物」ではなく「パスごとの指定」**
WebGL2 はフレームバッファという入れ物を作り、`bindFramebuffer` で切り替える。WebGPU は、描画パスを始めるときに描き先のテクスチャを全部渡す。どの形式に描くかはパイプラインの `targets` にも書くので、パイプラインと描き先の形式が合っていないと、パイプラインを使う所でエラーになる。

**(3) 番号を整数のまま描ける**
WebGL2 の本のやり方は「番号を色に変えて描き、読んだ色から番号に戻す」。8bit に丸められるので、比べるときに「差が1以内なら同じ」とする必要がある。WebGPU では出力を `u32` にして `r32uint` に描けば、読んだ値がそのまま番号になる。

## 5. 速さの観点

- **全部を2回描かない**：本のやり方は毎フレーム、ピッキング用と画面用で全部を2回描く。描画の命令も2倍になる。WebGPU なら、描き先を2つ並べて1回の描画で色と番号を同時に描ける。または、クリックしたときだけ番号を描く。
- **番号から物を引くのは配列の添え字で**：本の `Picker.find` は、読んだ色を全部の物と比べている。物が10万個なら、クリックのたびに10万回比べることになる。番号を配列の添え字にすれば1回で引ける。
- **読み出しは小さく、使い回す**：コピーするのは1ピクセル（4バイト）だけでよい。読み取り用のバッファは毎回作らず、1つを使い回す。`mapAsync` 中のバッファにはコピーできないので、連打に備えるなら2〜3個を順に使う。
- **深度も同じ考え方**：「クリックした場所の3D 座標」が欲しいときは、深度テクスチャの1ピクセルを同じ手順で読む。

## 6. この章で扱う WebGPU 独自の機能

- **テクスチャへ描く**：`usage` に `RENDER_ATTACHMENT` を付けたテクスチャを、描画パスの描き先にする。後で読むなら `COPY_SRC`、シェーダーで使うなら `TEXTURE_BINDING` も付ける。用途は作るときに全部宣言する。
- **`r32uint` の描き先**：整数のテクスチャ。フラグメントシェーダーの出力も `u32` にする。整数のテクスチャは、混ぜ合わせ（ブレンド）も MSAA の解決（resolve）もできない。
- **`copyTextureToBuffer` と `mapAsync`**：テクスチャ → バッファのコピーでは、`bytesPerRow`（1行のバイト数）を 256 の倍数にする決まりがある。2行以上をコピーするときは必ず指定する。1行だけ（1ピクセルなど）なら省いてもよく、書くなら `bytesPerRow: 256` のように 256 の倍数にする。読み取り用のバッファは `COPY_DST | MAP_READ`。
- **複数の描き先（MRT）**：`colorAttachments` を並べ、フラグメントシェーダーは `@location(0)`、`@location(1)` … に出す。並べられる数には上限があり、既定は 8（`maxColorAttachments`）。

## 7. つまずきやすい所

- **キャンバスの大きさとクリック座標の単位を合わせる**：`canvas.width` を CSS のピクセルで決めたなら、クリック座標に `devicePixelRatio` を掛けてはいけない。逆に `canvas.width = clientWidth * devicePixelRatio` にしたなら掛ける。ずれると別の物が当たる。テクスチャの外を指すと、コピーの命令がエラーになる。
- **クリック座標はキャンバスの左上から測る**：`event.clientX` はページの左上から。`event.offsetX` か `getBoundingClientRect()` でキャンバス基準に直す。
- **番号 0 は「何も無い」にする**：背景は 0 で塗り、物の番号は 1 から振る。
- **番号を頂点から渡すときは `@interpolate(flat)`**：整数は補間できないので、`flat` を付けないとエラーになる。
- **`mapAsync` の間はバッファに触れない**：`unmap()` するまで、そのバッファをコピー先にできない。
- **リサイズしたら描き先も作り直す**：番号のテクスチャと深度テクスチャは、キャンバスと同じ大きさで作り直す。古いものは `destroy()` する。

## 8. 2024年のコードの見直し

- WebGPU 版は `src/webgpu/ch08/8_1/` の1つだけ。WebGL2 版の `ch08_02`〜`04`（初期版・Picker なし・完成版）に当たるものは書いていない。
- `ch08_01_picking.html` の `pickingEvent`：クリックのたびに `setupPicker()` がピッキング用のテクスチャ（`colorTexture`）を `createTexture` し直していて、`destroy()` していない。読み取り用の `pickerBuffer` も毎回作っている。どちらも1回作って使い回すべき。
- 同じ所：座標を `event.clientX * devicePixelRatio` にしているが、`autoResizeCanvas` は `canvas.width = window.innerWidth`（CSS のピクセル）。高精細の画面（`devicePixelRatio` が 2）では座標が2倍になり、別の場所を読む。
- 同じ所：当たりの判定が `objects.filter(...)` で、全部の物の `diffuse` の色と比べている。同じ色の物が2つあると区別できない。物が増えるほど遅い。番号を `r32uint` に描き、添え字で引く形に直したい。
- 描き先が `rgba8unorm` で、ピッキングかどうかは uniform の `offScreen` で分けている。ピッキング用は光の計算が要らないので、フラグメントシェーダーを別の入口（または `override` 定数）にしたパイプラインにすると、シェーダーの中の分かれ道が減る。
- `updateUniforms`：毎フレーム、物ごとに `createBindGroup` している。バッファは同じものを使い続けているので、バインドグループは最初に1回作れば足りる（第9章で詳しく）。
- 良い点：パイプラインのレイアウトを `createBindGroupLayout` で明示し、3つのパイプライン（三角形・線・ピッキング）で共有している。だから同じバインドグループをどのパイプラインでも使える。`layout: 'auto'` だとこれができない。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu テクスチャへ描く](https://wno.jp/webgpu/render-to-texture)
- [wno.jp/webgpu mapAsync](https://wno.jp/webgpu/map-async)
- [wno.jp/webgpu 複数の描き先](https://wno.jp/webgpu/multiple-render-targets)
- [wno.jp/webgpu @interpolate](https://wno.jp/webgpu/interstage-interpolate)
- wno.jp/webgpu 番号を描くピッキング（記事予定）
- wno.jp/webgl フレームバッファと readPixels（記事予定）

**仕様・MDN**
- [WebGPU 仕様 copyTextureToBuffer](https://www.w3.org/TR/webgpu/#dom-gpucommandencoder-copytexturetobuffer)
- [MDN GPUCommandEncoder.copyTextureToBuffer()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCommandEncoder/copyTextureToBuffer)
- [MDN GPUBuffer.mapAsync()](https://developer.mozilla.org/en-US/docs/Web/API/GPUBuffer/mapAsync)
- [MDN GPUCommandEncoder.beginRenderPass()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCommandEncoder/beginRenderPass)
- [MDN WebGLRenderingContext.readPixels()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/readPixels)
- [MDN WebGL2RenderingContext.drawBuffers()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/drawBuffers)

## 10. 描画を速くする施策

ピッキングと選択ハイライトは、操作した瞬間に重くなりやすい所。大量のモデルデータでは「選ぶ」「選んだ物を目立たせる」がひっきりなしに起きるので、描画を止めない作りが要る。

### GPU ピッキングと CPU のレイ判定を使い分ける
- **何が速くなるか**：選ぶときの待ち時間。GPU ピッキングは判定の手間が部品数に左右されにくい（ただし ID を描くパスは普段の描画と同じく部品数に応じて重くなる）。CPU のレイ判定は GPU との受け渡しが無い
- **WebGL2 では**：部品の ID を色として別のテクスチャに描き、クリック位置の1ピクセルを読む。CPU 側はレイと、部品を入れ子の箱にまとめたツリー（BVH）で判定する
- **WebGPU では**：ID を `r32uint` のテクスチャに描き、1ピクセルを読む。CPU 側は WebGL2 と同じ
- **大量のモデルデータでの効きどころ**：見えている物を正確に選ぶなら GPU（重なりを深度テストが解く）。マウスを動かすたびの「乗っている物の強調」のように回数が多いなら、BVH を作っておいて CPU で判定すると、GPU を待たずに済む
- **注意**：BVH は作るのに時間とメモリが要るので、読み込み時に Web Worker で作っておく

### 読み出しで描画を止めない
- **何が速くなるか**：CPU と GPU の待ち合い。読み出しの結果を待つ間も描画が進む
- **WebGL2 では**：`gl.readPixels` をそのまま呼ぶと、GPU が描き終えるまで止まる。止めないには、`PIXEL_PACK_BUFFER` に読み、`gl.fenceSync` で目印を置き、後のフレームで `gl.clientWaitSync`（待ち時間 0）を確かめてから `gl.getBufferSubData` で取り出す。目印は、ブラウザに制御を返すまで（同じ処理の中では）済んだ状態にならない
- **WebGPU では**：`copyTextureToBuffer` で読み出し用のバッファに写し、`buffer.mapAsync()` の Promise で受け取る。初めから非同期
- **大量のモデルデータでの効きどころ**：クリックのたびに1フレーム分カクッと止まるのを防げる
- **注意**：結果は1〜数フレーム遅れて届く。その間に部品が動いたり消えたりしても困らない作りにする

### 必要なときに、必要な範囲だけ描く
- **何が速くなるか**：GPU 側のピクセルの計算。ID を描くのが、クリック位置の周りだけになる
- **WebGL2 では**：クリックしたときだけ ID のパスを描き、`gl.enable(gl.SCISSOR_TEST)` と `gl.scissor` でクリック位置の数ピクセルに絞る。または `gl.drawBuffers` で色と ID を同時に描く
- **WebGPU では**：ID のパスで `pass.setScissorRect(x, y, 1, 1)` のように絞る。または描き先を2つ（色と ID）にして、毎フレームの描画で同時に描く（複数の描き先）
- **大量のモデルデータでの効きどころ**：ID のパスは全部品の頂点を通すので、毎フレーム別のパスで描くと頂点の処理が2倍になる。クリック時だけ絞って描くか、本番の描画に相乗りさせる
- **注意**：複数の描き先にすると、毎フレーム ID の分だけ書き込む量が増える。どちらが軽いかは計測して決める

### 選択ハイライトは「全部描き直し」にしない
- **何が速くなるか**：CPU 側（データの作り直しや送り直しが減る）と GPU 側
- **WebGL2 では**：マテリアルの表（uniform の配列か小さなテクスチャ）の1項目だけを書き換える。輪郭線はステンシルに選んだ物を描き、少し太らせて描いたものを、ステンシルの外側にだけ塗る
- **WebGPU では**：storage バッファのマテリアルの表のうち、選んだ部品の1項目を `writeBuffer` で書き換える。輪郭線は、選んだ物だけを別のパスで描くか、ステンシルで描く
- **大量のモデルデータでの効きどころ**：選択のたびに頂点の色を全部書き直したり、結合したジオメトリを組み直したりすると、部品が多いほど遅くなる。表の1項目なら部品数に関係なく一瞬で済む
- **注意**：輪郭線のパスは、選んだ物の数だけ描く量が増える。大量に選んだときは、色だけで表すなどの切り替えを用意する

**この節の出典**
- [WebGL 2.0 仕様（fenceSync・クエリの結果が届く時期）](https://registry.khronos.org/webgl/specs/latest/2.0/)
- [MDN WebGL2RenderingContext.fenceSync()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/fenceSync)
- [MDN WebGL2RenderingContext.getBufferSubData()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/getBufferSubData)
- [MDN GPUBuffer.mapAsync()](https://developer.mozilla.org/en-US/docs/Web/API/GPUBuffer/mapAsync)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。WebGPU でピッキングを扱う動画は見つからなかった。

### WebGL2
- [WebGL 2: Object Picking（framebuffer object technique 2）](https://www.youtube.com/watch?v=9uG0W7659lA)（Andrew Adamson・19分・2024年）：物の番号を整数のテクスチャに描いて `readPixels` で読む。さらに PBO と `fenceSync` で、画面を止めずに結果を受け取る所まで実装する。10 節の「止まらない読み出し」と重なる。

### WebGPU
- 見つからなかった

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
