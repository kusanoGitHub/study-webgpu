# 第2章 描画 — WebGPU に置き換える

対応するコード：`src/webgl2/ch02/`（01_square 〜 09_ajax-car-final）と `src/webgpu/ch02/`（06_cone は無い。03_square-vao はコメントだけ）

## 1. ひとことで言うと

WebGL2 は「バッファを作り、属性の読み方を教え、描くときに `drawElements(gl.TRIANGLES, …)` で形を指定する」。
WebGPU は「シェーダー・頂点の読み方・形（三角形か線か）・深度・ブレンド・描き先の形式を、**パイプライン**という1つの変えられない部品に先に焼き込み、描くときはそれを選ぶだけ」。
描画の速さを決める一番大きな違いが、この章で出てくる。

## 2. この章の WebGL2 の流れ

1. GLSL で頂点シェーダーとフラグメントシェーダーを書き、`compileShader` → `linkProgram` でプログラムにする
2. `gl.createBuffer()` → `gl.bufferData()` で頂点（位置）と番号（インデックス）を GPU に送る
3. `gl.getAttribLocation()` で属性の場所を聞き、`gl.vertexAttribPointer()` で「何バイトごとに、何個の float を読むか」を教える
4. VAO（`createVertexArray`）に 2〜3 の設定を覚えさせ、描くときは `bindVertexArray` で呼び戻す
5. `gl.drawElements(gl.TRIANGLES, 個数, gl.UNSIGNED_SHORT, 0)` で描く。第1引数を `gl.LINES` などに変えれば、同じデータを線でも点でも描ける
6. 後半は JSON の模型（円すい、車の 178 部品）を `fetch` で読み、部品ごとに VAO を作って順に描く

## 3. WebGPU に置き換えると

```js
const module = device.createShaderModule({ code: `
  @vertex fn vs(@location(0) pos: vec3f) -> @builtin(position) vec4f {
    return vec4f(pos, 1);
  }
  @fragment fn fs() -> @location(0) vec4f { return vec4f(1); }
