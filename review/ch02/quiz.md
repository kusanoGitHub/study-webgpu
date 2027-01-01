# 第2章 描画 — 問題

4択。いちばん正しいものを1つ選ぶ。答えは「解答」に書き、採点と解説はそのあとに足す。

## 問1 パイプライン

### WebGL2 版
`gl.drawElements` を呼ぶたびに、ブラウザーとドライバーの中で起きていることとして、正しいものはどれですか。

- A. 何も確かめず、命令をそのまま GPU に送る
- B. 今のプログラム・属性・深度・ブレンドなどの組み合わせで描けるかを、描くたびに確かめる。組み合わせによっては、シェーダーが内部で作り直されることもある
- C. シェーダーのコンパイルとリンクを、毎回やり直す
- D. VAO を使っていれば、確かめる作業は1回も起きない

- 解答：
- 採点：
- 解説：

### WebGPU 版
パイプライン（`GPURenderPipeline`）について、正しいものはどれですか。

- A. 作ったあとも、`setTopology()` で形だけ変えられる
- B. 色や透明度の値が違う物ごとに、パイプラインを分けるのがよい
- C. 描画ループの中で、毎フレーム `createRenderPipeline()` を呼ぶのが普通
- D. 作ったあとは変えられない。形・頂点の読み方・深度・ブレンド・描き先の形式のどれかが違えば別のパイプラインになるので、読み込み時に作って `Map` にしまっておく

- 解答：
- 採点：
- 解説：

**参考**
- [WebGPU Fundamentals 基礎](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-fundamentals.html)
- [WebGPU Fundamentals 速度と最適化](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-optimization.html)
- [WebGL2 Fundamentals 基本](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-fundamentals.html)
- [MDN GPUDevice.createRenderPipeline()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipeline)

## 問2 番号と頂点データ

### WebGL2 版
番号のバッファを `gl.UNSIGNED_SHORT`（16ビット）で描くとき、頂点を指すのに使える番号の範囲はどれですか。

- A. 0〜65,534（最大の 65,535 は、いつも区切りの番号として扱われる）
- B. 0〜65,535 のすべて
- C. 0〜32,767
- D. 0〜255

- 解答：
- 採点：
- 解説：

### WebGPU 版
頂点データを小さくする（量子化）ことについて、正しいものはどれですか。

- A. 位置は `float32x3` のまま渡すしかない
- B. 位置は `snorm16x3` の形式で渡す
- C. 位置は部品の境界箱の中で 16 ビットの整数にし、`snorm16x4` のように4つ組にして1つ余らせる。法線は `snorm8x4` などで足りる。元の座標にはシェーダーで戻す
- D. 量子化で速くなるのは読み込みだけで、GPU の描画は速くならない

- 解答：
- 採点：
- 解説：

**参考**
- [WebGPU Fundamentals 頂点バッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-vertex-buffers.html)
- [WebGL2 Fundamentals Indexed Vertices](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-indexed-vertices.html)
- [WebGL 2.0 仕様](https://registry.khronos.org/webgl/specs/latest/2.0/)（番号の最大値が常に区切りになる決まり）

## 問3 切り替えと描く回数

### WebGL2 版
部品が数千個あるとき、設定の切り替えを減らす描き方として、正しいものはどれですか。

- A. 「VAO → テクスチャ → プログラム」の順に並べ替える
- B. 部品を読み込んだ順のまま描く
- C. 半透明の部品も含めて、全部を切り替えの少ない順に並べる
- D. 「プログラム → テクスチャ → VAO」の順に並べ、同じものが続く間は `useProgram` などを呼ばない。半透明の部品は分けて、奥から描く

- 解答：
- 採点：
- 解説：

### WebGPU 版
10万個の物を描くときのやり方として、正しいものはどれですか。

- A. 1個ずつ `setVertexBuffer` → `drawIndexed` を10万回呼ぶ。GPU は速いので問題にならない
- B. 頂点と番号を少数の大きなバッファにまとめ、`drawIndexed` の `firstIndex` と `baseVertex` で物を指す。同じジオメトリーの物はインスタンスでまとめて描く
- C. WebGPU でも `getExtension('WEBGL_multi_draw')` で複数の描画をまとめる
- D. 太い稜線は `line-list` のパイプラインで、線の太さを指定して描く

- 解答：
- 採点：
- 解説：

**参考**
- [WebGPU Fundamentals 速度と最適化](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-optimization.html)
- [WebGL2 Fundamentals Drawing Multiple Things](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-drawing-multiple-things.html)
- [MDN GPURenderPassEncoder.drawIndexed()](https://developer.mozilla.org/en-US/docs/Web/API/GPURenderPassEncoder/drawIndexed)
