# 第1章 はじめに — 問題

答えは「解答」に書く。採点と解説はそのあとに足す。

## 問1 画面を1色で塗るまで

### WebGL2 版
キャンバスを緑1色で塗るまでに呼ぶ命令を、順に挙げてください。また、あとから「今の塗る色」を知りたいとき、どうすれば分かりますか。それができる理由も答えてください。

- 解答：
- 採点：
- 解説：

### WebGPU 版
同じく緑1色で塗るまでの手順を、順に挙げてください。そのうち `await` が要るのはどこですか。また、WebGPU で「今の塗る色」を API から読み戻せないのはなぜですか。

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
`canvas.getContext('webgl2', 属性)` の属性のうち、`antialias` と `preserveDrawingBuffer` の既定値はそれぞれ何ですか。大量のモデルデータを速く描きたいとき、この2つをどうしますか。理由も答えてください。

- 解答：
- 採点：
- 解説：

### WebGPU 版
WebGPU では、アンチエイリアス（MSAA）と深度バッファは既定で付きますか。「回転中は MSAA を切り、止まったら付けて描き直す」をしたいとき、何を2組用意しますか。

- 解答：
- 採点：
- 解説：

**参考**
- wno.jp/webgl コンテキストと属性（記事予定）
- [MDN HTMLCanvasElement.getContext()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext)
- [MDN GPUCanvasContext.configure()](https://developer.mozilla.org/en-US/docs/Web/API/GPUCanvasContext/configure)

## 問3 待つ命令と、上限値

### WebGL2 版
`gl.getError()` や `gl.readPixels()` を毎フレーム呼ぶと遅くなることがあるのは、なぜですか。また、WebGL2 で上限値（たとえばテクスチャの最大の大きさ）は、どう調べますか。上げることはできますか。

- 解答：
- 採点：
- 解説：

### WebGPU 版
WebGPU では、エラーをどう受け取りますか（2通り）。また、数十万部品の行列を1つの大きなバッファに入れたいとき、装置（デバイス）を受け取る所で何をしておく必要がありますか。理由も答えてください。

- 解答：
- 採点：
- 解説：

**参考**
- [wno.jp/webgpu pushErrorScope](https://wno.jp/webgpu/error-scope)
- wno.jp/webgl getError と readPixels が遅い理由（記事予定）
- [MDN GPUDevice.pushErrorScope()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/pushErrorScope)
- [MDN GPUAdapter.requestDevice()](https://developer.mozilla.org/en-US/docs/Web/API/GPUAdapter/requestDevice)