` });

// 起動時に1回だけ作る。描く途中で作らない
const pipeline = device.createRenderPipeline({
  layout: 'auto',
  vertex: {
    module, entryPoint: 'vs',
    buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
  },
  fragment: { module, entryPoint: 'fs', targets: [{ format: canvasFormat }] },
  primitive: { topology: 'triangle-list', cullMode: 'none' },
});

const vbo = device.createBuffer({ size: vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
device.queue.writeBuffer(vbo, 0, vertices);

// 描く：パイプラインを選び、バッファを差し、描く
pass.setPipeline(pipeline);
pass.setVertexBuffer(0, vbo);
pass.setIndexBuffer(ibo, 'uint16');
pass.drawIndexed(indexCount);
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| GLSL ＋ `compileShader` / `linkProgram` | WGSL ＋ `createShaderModule` | 1つのモジュールに頂点用と色用の入口を両方書ける |
| `gl.createBuffer` ＋ `gl.bufferData` | `device.createBuffer({ usage })` ＋ `queue.writeBuffer` | 何に使うか（usage）を作るときに宣言する |
| `getAttribLocation` ＋ `vertexAttribPointer` | パイプラインの `vertex.buffers`（`arrayStride` と `attributes`） | 読み方は描くときではなくパイプラインに焼き込む |
| VAO（`bindVertexArray`） | 読み方 → パイプライン、バッファ → `setVertexBuffer` を毎回 | 「バッファの差し込みを覚えておく箱」は無い（近いのは第9章の render bundle） |
| `drawElements(gl.TRIANGLES / gl.LINES …)` | パイプラインの `primitive.topology` | 形を変えたいなら、別のパイプラインが要る |
| `gl.POINTS` ＋ `gl_PointSize` | `'point-list'`（大きさの指定なし、常に1ピクセル） | 大きな点は四角形2枚で自分で描く |
| `gl.lineWidth()` | なし（常に1ピクセル） | WebGL2 でも多くの環境で1より太くならない |
| `gl.LINE_LOOP` / `gl.TRIANGLE_FAN` | なし | 番号を並べ直して `line-strip` / `triangle-list` にする |
| `gl.UNSIGNED_BYTE / SHORT / INT` の番号 | `'uint16'` / `'uint32'` だけ | 8ビットの番号は無い |
| `useProgram` ＋ `enable(gl.DEPTH_TEST)` ＋ `blendFunc` … | すべてパイプラインの中 | 描く時点で変えられるのは、ビューポート・シザー・ブレンド定数・ステンシル参照値くらい |

## 4. 何が変わったか、なぜか

**(1) 「描くたびに組み合わせを確かめる」から「作るときに一度だけ確かめる」へ**
WebGL2 の `drawElements` が呼ばれると、ブラウザとドライバは「今のプログラム・今の属性・今の深度設定・今のブレンド設定…の組み合わせで描けるか」を確かめる。設定の組み合わせによっては、ドライバがシェーダーを内部で作り直すこともある。設定は描く直前まで変えられるので、確かめる作業も描くたびに起こる。
WebGPU のパイプラインは、作った後は一切変えられない。だから確かめる作業もシェーダーの変換も、作るときに1回で済む。描くときに残るのは「どのパイプラインを使うか」を選ぶことだけ。

**(2) パイプラインに焼き込まれるもの**
次のどれか1つでも違えば、別のパイプラインになる。

- シェーダー（頂点用・色用の入口）
- 頂点の読み方（`arrayStride`、属性の形式とずれ）
- 形（`topology`）、表裏の向き（`frontFace`）、裏面を捨てるか（`cullMode`）
- 深度とステンシルの設定（形式、比べ方、書くか）
- ブレンドの設定（第6章）
- 描き先の色の形式（`targets[].format`）
- MSAA のサンプル数（第9章）

**(3) 「1つの道具で何でも」から「物の種類ごとにパイプラインを持つ」へ**
WebGL2 では、同じプログラムのまま `gl.TRIANGLES` と `gl.LINES` を描く直前に切り替えられた。WebGPU では、面で描く物と線で描く物は別のパイプラインになる。実務では「不透明の面用」「半透明の面用」「線（辺）用」「選択中の強調用」のように、物の描き方ごとにパイプラインを用意し、起動時にまとめて作っておく。

## 5. 速さの観点

- **パイプラインを作るのは重い**：シェーダーの変換を含むので時間がかかる。描画ループの中で作ると、その瞬間に画面が止まる。起動時に作り、`Map` などに「設定の組み合わせ → パイプライン」でしまっておく（キャッシュ）。
- **`createRenderPipelineAsync` を使う**：同期版の `createRenderPipeline` は、変換が済むまで後の処理を待たせることがある。非同期版なら、作っている間も画面を動かし続けられる。模型を読み込みながらパイプラインを用意する、という使い方ができる。
- **描く順を並べ替える**：`setPipeline` は一般に切り替えの中で一番高くつく。同じパイプラインの物をまとめて描き、その中で同じバインドグループ（第3章）の物をまとめ、最後にバッファを差し替える。「パイプライン → バインドグループ → バッファ」の順で並べると、高い切り替えが一番少なくなる。
- **物が10万個あったら**：1個ずつ `setVertexBuffer` → `drawIndexed` を10万回呼ぶと、GPU より先に CPU（命令を録る側）が追いつかなくなる。対策は、(a) 頂点と番号を少数の大きなバッファにまとめ、`drawIndexed` の `firstIndex` と `baseVertex` で部品を指すこと、(b) 同じジオメトリーはインスタンス描画にまとめること（第5章）、(c) 形が違っても1つに結合して1回で描くこと。
- **パイプラインの数を増やしすぎない**：組み合わせ（シェーダーの種類 × 形 × ブレンド × 裏面…）をそのまま全部作ると数が膨らみ、切り替えも増える。色や透明度のような「値」はパイプラインではなくバッファで渡し、パイプラインは本当に描き方が違う物だけに分ける。

## 6. この章で扱う WebGPU 独自の機能

- **GPURenderPipeline**：上の 4 節のとおり。描画の設定のすべてを持つ、変えられない部品。`layout: 'auto'` にするとシェーダーから自動で決めてくれるが、第3章で見るように、パイプラインどうしでバインドグループを使い回せなくなる落とし穴がある。
- **頂点のバッファと番号のバッファ**：`createBuffer` の `usage` に `VERTEX` や `INDEX` と、書き込み先になるための `COPY_DST` を指定する。作った後で使い道は変えられない。
- **topology**：`point-list` / `line-list` / `line-strip` / `triangle-list` / `triangle-strip` の5つ。strip を番号のバッファで描くときは、パイプラインの `stripIndexFormat` を番号の型（`uint16` か `uint32`）と合わせる。
- **WGSL**：WebGPU のシェーダー言語。`vec3f` のように型を必ず書く。`f32` と `i32` は勝手に変換されない（`1` と `1.0` は場面によって別物）。頂点シェーダーの出力は `@builtin(position)`、属性の入力は `@location(n)` で、`n` はパイプラインの `shaderLocation` と対応する。

## 7. つまずきやすい所

- **`writeBuffer` の大きさは4バイトの倍数**：`uint16` の番号が奇数個だと 2 バイト余る。4バイトの倍数に切り上げてから書く（2024年のコードはそうしている）。
- **形を変えるにはパイプラインごと**：WebGL2 の感覚で「線に切り替える」を描画中に書こうとすると、パイプラインを作り直すコードになってしまう。最初から両方作っておく。
- **線は太くできない**：CAD の辺を太く見せたいなら、線を細長い四角形（三角形2枚）にして描く。点も同じ。
- **番号の上限**：WebGPU の `uint16` で指せる番号は 0〜65,535 まで（65,535 が区切りになるのは strip の形のときだけ）。WebGL2 では 65,535 が常に区切りとして扱われるので 0〜65,534 まで。部品をまとめて1つのバッファにするときは `uint32` にする。
- **パイプラインの描き先の形式と、実際の描き先の形式を合わせる**：`targets[].format` が `getPreferredCanvasFormat()` とずれると、描く時点でエラーになる。

## 8. 2024年のコードの見直し

- `src/webgpu/ch02/ch02_03_square-vao.html`：中身はコメントだけで、「パイプラインが VAO の代わり」と書いている。半分だけ正しい。VAO が覚えていた「読み方」はパイプラインへ、「どのバッファか」は描くたびの `setVertexBuffer` へ、と2つに分かれた。
- `src/webgpu/ch02/ch02_04_rendering-modes.html`：GUI で形を変えるたびに `setupShadersAndPipeline()` でパイプラインを作り直し、バッファも作り直してから `releaseResources()` で捨てている。5種類の形のパイプラインを起動時に作って `Map` にしまい、選ぶだけにするのが WebGPU らしい書き方。
- `src/webgpu/ch02/ch02_05_state-machine.html`：冒頭のコメントに「バッファの使用方法（usage）を取得する API は無い」とあるが、今は `GPUBuffer.size` と `GPUBuffer.usage` で読める。
- `src/webgpu/ch02/ch02_09_ajax-car-final.html`：
  - 形が `line-strip` になっている。WebGL2 版は `gl.LINES`（WebGPU の `line-list`）で、線のつながり方が違うので、同じ絵にならない。
  - 部品ごとのループの中で、毎回同じ `setBindGroup(0, uniformBindGroup)` を呼んでいる。バインドグループはパスの中で残り続けるので、ループの前に1回でよい。
  - 178 部品それぞれに頂点バッファと番号のバッファを作り、178 回差し替えて描いている。1本のバッファにまとめて `firstIndex` / `baseVertex` で指せば、差し替えが無くなる。
  - `uniformBindGroupLayout` を作っているのに使わず、`layout: 'auto'` にしている。
  - 画面の大きさが変わるたびに `configure` に `size` を渡しているが、`size` は設定項目に無い（キャンバスの `width` / `height` に自動で合う）。また `setupUniforms()` が毎回新しいバッファとバインドグループを作り、古いものを捨てていない。
  - 頂点バッファを大域変数1つに上書きしながら読み込んでいるので、終了時の `releaseResources()` は最後の部品のバッファしか消せない。
- `src/webgpu/ch02/` に `ch02_06_cone.html` が無い（WebGL2 版にはある）。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu 頂点のバッファ](https://wno.jp/webgpu/vertex-buffer)
- [wno.jp/webgpu 番号のバッファ](https://wno.jp/webgpu/index-buffer)
- [wno.jp/webgpu 頂点シェーダー](https://wno.jp/webgpu/vertex-shader)
- [wno.jp/webgpu フラグメントシェーダー](https://wno.jp/webgpu/fragment-shader)
- [wno.jp/webgpu vertex_index](https://wno.jp/webgpu/vertex-index)
- [wno.jp/webgpu topology](https://wno.jp/webgpu/primitive-topology)
- wno.jp/webgpu パイプラインの組み方とキャッシュ（記事予定）
- wno.jp/webgl VAO と vertexAttribPointer（記事予定）

**仕様・MDN**
- [WebGPU 仕様 GPURenderPipeline](https://www.w3.org/TR/webgpu/#render-pipelines)
- [WGSL 仕様](https://www.w3.org/TR/WGSL/)
- [MDN GPUDevice.createRenderPipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipeline)
- [MDN GPUDevice.createRenderPipelineAsync()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync)
- [MDN GPURenderPassEncoder.drawIndexed()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexed)
- [MDN GPUBuffer.usage](https://developer.mozilla.org/en-US/docs/Web/API/GPUBuffer/usage)
- [MDN WebGL2RenderingContext.createVertexArray()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/createVertexArray)
- [MDN WebGLRenderingContext.drawElements()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/drawElements)

## 10. 描画を速くする施策

第2章は「頂点を GPU に渡して描く」章。描画を速くする施策の多くはここに集まる。描く命令の回数を減らす、頂点データを小さくする、切り替えを減らす、の3つが軸になる。

### 同じマテリアルの部品をまとめて1つにする（ジオメトリーの結合）
- **何が速くなるか**：CPU 側（描く命令の回数と、そのたびのブラウザの検証）
- **WebGL2 では**：同じシェーダー・同じ色の部品の頂点を1本のバッファにまとめ、`drawElements` 1回で描く。部品ごとの行列は、結合するときに頂点へ掛けておく
- **WebGPU では**：同じ。1本の頂点バッファと番号のバッファにまとめ、`drawIndexed` 1回で描く
- **大量のモデルデータでの効きどころ**：数万部品が数十〜数百回の描画に減る。部品数が多いほど効く
- **注意**：結合すると部品ごとに動かす・隠す・色を変えるのが難しくなる。頂点に部品番号を持たせ、第3章の「色の表」と組み合わせると両立できる

### 頂点データを小さくする（量子化）
- **何が速くなるか**：GPU 側（頂点を読むメモリの帯域）と、読み込み（ダウンロードと GPU への転送）
- **WebGL2 では**：`vertexAttribPointer(loc, 3, gl.SHORT, true, ...)` のように、正規化された `SHORT` / `BYTE` で渡す。位置は部品の境界箱の中で 16 ビットの整数にして、シェーダーで「復元の行列」を掛けて元の座標に戻す。法線は `BYTE`（8ビット）や `INT_2_10_10_10_REV` で足りる
- **WebGPU では**：頂点の形式（format）に `'snorm16x4'`、`'snorm8x4'`、`'unorm10-10-10-2'` などを指定する
- **大量のモデルデータでの効きどころ**：位置 12 バイト＋法線 12 バイト（float32）が、位置 8 バイト＋法線 4 バイトになり、頂点のデータが半分になる
- **注意**：WebGPU には 8・16 ビットの「3つ組」の形式が無い（`snorm16x3` は無い）。4つ組にして1つ余らせる

### 大きなバッファ1本に詰めて、位置をずらして使う
- **何が速くなるか**：CPU 側（バッファの切り替えと、バッファを作る回数）
- **WebGPU では**：1本の大きなバッファに多くの部品を詰め、`setVertexBuffer(slot, buffer, offset, size)` や `drawIndexed(indexCount, instanceCount, firstIndex, baseVertex)` で範囲を指定する。`baseVertex` があるので、番号を部品ごとに付け直さなくてよい
- **WebGL2 では**：`drawElements(mode, count, type, offset)` で番号の範囲は指定できる。ただし WebGL2 の標準には `baseVertex` が無いので、番号を詰めるときに足し込んでおくか、部品ごとに VAO（頂点の読み方）を分ける
- **大量のモデルデータでの効きどころ**：小さなバッファを数万本作ると、作る手間とメモリの無駄が大きい。数本の大きなバッファにまとめると管理も軽い
- **注意**：バッファ1本の大きさには上限がある（第1章の上限値）

### 番号付きで描き、頂点の並びを整える
- **何が速くなるか**：GPU 側（頂点シェーダーの実行回数）とメモリ
- **WebGL2 では**：`drawElements` で、同じ頂点を番号で使い回す。頂点が 65,535 個以内（番号 0〜65,534）なら番号を `UNSIGNED_SHORT`（2バイト）にする（WebGL2 では最大の番号 65,535 が常に区切りの番号として扱われるので、使えるのは 0〜65,534）
- **WebGPU では**：`setIndexBuffer(buffer, 'uint16')` と `drawIndexed`。同じく `'uint16'` で足りるならそちらにする
- **大量のモデルデータでの効きどころ**：GPU は直前に処理した頂点の結果を少し覚えていて、同じ番号が近くに出てくると計算を省ける。三角形の並びを整える（meshoptimizer などの道具で）と、この効きが良くなる
- **注意**：並びを整えるのは読み込み時やデータ変換時に1回だけ行う

### パイプラインは先に作って使い回す
- **何が速くなるか**：CPU 側（シェーダーの組み立て待ちで画面が止まるのを防ぐ）
- **WebGPU では**：パイプラインは作るのが重いので、起動時や読み込み時に作り、毎フレーム作らない。物の種類（不透明・半透明・稜線・選択ハイライトなど）ごとに複数持ち、描くときに選ぶ。`createRenderPipelineAsync` を使うと、組み立てが終わるまで待たずに他の処理を進められる
- **WebGL2 では**：`linkProgram` の直後に `getProgramParameter(program, gl.LINK_STATUS)` を読むと、組み立てが終わるまで止まる。`KHR_parallel_shader_compile` 拡張があれば、`getProgramParameter(program, ext.COMPLETION_STATUS_KHR)` で「終わったか」を止まらずに確かめられる
- **大量のモデルデータでの効きどころ**：表示の種類が多い（断面・透過・ハイライト・稜線）ほどパイプラインも増える。最初に全部作っておけば、操作中に止まらない
- **注意**：組み合わせを全部作ると数が爆発する。実際に使う組み合わせだけを作り、作ったものはキーで引ける表に入れて使い回す

### 切り替えの少ない順に並べて描く
- **何が速くなるか**：CPU 側（設定の切り替えの回数）
- **WebGPU では**：描く物を「パイプライン → バインドグループ → 頂点バッファ」の順で並べ替え、同じものが続く間は `setPipeline` などを呼ばない
- **WebGL2 では**：「シェーダー（program）→ テクスチャ → VAO」の順で並べ、同じものが続く間は `useProgram` などを呼ばない
- **大量のモデルデータでの効きどころ**：数千回の描画でも、切り替えが数回で済むようになる。パイプラインの切り替えが一般に一番重いので、一番外側で並べる
- **注意**：半透明の物は正しく見せるために奥から描く必要があり、この並べ替えとはぶつかる。不透明と半透明を分けて、不透明側だけを切り替えの順で並べる

### 稜線をまとめて描き、太い線は四角形で描く
- **何が速くなるか**：CPU 側（稜線の描画回数）。太線を正しく出すための施策でもある
- **WebGL2 では**：`gl.lineWidth` は多くの環境で 1 しか効かない（`ALIASED_LINE_WIDTH_RANGE` が [1, 1] のことが多い）。稜線は全部品分を1本の線のバッファにまとめて `LINES` で1回で描く。太くしたいときは、線分ごとに細長い四角形（三角形2つ）を作って描く
- **WebGPU では**：`'line-list'` は常に 1 ピクセルで、太さを指定する手段が無い。太線は四角形にする。線分1本を1インスタンスにして、頂点シェーダーで画面上の幅に広げる書き方がよく使われる
- **大量のモデルデータでの効きどころ**：稜線は面より本数が多くなりがち。部品ごとに描くと描画の回数が倍になるので、まとめて1回にする
- **注意**：面と線が同じ深さで重なると線がちらつく。面の側を少し奥へずらす（WebGL2 は `gl.polygonOffset`、WebGPU は面のパイプラインの `depthBias`）。WebGPU では線や点のパイプラインに `depthBias` を付けられない（0 でなければならない）ので、ずらすのは面のほう

### 複数の描画を1回の呼び出しにまとめる（WebGL2 の拡張）
- **何が速くなるか**：CPU 側（JS からの呼び出し回数と、そのたびの検証）
- **WebGL2 では**：`WEBGL_multi_draw` 拡張の `multiDrawElementsWEBGL(mode, counts, countsOffset, type, offsets, offsetsOffset, drawcount)` で、範囲の違う描画を1回で出せる。シェーダーでは `gl_DrawID` で「何番目の描画か」が分かるので、部品ごとの行列や色を引ける（使うには頂点シェーダーに `#extension GL_ANGLE_multi_draw : require` を書く）
- **WebGPU では**：標準の機能には同じものが無い。代わりに、インスタンス描画（第5章）や、計算シェーダーで描く物を決めて `drawIndexedIndirect` で描く形（第10章）を使う
- **大量のモデルデータでの効きどころ**：結合しにくい（部品ごとに表示・非表示を切り替えたい）場合でも、呼び出しの回数を減らせる
- **注意**：拡張なので、使えない環境もある。`getExtension` の結果を確かめて、無ければ普通の `drawElements` に戻す

