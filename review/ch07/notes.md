# 第7章 テクスチャ — WebGPU に置き換える

対応するコード：`src/webgl2/ch07/`（01_textured-cube 〜 08_cubemap-final）と `src/webgpu/ch07/7_1`・`7_2`・`7_3`・`7_4`・`7_6`・`7_8`

## 1. ひとことで言うと

WebGL2 のテクスチャは「絵」と「読み方（拡大・縮小のしかた、端の扱い）」が1つの入れ物にまとまっていて、`gl.activeTexture` で番号の付いた差し込み口に挿して使う。
WebGPU では「絵（テクスチャ）」と「読み方（サンプラー）」が別々の物になり、どちらもバインドグループに入れてシェーダーに渡す。縮小用の絵（ミップマップ）の自動作成は無く、自分で作る。

## 2. この章の WebGL2 の流れ

1. `gl.createTexture()` → `gl.bindTexture` → `gl.texImage2D` で画像を GPU に送る
2. その前に `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)` で画像を上下反転して送る
3. `gl.texParameteri` で拡大・縮小のしかた（`NEAREST` / `LINEAR` / `…_MIPMAP_…`）と端の扱い（`REPEAT` / `CLAMP_TO_EDGE` / `MIRRORED_REPEAT`）を決める
4. `gl.generateMipmap` で縮小用の絵を自動で作る
5. 描くとき：`gl.activeTexture(gl.TEXTURE0)` → `gl.bindTexture` → `gl.uniform1i(program.uSampler, 0)`。2枚使うなら `TEXTURE1` と `uSampler2` に1
6. キューブテクスチャ：`gl.TEXTURE_CUBE_MAP` に6面（`POSITIVE_X` 〜 `NEGATIVE_Z`）を送り、シェーダーでは向き（ベクトル）で読む

## 3. WebGPU に置き換えると

```js
const bitmap = await createImageBitmap(img);
const texture = device.createTexture({
  size: [bitmap.width, bitmap.height],
  format: 'rgba8unorm',
  mipLevelCount: Math.floor(Math.log2(Math.max(bitmap.width, bitmap.height))) + 1,
  usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
});
device.queue.copyExternalImageToTexture(
  { source: bitmap, flipY: true },      // WebGL の UNPACK_FLIP_Y に当たるのはここ
  { texture },
  [bitmap.width, bitmap.height],
);
generateMipmaps(texture);                // 自分で作る（縮小パスを mip の数だけ回す）

const sampler = device.createSampler({   // 読み方は別の物
  magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
  addressModeU: 'repeat', addressModeV: 'repeat',
});

const bindGroup = device.createBindGroup({
  layout,
  entries: [
    { binding: 1, resource: sampler },
    { binding: 2, resource: texture.createView() },
  ],
});
```

```wgsl
@group(0) @binding(1) var mySampler: sampler;
@group(0) @binding(2) var myTexture: texture_2d<f32>;
... textureSample(myTexture, mySampler, uv) ...
```

| WebGL2 | WebGPU | メモ |
|---|---|---|
| `gl.createTexture` ＋ `gl.texImage2D` | `device.createTexture` ＋ `queue.copyExternalImageToTexture` | 大きさ・形式・mip の数・使い道を最初に決める |
| `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)` | `copyExternalImageToTexture` の `source` に `flipY: true` | 全体の設定ではなく、コピーごとの指定。`writeTexture` には無い |
| `gl.texParameteri(… MAG_FILTER / MIN_FILTER …)` | `createSampler({ magFilter, minFilter, mipmapFilter })` | 読み方は別の物（WebGL2 にもサンプラーオブジェクトはあるが、本では使っていない） |
| `gl.texParameteri(… WRAP_S / WRAP_T …)` | `addressModeU / addressModeV`：`'repeat' / 'clamp-to-edge' / 'mirror-repeat'` | |
| `gl.generateMipmap` | なし | 縮小パスを自分で書くか、計算シェーダーで作る |
| `gl.activeTexture` ＋ `gl.uniform1i(uSampler, 0)` | バインドグループに `sampler` と `textureView` を入れる | 番号の差し込み口が無い |
| `sampler2D` / `texture()` | `texture_2d<f32>` ＋ `sampler` / `textureSample()` | GLSL は1つの変数、WGSL は2つに分かれる |
| `gl.TEXTURE_CUBE_MAP` ＋ 6面の `texImage2D` | 6層の `2d` テクスチャ ＋ `createView({ dimension: 'cube' })`、WGSL は `texture_cube<f32>` | 層の番号（0〜5）が +X, −X, +Y, −Y, +Z, −Z の順 |
| 拡張 `EXT_texture_filter_anisotropic` | `createSampler({ maxAnisotropy })` | 3つのフィルタが全部 `'linear'` のときだけ使える |

