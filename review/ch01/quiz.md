# 第1章 はじめに — 問題

4択。いちばん正しいものを1つ選ぶ。答えは「解答」に書き、採点と解説はそのあとに足す。

## 問1 画面を1色で塗るまで

### WebGL2 版
キャンバスを緑1色で塗る手順と、あとから「今の塗る色」を知る方法について、正しいものはどれですか。

- A. `getContext('webgl2')` → `gl.clear(gl.COLOR_BUFFER_BIT)` → `gl.clearColor(0, 1, 0, 1)`。今の色は `gl.getParameter(gl.COLOR_CLEAR_VALUE)` で読める
- B. `getContext('webgl2')` → `gl.viewport(0, 0, w, h)` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。ビューポートを決めないと塗られない
- C. `getContext('webgl2')` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。今の色は `gl.getParameter(gl.COLOR_CLEAR_VALUE)` で読める。`gl` が設定を覚えているから
- D. `getContext('webgl2')` → `gl.clearColor(0, 1, 0, 1)` → `gl.clear(gl.COLOR_BUFFER_BIT)`。今の色は API から読めないので、JS 側の変数で持つ

- 解答：
- 採点：
- 解説：

### WebGPU 版
キャンバスを緑1色で塗る手順について、正しいものはどれですか。

- A. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → 描画パスを `loadOp: 'clear'` と `clearValue` で始める → `queue.submit()`。`await` が要るのは最初の2つ
- B. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → `device.clearColor(0, 1, 0, 1)` → `queue.submit()`。`await` が要るのは最初の2つ
- C. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure()` → 描画パスを `loadOp: 'clear'` と `clearValue` で始める → `queue.submit()`。`await` が要るのは `configure()` と `queue.submit()`
- D. `requestAdapter()` → `requestDevice()` → `getContext('webgpu')` → `configure({ clearValue })`。色は `configure` で一度決めれば、毎フレーム自動で塗られる

- 解答：
- 採点：
- 解説：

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

- 解答：
- 採点：
- 解説：

### WebGPU 版
「回転中は MSAA を切り、止まったら付けて描き直す」をしたいとき、正しいものはどれですか。

- A. WebGPU でも MSAA と深度バッファは既定で付く。`configure({ antialias: false })` で回転中だけ切る
- B. 既定では付かない。切り替えるたびに `requestDevice()` をやり直し、装置を作り直す
- C. 既定では付かない。パイプラインは1つのまま、描画パスの `loadOp` を変えるだけで切り替えられる
- D. 既定では付かない。`multisample.count` が 4 と 1 のパイプラインと、それぞれに合う描き先のテクスチャを2組用意し、切り替える

- 解答：
- 採点：
- 解説：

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

- 解答：
- 採点：
- 解説：

### WebGPU 版
数十万部品の行列を1つの大きなバッファに入れたいとき、正しいものはどれですか。

- A. 何もしなくてよい。WebGPU は最初から、その GPU の本当の上限まで使える
- B. `requestAdapter({ powerPreference: 'high-performance' })` にすれば、上限値も自動で最大になる
- C. 既定の上限値は控えめなので、`adapter.limits` を見て `requestDevice({ requiredLimits })` で必要な分だけ上げておく
- D. 装置を受け取ったあとで `device.limits.maxBufferSize` に大きな値を代入して上げる

- 解答：
- 採点：
- 解説：

**参考**
- [wno.jp/webgpu pushErrorScope](https://wno.jp/webgpu/error-scope)
- wno.jp/webgl getError と readPixels が遅い理由（記事予定）
- [MDN GPUDevice.pushErrorScope()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/pushErrorScope)
- [MDN GPUAdapter.requestDevice()](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice)