**この節の出典**
- [Khronos WEBGL_multi_draw](https://registry.khronos.org/webgl/extensions/WEBGL_multi_draw/)
- [Khronos KHR_parallel_shader_compile](https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/)
- [WebGL 2.0 仕様](https://registry.khronos.org/webgl/specs/latest/2.0/)（番号の最大値が常に区切りになる決まり）
- [WebGPU 仕様](https://www.w3.org/TR/webgpu/)（頂点の形式の一覧、線と点のパイプラインでは `depthBias` が 0）

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Vertex Array Objects](https://www.youtube.com/watch?v=R2Y6vb3z_Hw)（Andrew Adamson・11分・2022年）：VAO が何を覚えているか、使う関数は5つだけ、という説明。

### WebGPU
- [The Rendering Pipeline – WebGPU Triangle Tutorial 6](https://www.youtube.com/watch?v=ynC-EaL3bp8)（Carmen's Graphics Blog・9分・2023年）：`createRenderPipeline` に渡す項目（layout・vertex・fragment・primitive）を1つずつ説明する。
- [WebGPU (52): Create Different Objects using Different Pipelines](https://www.youtube.com/watch?v=1p1Ba2wXOvw)（Dr. Xu・14分・2022年）：立方体用と球用に、パイプラインとバインドグループを2組作り、1つのレンダーパスで順に描く。入口向けで、種類が増えたときの並べ方の話は無い。2022年の動画なので、シェーダーの書き方が今と違う所がありうる。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）

### 「ラスタライゼーションエンジン」とはどういう意味か（2026-12-31）

「三角形（と点・線）を、画面のピクセルに塗り分けるだけの装置」という意味。3D のことは何も知らない。

- **ラスタライズ**：「この三角形は、どのピクセルを覆うか」を決めること。ラスター＝ピクセルの格子
- **WebGL がしてくれること**：頂点シェーダーが出した座標（クリップ空間。画面の中が −1〜1 の範囲）で三角形を組み、覆うピクセルを決め、頂点の値をピクセルごとに補間して、フラグメントシェーダーに渡す。その後、深度テストとブレンドをして描き先に書く
- **WebGL がしてくれないこと**：カメラ、ライト、3D の物、行列。どれも自分でシェーダーと JS に書く。本の第3章（ライト）・第4章（カメラ）がそれに当たる
- **流れ**：頂点シェーダー → 三角形を組む → ラスタライズ（覆うピクセルを決め、値を補間）→ フラグメントシェーダー → 深度テスト・ブレンド → 描き先
- **ほかの描き方との違い**：レイトレーシングは、ピクセルから光線を飛ばして当たる物を探す。ラスタライズは逆に、三角形からピクセルを決める。三角形が多くても速いので、リアルタイムの描画はほぼラスタライズ

**WebGL2**
- 上の流れがそのまま `gl.drawArrays` / `gl.drawElements` の中で起きる。シェーダーは2つ（頂点・フラグメント）だけで、ほかは決まった処理を設定で切り替える（`gl.enable(gl.DEPTH_TEST)`、`gl.blendFunc` など）

**WebGPU**
- 描画パイプライン（`createRenderPipeline`）が同じラスタライズの流れ。`primitive`（三角形か線か、裏面を描くか）、`depthStencil`、`fragment.targets[].blend` で設定する
- それに加えて、ラスタライズを通らない**計算パイプライン**（`createComputePipeline`）がある。ピクセルではなく、ただの配列を GPU で計算する。見える物を絞る計算（カリング）などに使える
- WebGPU の標準には、レイトレーシング専用の機能は無い

**速さとの関係**
- **ピクセルの数で重くなる**：フラグメントシェーダーは、三角形が覆うピクセルの数だけ動く。解像度を上げる、重なった物を何度も塗る（オーバードロー）と重くなる。不透明な物を手前から描くと、深度テストで奥のピクセルを捨てられる
- **小さすぎる三角形も重い**：GPU はピクセルを 2×2 のまとまりで塗るので、1ピクセルより小さい三角形が大量にあると、塗らないピクセルの分まで計算が無駄になる。遠くの部品は粗いジオメトリーに替える（LOD）と効く