## 4. 何が変わったか、なぜか

**(1) 絵と読み方を分けた**
WebGL2 の本の例は、拡大・縮小のしかたをテクスチャ自身に設定する。同じ絵を「くっきり」と「なめらか」の2通りで読みたいと、絵を2枚持つか、描くたびに設定を書き換えることになる。
WebGPU はサンプラーを別に作るので、1枚の絵を複数の読み方で使える。逆に、読み方の物は少数（たとえば「なめらか・繰り返し」「なめらか・端で止める」「くっきり」の数個）をアプリ全体で使い回せる。

**(2) 差し込み口の番号をやめた**
WebGL2 は `TEXTURE0`、`TEXTURE1` … という全体で共有の差し込み口に挿し、シェーダーの変数に番号を教える。どこかで挿し替えたまま戻し忘れると、別の物に違う絵が貼られる。
WebGPU は、テクスチャとサンプラーをバインドグループに入れて丸ごと渡す。バインドグループは作ったら変わらないので、描くときは `setBindGroup` で選ぶだけになる。

**(3) 決められることは最初に決める**
WebGPU のテクスチャは、作るときに大きさ・形式・mip の数・使い道（`usage`）を決め、あとから変えられない。ブラウザが作るときに一度だけ確かめれば済む。mip を自分で作るために縮小パスで描くなら、`usage` に `RENDER_ATTACHMENT` が要る、といった具合に、使い方も前もって宣言する。

## 5. 速さの観点

- **テクスチャの違いは描画命令を分ける**：物ごとに貼る絵が違うと、物ごとにバインドグループが変わり、まとめて描けない（第5章のインスタンス描画が使えない）。対策は2つ。
  - **テクスチャアトラス**：複数の絵を1枚の大きな絵に並べ、物ごとに「どの区画を使うか（UV のずらしと倍率）」を渡す。UV は `offset + uv * scale` に付け替える。
  - **テクスチャ配列**：同じ大きさの絵を層として重ねた1枚（WGSL の `texture_2d_array<f32>`、WebGL2 の `TEXTURE_2D_ARRAY`）。物ごとに層の番号を渡す。区画のにじみが起きず、mip も層ごとに正しく作れるので、絵の大きさが揃うならこちらが扱いやすい。
- **アトラスの注意**：
  - **にじみ**：なめらかに読む（linear）と、区画の境目で隣の絵の色が混ざる。小さく表示されて縮小用の絵（mip）が使われると、混ざる幅がさらに広がる。区画の周りに余白を取り、端の色を外側に引き伸ばしておく。
  - **繰り返しが使えない**：`addressMode: 'repeat'` は絵全体に効くので、区画の中だけで繰り返すには、シェーダーで `fract()` を使って自分で折り返す。
  - **大きさの上限**：1枚の大きさには上限がある（WebGPU の既定は1辺 8192 ピクセル。端末の本当の上限は `adapter.limits` で確かめる）。
- **mip は速さにも効く**：縮小して表示するときに大きな絵をそのまま読むと、読む場所が飛び飛びになり、GPU のキャッシュが効かず遅くなる。ちらつきも出る。mip を作っておくと、見た目と速さの両方が良くなる。
- **作り直さない**：サンプラーを変えたいだけなら、新しいサンプラーとバインドグループを作ればよく、絵を読み込み直す必要はない。よく使う読み方は最初に全部作っておく。
- **画像の読み込みは止めない**：`createImageBitmap` は画像の展開をメインの処理から外して行える。大量の絵を読むときは、描画ループを止めないように使う。

