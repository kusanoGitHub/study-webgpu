# 第1章 はじめに — 問題

4択。いちばん正しいものを1つ選ぶ。答えは「解答」に書き、採点と解説はそのあとに足す。

**結果（2026-12-31）**：6問中5問正解。間違えたのは問1 の WebGL2 版（`clearColor` と `clear` の順番）。

## 問1 画面を1色で塗るまで

### WebGL2 版
キャンバスを緑1色で塗る手順と、あとから「今の塗る色」を知る方法について、正しいものはどれですか。

- A. `getContext('webgl2')` → `gl.clear(gl.COLOR_BUFFER_BIT)` → `gl.clearColor(0, 1, 0, 1)`。今の色は `gl.getParameter(gl.COLOR_CLEAR_VALUE)` で読める
- B. `getContext('webgl2')` → `gl.viewport(0, 0, w, h)` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。ビューポートを決めないと塗られない
- C. `getContext('webgl2')` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。今の色は `gl.getParameter(gl.COLOR_CLEAR_VALUE)` で読める。`gl` が設定を覚えているから
- D. `getContext('webgl2')` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。今の色は API から読めないので、JS 側の変数で持つ

- 解答：A
- 採点：×
- 解説：正解は **C**。A は順番が逆。`gl.clear()` は「呼んだ時点で `gl` が覚えている塗る色」で塗るので、先に `clear` を呼ぶと、既定の色（`0, 0, 0, 0`＝透明な黒）で塗られる。その後の `gl.clearColor()` は、次の `clear` から効く。読み戻しの部分（`gl.getParameter(gl.COLOR_CLEAR_VALUE)`）は A も正しい。B は誤り：`gl.clear()` はビューポートの影響を受けず、いつも描き先全体を塗る（範囲を絞れるのはシザーテスト）。D は誤り：`gl` は設定を覚えているので読み戻せる。読み戻せないのは WebGPU のほう

### WebGPU 版
キャンバスを緑1色で塗る手順について、正しいものはどれですか。