## 6. この章で扱う WebGPU 独自の機能

- **テクスチャとサンプラーの分離**：上の通り。
- **`copyExternalImageToTexture`**：`ImageBitmap`・`<canvas>`・`<video>` の1コマなどを、そのままテクスチャにコピーする。`flipY` や、アルファを掛け合わせた形で送る指定（`premultipliedAlpha`）もここで行う。
- **ミップマップを自分で作る**：mip を1段ずつ、ひとつ大きい段を読んで縮小して描く（描画パスを mip の数だけ回す）。計算シェーダーで作る方法もある。
- **テクスチャビュー**：`texture.createView({ baseMipLevel, mipLevelCount, baseArrayLayer, dimension })` で、テクスチャの一部や別の見え方（6層を `cube` として見る、など）を作る。バインドグループに入れるのはビュー。
- **キューブテクスチャ**：6層の2Dテクスチャを `dimension: 'cube'` のビューで見せる。

## 7. つまずきやすい所

- **上下の向き**：WebGL2 では画像を上下反転して送るのが慣習（GL 系では UV の v=0 を絵の下端とする考え方のため）。WebGPU にはこの全体の設定が無い。モデルの UV が GL 系の向きで作られているなら、`flipY: true` でコピーするか、シェーダーで `v` を `1 - v` にする。glTF の UV は左上が原点で、WebGPU の向きと合う。
- **`textureSample` はピクセルごとに分かれる条件分岐の中で使えない**：WGSL では、`textureSample` は「全員が同じ道を通る」場所でしか呼べない（mip を選ぶのに隣のピクセルとの差を使うため）。ピクセルごとに結果が変わる条件（読んだ色や補間された値など）の `if` の中で呼ぶと、シェーダーの作成でエラーになる。uniform の値だけで決まる条件なら呼べる。分岐の前に読んでおくか、mip の段を指定する `textureSampleLevel` を使う。
- **mip の数を指定しないと mip は無い**：`mipLevelCount` の既定は1。`mipmapFilter` を指定しても、mip が無ければ縮小時に粗くなる。
- **縮小パスのサンプラーは固定する**：mip を作るときは `linear` のサンプラーで縮小する。見た目の切り替え用のサンプラー（`nearest` かもしれない）を流用すると、mip の質がその設定に引きずられる。
- **`usage` の付け忘れ**：`copyExternalImageToTexture` の行き先には `COPY_DST` と `RENDER_ATTACHMENT` が要る。縮小パスで描くにも `RENDER_ATTACHMENT` が要る。
- **キューブの面の向き**：キューブテクスチャの面の並びと向きには決まりがあり、2Dの絵と同じ感覚で上下を決めると、一部の面だけ逆さまになる。面ごとに反転を足す前に、元の絵の向きの決まりを確かめる。

## 8. 2024年のコードの見直し

- **7_3 はフィルタを変えるたびに全部作り直す**：`src/webgpu/ch07/7_3/ch07_03_texture-filters.html` の UI は、どのフィルタを変えても `loadTexture()` を呼び、画像の読み込み・テクスチャの作成・mip の作成（シェーダーとパイプラインの作成を含む）をやり直している。変えたいのはサンプラーだけなので、サンプラーとバインドグループを作り直せば足りる。
- **7_3 の mip を、表示用のサンプラーで作っている**：`generateMipmaps` の縮小パスが、UI で選んだ `sampler`（`nearest` のこともある）をそのまま使っている。mip 作成専用の `linear` サンプラーを使う。
- **上下反転をしていない**：WebGL2 版はどのファイルも `UNPACK_FLIP_Y_WEBGL` を `true` にしているが、WebGPU 版には `flipY` も `1 - v` も無い（`src/webgpu` 全体で `flipY` は0件）。同じモデルと UV を使っているので、絵が上下逆に貼られている可能性がある。WebGL2 版と並べて確かめ、必要なら `flipY: true` を付ける。
- **7_8 のキューブは3面だけ canvas で反転している**：`negative-z`・`negative-x`・`positive-x` の3枚だけ、2D の canvas に描き直して上下反転している。見た目合わせの手当てで、なぜその3面なのかの根拠が無い。キューブの面の向きの決まりに合わせて整理し、反転が要るなら `copyExternalImageToTexture` の `flipY` を使う（canvas を経由しない）。
- **7_8 はサンプラーを2つ作っているが、中身が同じ**：`loadCubemapTexture` と `loadTexture` がそれぞれ同じ設定のサンプラーを作っている。1つを共有すればよい。
- **パイプラインの名前**：7_3・7_4・7_6・7_8 の通常の描画パイプラインのラベルが `"Triangle mipmapPipeline"` になっている。エラーの文にはラベルが出るので、正しい名前にしておくと調べやすい。
- **使っていないファイル**：`src/webgpu/common/js/Texture.js` は WebGL の書き方（`gl.createTexture`）のまま残っていて、WebGPU 版の章からは読み込まれていない（読み込んでいるのは、WebGL のまま置かれた `src/webgpu/ch01/ch01_04_showroom.html` だけ）。
- **欠番**：WebGL2 版の 7_5（multi-texture）と 7_7（cubemap）に当たるファイルが、WebGPU 版に無い。どちらも final 版（7_6・7_8）はある。

## 9. 出典と関連記事