- A. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → 描画パスを `loadOp: 'clear'` と `clearValue` で始める → `queue.submit()`。`await` が要るのは最初の2つ
- B. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → `device.clearColor(0, 1, 0, 1)` → `queue.submit()`。`await` が要るのは最初の2つ
- C. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → 描画パスを `loadOp: 'clear'` と `clearValue` で始める → `queue.submit()`。`await` が要るのは `configure()` と `queue.submit()`
- D. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure({ clearValue })`。色は `configure` で一度決めれば、毎フレーム自動で塗られる

- 解答：A
- 採点：○
- 解説：B：WebGPU に `device.clearColor()` は無い。塗る色は描画パスを始めるときに `clearValue` で渡す。C：`configure()` と `queue.submit()` は同期で、`await` は要らない（submit は送るだけで、GPU の完了は待たない）。D：`configure` に塗る色は無く、毎フレーム描画パスを始めない限り塗られない。WebGPU は「今の設定」を持たないので、色は毎回その場で渡す

**参考**
- [wno.jp/webgpu 最初の三角形](https://wno.jp/webgpu/first-triangle)
- [wno.jp/webgpu loadOp / clearValue](https://wno.jp/webgpu/clear-color)
- wno.jp/webgl コンテキストと属性（記事予定）
- [MDN HTMLCanvasElement.getContext()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)
- [MDN GPUAdapter.requestDevice()](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice)

## 問2 既定で付く物と、速さ

### WebGL2 版
`getContext('webgl2', 属性)` の `antialias` と `preserveDrawingBuffer` について、正しいものはどれですか。

- A. 既定は `antialias: false`、`preserveDrawingBuffer: true`。速く描くには両方を `true` にする
- B. 既定は `antialias: true`、`preserveDrawingBuffer: false`。要らなければ `antialias` を `false` にし、`preserveDrawingBuffer` は `false` のままにする
- C. 既定は `antialias: true`、`preserveDrawingBuffer: false`。`antialias` は `gl.disable()` でいつでも切り替えられるので、回転中だけ切る
- D. 既定はどちらも `false`。どちらも描く速さには関係しない

- 解答：B
- 採点：○
- 解説：`antialias` の既定は `true` で、MSAA の分だけメモリと帯域を使う。`preserveDrawingBuffer` の既定は `false` で、`true` にすると前の絵を残すために写す手間が増え、環境によって大きく遅くなる。C：`antialias` はコンテキストを作るときにしか決められず、`gl.disable()` では切れない。途中で切り替えるなら、自前の MSAA の描き先（`renderbufferStorageMultisample`）を使う

### WebGPU 版
「回転中は MSAA を切り、止まったら付けて描き直す」をしたいとき、正しいものはどれですか。

- A. WebGPU でも MSAA と深度バッファは既定で付く。`configure({ antialias: false })` で回転中だけ切る
- B. 既定では付かない。切り替えるたびに `requestDevice()` をやり直し、装置を作り直す
- C. 既定では付かない。パイプラインは1つのまま、描画パスの `loadOp` を変えるだけで切り替えられる
- D. 既定では付かない。`multisample.count` が 4 と 1 のパイプラインと、それぞれに合う描き先のテクスチャを2組用意し、切り替える

- 解答：D
- 採点：○
- 解説：WebGPU は深度も MSAA も既定で付かず、要る物だけ自分で作る。MSAA の有無はパイプライン（`multisample.count`）と描き先のテクスチャ（`sampleCount`）の両方に入るので、2組持って切り替える。どちらも読み込み時に作っておき、毎フレームは選ぶだけにする。C：`loadOp` は描き始めに塗るかどうかの指定で、MSAA とは関係ない

**参考**
- wno.jp/webgl コンテキストと属性（記事予定）
- [MDN HTMLCanvasElement.getContext()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)
- [MDN GPUCanvasContext.configure()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCanvasContext/configure)

## 問3 待つ命令と、上限値

### WebGL2 版
`gl.getError()` や `gl.readPixels()` を毎フレーム呼ぶと遅くなることがあります。理由として正しいものはどれですか。

- A. それまでの命令が GPU 側で済むのを待つことがあり、CPU と GPU が交互に待ち合うから
- B. 戻り値の配列が大きく、毎回ガベージコレクションが起きるから
- C. 呼ぶたびに、使っているシェーダーがコンパイルし直されるから
- D. 呼ぶたびに、コンテキストが作り直されるから

- 解答：A
- 採点：○
- 解説：`gl.getError()` や `gl.readPixels()` は、答えを返すために、それまでに出した命令が GPU 側で済むのを待つことがある。毎フレーム呼ぶと、CPU が GPU を待ち、その間 GPU は次の命令を待つ、という待ち合いが起きる。WebGPU にはその場で待つ読み出しが無く、エラーは `popErrorScope()` の Promise、読み戻しは `mapAsync()` で後から受け取る

### WebGPU 版
数十万部品の行列を1つの大きなバッファに入れたいとき、正しいものはどれですか。

- A. 何もしなくてよい。WebGPU は最初から、その GPU の本当の上限まで使える
- B. `requestAdapter({ powerPreference: 'high-performance' })` にすれば、上限値も自動で最大になる
- C. 既定の上限値は控えめなので、`adapter.limits` を見て `requestDevice({ requiredLimits })` で必要な分だけ上げておく
- D. 装置を受け取ったあとで `device.limits.maxBufferSize` に大きな値を代入して上げる

- 解答：C
- 採点：○
- 解説：WebGPU の既定の上限値は、どの端末でも動く控えめな値（`maxBufferSize` 256MiB、`maxStorageBufferBindingSize` 128MiB）。`adapter.limits` でその GPU の本当の上限を見て、`requestDevice({ requiredLimits })` で宣言した分だけ使える。D：`device.limits` は読むだけで、あとから上げられない。B：`powerPreference` は GPU の選び方の希望で、上限値は変わらない。WebGL2 は上限値を `gl.getParameter(gl.MAX_TEXTURE_SIZE)` などで読むだけで、上げる手段は無い

**参考**
- [wno.jp/webgpu pushErrorScope](https://wno.jp/webgpu/error-scope)
- wno.jp/webgl getError と readPixels が遅い理由（記事予定）
- [MDN GPUDevice.pushErrorScope()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/pushErrorScope)
- [MDN GPUAdapter.requestDevice()](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice)