**wno.jp**
- [wno.jp/webgpu テクスチャとサンプラー](https://wno.jp/webgpu/texture-sampler)
- [wno.jp/webgpu copyExternalImageToTexture](https://wno.jp/webgpu/copy-external-image)
- [wno.jp/webgpu ミップマップ](https://wno.jp/webgpu/mipmaps)
- [wno.jp/webgpu キューブテクスチャ](https://wno.jp/webgpu/skybox)
- wno.jp/webgl テクスチャの上下反転（UNPACK_FLIP_Y_WEBGL）（記事予定）
- wno.jp/webgl テクスチャアトラスとテクスチャ配列（記事予定）

**仕様・MDN**
- [WebGPU 仕様](https://www.w3.org/TR/webgpu/)
- [WGSL 仕様](https://www.w3.org/TR/WGSL/)（textureSample と uniformity）
- [MDN GPUDevice.createTexture()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createTexture)
- [MDN GPUQueue.copyExternalImageToTexture()](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/copyExternalImageToTexture)
- [MDN GPUDevice.createSampler()](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createSampler)
- [MDN GPUTexture.createView()](https://developer.mozilla.org/en-US/docs/Web/API/GPUTexture/createView)
- [MDN WebGLRenderingContext.pixelStorei()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei)
- [MDN WebGLRenderingContext.generateMipmap()](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/generateMipmap)
- [MDN WebGL2RenderingContext.createSampler()](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/createSampler)

## 10. 描画を速くする施策

テクスチャは「切り替え」と「メモリの読み込み量」の両方で速さに効く。大量のモデルデータはテクスチャが少なく色の違いが主なので、ここではテクスチャを速く扱う方法と、そもそもテクスチャに頼らずに部品をまとめる方法を並べる。

### テクスチャをまとめて、切り替えを減らす
- **何が速くなるか**：CPU 側。テクスチャ（WebGPU ではバインドグループ）を差し替える回数が減り、別々のテクスチャを使う物を1回の描画にまとめられる
- **WebGL2 では**：1枚に並べて貼るアトラス、または `gl.TEXTURE_2D_ARRAY`（層を重ねたテクスチャ）。シェーダーでは層の番号で引く
- **WebGPU では**：`size.depthOrArrayLayers` に層の数を入れて作り、ビューを `dimension: '2d-array'` にする。WGSL では `texture_2d_array<f32>` と `textureSample(t, s, uv, layer)`。層の数の既定の上限は 256（`maxTextureArrayLayers`）
- **大量のモデルデータでの効きどころ**：部品ごとの表面の模様やロゴなど、小さいテクスチャが多いときに、バインドグループ1つにまとめられる
- **注意**：アトラスは隣の絵がにじむので、余白を取り、UV を付け替える必要がある。配列テクスチャは全層が同じ大きさ・同じ形式でなければならない

### 圧縮テクスチャ
- **何が速くなるか**：GPU 側のメモリの帯域と、読み込み（転送量・メモリ量）。圧縮されたまま GPU のメモリに置き、読むときに GPU の専用の回路が展開するので、シェーダー側の手間は増えない
- **WebGL2 では**：拡張 `WEBGL_compressed_texture_s3tc`（主にパソコン）、`WEBGL_compressed_texture_etc`、`WEBGL_compressed_texture_astc`（主にスマートフォン）。どれが使えるかは端末で違う
- **WebGPU では**：機能 `'texture-compression-bc'`、`'texture-compression-etc2'`、`'texture-compression-astc'`。アダプターが持つものを `requestDevice({ requiredFeatures })` で頼む
- **大量のモデルデータでの効きどころ**：テクスチャが多い場面（現場写真を貼った表示など）で、メモリが足りずに落ちるのを防ぐ
- **注意**：端末ごとに使える形式が違うので、KTX2 の Basis Universal 形式で1つ用意し、読み込むときに端末に合う形式へ変換するのが一般的

### ミップマップは速さのためでもある
- **何が速くなるか**：GPU 側のメモリの帯域。遠くの小さく写る物で、大きな元の絵を飛び飛びに読まずに済む
- **WebGL2 では**：`gl.generateMipmap()` と、縮小のフィルタ `LINEAR_MIPMAP_LINEAR`
- **WebGPU では**：自動生成は無い。`mipLevelCount` を付けて作り、縮小パスか計算シェーダーで各段を自分で作る
- **大量のモデルデータでの効きどころ**：全体を引きで見る時間が長いので、遠くの部品のテクスチャ読み込みが軽くなる
- **注意**：メモリは元の約 4/3 倍になる

### テクスチャではなく「マテリアルの表」にして部品を結合する
- **何が速くなるか**：CPU 側。描画の命令の回数が大きく減る
- **WebGL2 では**：部品の頂点にマテリアルの番号を持たせ、色の表を uniform の配列か、小さなテクスチャ（1ピクセル＝1マテリアル）に入れて番号で引く
- **WebGPU では**：色の表を storage バッファに入れ、頂点のマテリアル番号（またはインスタンス番号）で引く
- **大量のモデルデータでの効きどころ**：色が違うだけの部品は、ジオメトリを結合して1回の描画にできる。色を変えるときは表の1項目を書き換えるだけで済む
- **注意**：結合すると部品単位で隠す・動かすのが難しくなる。部品の番号から表を引いて「表示しない」を表すなど、結合後も部品を区別できる作りにしておく

**この節の出典**
- [WebGPU 仕様：上限値の表（maxTextureArrayLayers）と機能の一覧](https://www.w3.org/TR/webgpu/)
- [MDN WEBGL_compressed_texture_s3tc](https://developer.mozilla.org/en-US/docs/Web/API/WEBGL_compressed_texture_s3tc)
- [Khronos：KTX と Basis Universal](https://www.khronos.org/ktx/)

## 11. 動画

すべて英語（字幕も英語）。チャプター名と字幕の抜粋で中身を確かめて選んだ（2026-12-31）。

### WebGL2
- [WebGL 2: Mipmaps](https://www.youtube.com/watch?v=ocGDNM0AL3c)（Andrew Adamson・11分・2022年）：ミップマップが何を解決するか、作り方、縮小時のフィルターの選び方。

### WebGPU
- [WebGPU for Beginners 08: Textures](https://www.youtube.com/watch?v=QubvRWJHTCA)（GetIntoGameDev）：画像を `createImageBitmap` で読み、`copyExternalImageToTexture` でテクスチャへ写し、ビューとサンプラーをバインドグループに入れて、シェーダーで `textureSample` する。

---

## 質問への答え

（章を読みながら出た質問と答えを、ここに足していく）
