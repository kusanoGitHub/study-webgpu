# 第2章 描画 — 質問への答え

章を読みながら出た質問と、その答え。教本（[notes.md](notes.md)）の続き。新しい質問は末尾に足す。

## 「ラスタライゼーションエンジン」とはどういう意味か（2026-12-31）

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

## WebGPU では VAO でパイプラインを組むのか（2026-12-31）

組まない。WebGPU に VAO は無い。VAO が覚えていたことは、2か所に分かれる。

| VAO が覚えていたこと | WebGPU では | いつ決まるか |
|---|---|---|
| 頂点の並び（どの属性が、どの形式で、何バイト目にあるか。`gl.vertexAttribPointer`・`gl.enableVertexAttribArray`・`gl.vertexAttribDivisor`） | パイプラインの `vertex.buffers`（`arrayStride`・`stepMode`・`attributes` の `format`・`offset`・`shaderLocation`） | パイプラインを作るとき（読み込み時） |
| どのバッファーを使うか（`gl.bindBuffer` した頂点バッファーと番号バッファー） | 描画パスの `pass.setVertexBuffer(slot, buffer, offset)` と `pass.setIndexBuffer(buffer, format)` | 描くとき（毎フレーム） |

- **VAO が速い理由**：VAO が無いと、物を1個描くたびに `gl.bindBuffer`・`gl.vertexAttribPointer`・`gl.enableVertexAttribArray` を属性の数だけ呼び直す。呼ぶたびにブラウザーが中身を確かめる。VAO はその設定をまとめて覚えておき、`gl.bindVertexArray` の1回で切り替える
- **WebGPU が速い理由**：頂点の並びは、パイプラインを作るときに1回だけ確かめる。描くときは `setVertexBuffer` でバッファーを差し替えるだけで、並びの確かめ直しが要らない。VAO がしていたことを、API の作りで最初から済ませている
- **数え方の違い**：VAO は「ジオメトリー1個に1つ」。パイプラインは「頂点の並び × マテリアル × 描き方の組み合わせに1つ」。頂点の並びが同じなら、ジオメトリーが100個あってもパイプラインは1つで、`setVertexBuffer` で差し替えて描く。ジオメトリーごとにパイプラインを作るのは誤り（作る時間も切り替えも増える）

**さらに速くする**
- **大きなバッファー1本に詰める**：全部のジオメトリーを1本の頂点バッファーに入れ、`setVertexBuffer` は1回だけ。どのジオメトリーかは `drawIndexed` の `firstIndex`・`baseVertex` で指す（第2章の施策「大きなバッファ1本に詰めて、位置をずらして使う」）
- **`GPURenderBundle`**：`setPipeline`・`setVertexBuffer`・`drawIndexed` の並びを記録しておき、毎フレーム `pass.executeBundles()` で流す
- **頂点を自分で読む（vertex pulling）**：頂点バッファーを使わず、ストレージバッファーに頂点を入れ、頂点シェーダーが番号（`@builtin(vertex_index)`）で読む。パイプラインの `vertex.buffers` が空になり、頂点の並びの違いでパイプラインが分かれなくなる

**WebGL2 で同じことをするなら**
- ジオメトリーごとに VAO を1つ作り、読み込み時に設定しておく。描くときは `gl.bindVertexArray(vao)` → `gl.drawElements` だけにする
- 1本のバッファーに詰めた場合は、VAO も1つで済み、`gl.drawElementsInstanced` や `WEBGL_multi_draw` で位置をずらして描く

## WebGL2 では VAO 以外の選択肢は無いと思ってよいか（2026-12-31）

VAO を使うこと自体は前提と思ってよい。WebGL2 では VAO が標準の機能で、使わない理由はほぼ無い。選べるのは「VAO を使うかどうか」ではなく、「VAO をいくつ作るか」と「頂点をどこから読むか」。

| やり方 | 中身 | 向いている場面 |
|---|---|---|
| VAO を使わない | 既定の VAO 1つに、物を描くたびに `gl.bindBuffer`・`gl.vertexAttribPointer` を設定し直す | 物が数個の小さなデモだけ。遅いので実際には使わない |
| ジオメトリーごとに VAO | 読み込み時に VAO を作って設定しておき、描くときは `gl.bindVertexArray` だけ | 基本の形。本もこれ |
| 1本のバッファーに詰めて、VAO を1つ | 全部のジオメトリーを1本の頂点バッファーに入れる。VAO の切り替えが無くなり、`WEBGL_multi_draw` でまとめて描ける | 部品が多い場面 |
| 頂点をテクスチャから読む | 頂点の値を浮動小数のテクスチャに入れ、頂点シェーダーが `gl_VertexID` を番号にして `texelFetch` で読む。属性を使わないので、VAO は空のもの1つで済む | 頂点の並びが違う物を1回の命令で描きたいとき。WebGPU の「頂点を自分で読む」の WebGL2 版 |

- **1本に詰めるときの注意**：WebGL2 には `drawElementsBaseVertex`（番号に足す値を描くときに渡す）が無い。番号バッファーの値を、詰めた位置の分だけ先に足しておく。足す値を渡せる拡張（`WEBGL_draw_instanced_base_vertex_base_instance`）はあるが、使えるブラウザーが少ない
- **インスタンシングも VAO の中**：部品ごとの行列などを属性で渡すときは、`gl.vertexAttribDivisor(場所, 1)` を VAO に覚えさせる
- **WebGPU との違い**：WebGPU はストレージバッファーを頂点シェーダーから読めるので、頂点を自分で読むやり方が素直に書ける。WebGL2 にストレージバッファーは無いので、テクスチャで代わりをする（uniform バッファーは大きさの上限が小さく、頂点の置き場には向かない）

**速さとの関係**
- VAO が減らすのは「描く1回ごとの設定の呼び出し」。VAO を使ったあとに効くのは、描く回数そのものを減らすこと（ジオメトリーの結合、インスタンシング、`WEBGL_multi_draw`）。第2章の施策 10 節を参照

## 大量のモデルデータ（CAD の組立品）では、この3つが一番速い仕組みか（2026-12-31）

3つとも効くが、「これが一番速い」という1つの答えは無い。どこで詰まっているか（CPU の命令の数／GPU の頂点の数／GPU のピクセルの数）で、効く物が変わる。特定の製品の中の作りは確かめていないので、ここでは一般的な考え方として書く。

**3つの効き方（CAD の組立品の場合）**

| 施策 | 何が減るか | CAD での効き方 |
|---|---|---|
| 大きなバッファー1本に詰める | バッファーの差し替えと、命令の数 | ほぼ必須。部品が多く、ジオメトリーの種類も多い CAD でいちばん素直に効く。ほかの2つの土台にもなる |
| `GPURenderBundle` | 毎フレーム命令を組み立てる JS の手間 | 描く物の一覧が変わらない間はよく効く。ただ、視点を動かすと見える部品（絞り込みの結果）が変わり、記録し直しになる。次の「間接描画」と組み合わせると、記録はそのままで描く物を変えられる |
| 頂点を自分で読む | パイプラインの種類 | 頂点の並びが部品ごとにばらばらなデータで効く。並びがそろっているなら、効果は小さい。GPU によっては、決まった頂点の読み込みより少し遅くなることもある |

**この先にある、さらに速い仕組み**

- **GPU に描く物を決めさせる（間接描画）**：見えるかどうかの判定（視野の外か、手前の物に隠れているか）を計算シェーダーで行い、描く命令の引数（何番目から何個描くか）を GPU 上のバッファーに書く。描くときは `drawIndexedIndirect` がその引数を読む。CPU は部品の数に関係なく、ほぼ同じ手間で済む。部品が数十万ある場面で、命令の数の問題を根本から無くすやり方（第10章）
  - 1回の呼び出しで多数の間接描画をまとめる機能（multi-draw-indirect）は、WebGPU の標準にはまだ無く、提案・試験の段階。標準の範囲では、`drawIndexedIndirect` を描く物の数だけ呼ぶか、インスタンスとしてまとめる
- **GPU の頂点の数を減らす**：命令の数を減らしたあとは、三角形の数が詰まりやすい。遠くの部品は粗いジオメトリーに替える（LOD）、小さく映る部品は描かない（画面上の大きさで絞る）
- **データを小さくする**：頂点を量子化する（第2章の施策）。読み込み・メモリ・GPU への転送がすべて軽くなる

**WebGL2 では**
- 1本に詰める → `WEBGL_multi_draw` でまとめて描く、がいちばん効く（前の答えのとおり、番号は先に足しておく）
- `GPURenderBundle` に当たる物は無い。命令の数を減らすことで代わりにする
- 計算シェーダーが無いので、GPU に描く物を決めさせる形は作りにくい。見えるかどうかの判定は CPU で行う（ツリーごとに包む箱で一気に捨てる）か、前のフレームの深度を読む工夫が要る

**どう答えるか**
- 「まず計測して、どこが詰まっているかを見てから選ぶ。部品の多い CAD では最初に CPU の命令の数が詰まるので、1本に詰めてまとめて描く。その次は GPU に描く物を決めさせて、CPU の手間を部品の数から切り離す。命令が減ったら、三角形の数（LOD）とピクセルの数に移る」

## 詰まる所を順に外す手順と手法を図解で（2026-12-31）

図解は [bottleneck-steps.html](bottleneck-steps.html)。1フレームの時間は CPU と GPU の遅いほうで決まるので、測って、いちばん遅い所だけを外し、また測る。部品の多いモデルでは CPU の命令の数 → GPU の頂点の数 → GPU のピクセルの数の順に詰まりやすい。ページでは手を1つずつ打って、詰まる所が移るのを試せる（数字は目安）。

## attribute・uniform・varying と、WebGPU の builtin・location・uniform の関係（2027-01-01）

WebGPU の3つは、データの流れ方で分かれている。

- **`@location(N)`**：頂点ごと・ピクセルごとに変わる値が、番号の付いた席を通って段から段へ流れる。WebGL2 の attribute・varying・フラグメントの出力が、すべてこれになる
- **`@group(G) @binding(B)`**：全部の頂点・ピクセルが同じ物を読む資源（uniform バッファー、ストレージバッファー、テクスチャ、サンプラー）。WebGL2 の uniform に当たる
- **`@builtin(名前)`**：GPU の決まった処理（三角形を組む・ラスタライズ）が作る値か、受け取る値。WebGL2 の `gl_` で始まる変数に当たる

| 役割 | WebGL2（GLSL ES 3.00） | WebGPU（WGSL） | JS 側でつなぐ所 |
|---|---|---|---|
| 頂点ごとの入力 | `layout(location = 0) in vec3 aPosition;`（attribute） | 頂点シェーダーの引数 `@location(0) position: vec3f` | WebGL2：`gl.vertexAttribPointer(0, …)`／WebGPU：パイプラインの `vertex.buffers[].attributes[].shaderLocation: 0` |
| 頂点 → フラグメント | `out vec3 vNormal;` と `in vec3 vNormal;`（varying） | 頂点の出力の構造体と、フラグメントの引数の `@location(1)` | JS 側は何もしない。番号が合っていればよい |
| 補間のしかた | `flat`・`smooth` | `@interpolate(flat)`・`@interpolate(perspective)` など | 同上 |
| フラグメントの出力 | `layout(location = 0) out vec4 fragColor;` | フラグメントの戻り値 `@location(0) vec4f` | WebGPU：`fragment.targets[0]` と `colorAttachments[0]` |
| 全体で同じ値 | `uniform mat4 uMVP;`（1個ずつ）か uniform ブロック | `@group(0) @binding(0) var<uniform> u: Uniforms;`（構造体をまとめてバッファーに） | WebGL2：`gl.uniformMatrix4fv`／WebGPU：`writeBuffer` して `setBindGroup(0, …)` |
| テクスチャ | `uniform sampler2D uTex;`（絵と読み方が一体） | `var t: texture_2d<f32>` と `var s: sampler` を別の binding に | バインドグループに両方入れる |
| 大きな配列 | 無い（テクスチャで代わりをする） | `var<storage, read> parts: array<Part>` | バインドグループ |
| 頂点の位置の出力 | `gl_Position` | 頂点の出力の `@builtin(position)` | — |
| 頂点の番号・インスタンスの番号 | `gl_VertexID`・`gl_InstanceID` | `@builtin(vertex_index)`・`@builtin(instance_index)` | — |
| ピクセルの位置 | `gl_FragCoord` | フラグメントの入力の `@builtin(position)` | — |
| 表か裏か・深度の出力 | `gl_FrontFacing`・`gl_FragDepth` | `@builtin(front_facing)`・`@builtin(frag_depth)` | — |

**大きな違い**
- **名前でつなぐか、番号でつなぐか**：WebGL2 は JS から `gl.getAttribLocation`・`gl.getUniformLocation` で名前を引いて場所を調べる。WebGPU は JS とシェーダーの両方に番号を書き、パイプラインを作るときに食い違いが無いかを1回だけ確かめる
- **uniform は1個ずつ送らない**：WebGPU に `gl.uniform*` に当たる物は無い。値は構造体にまとめてバッファーに書き、バインドグループごと切り替える。構造体の詰め方（並びと隙間）に決まりがあるので注意（下の「構造体とメモリレイアウト」）
- **`position` は1つの名前で2つの意味**：頂点の出力ではクリップ空間の位置、フラグメントの入力ではピクセルの座標（`gl_FragCoord` と同じ）になる

**速さとの関係**
- **変わる頻度で group を分ける**：`@group(0)`＝毎フレーム1回（カメラ）、`@group(1)`＝マテリアルごと、`@group(2)`＝部品ごと。変わらない group は付け替えない
- **部品ごとの値はストレージバッファーに**：部品ごとにバインドグループを付け替える代わりに、全部品の行列を1本のストレージバッファーに入れ、`@builtin(instance_index)` で自分の行を読む。付け替えが無くなり、インスタンスでまとめて描ける（3段の構造の「一覧表」をそのまま GPU に置く形）
- **WebGL2 で同じことをするなら**：uniform ブロック（UBO）で値をまとめ、部品ごとの値は属性（`gl.vertexAttribDivisor`）かテクスチャで渡す

**参考**
- [WebGPU Fundamentals inter-stage（シェーダ間）変数](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-inter-stage-variables.html)
- [WebGPU Fundamentals ユニフォーム](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-uniforms.html)
- [WebGPU Fundamentals 頂点バッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-vertex-buffers.html)
- [WebGPU Fundamentals ストレージバッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-storage-buffers.html)
- [WebGPU Fundamentals 構造体とメモリレイアウト](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-memory-layout.html)
- [WebGL2 Fundamentals WebGL シェーダーと GLSL](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-shaders-and-glsl.html)

## `vec4f` の `w` とは何か。`@location` はグローバル変数か（2027-01-01）

WebGPU Fundamentals の「基礎」にある「関数 vs は `vec4f` 型の値を返す」という説明について。

### `w` は「あとで x・y・z を割る数」

- 頂点シェーダーが `@builtin(position)` に返す `vec4f` の4つ目。GPU は三角形を組んだあと、自動で **x・y・z を w で割る**（透視除算）。割った結果が画面上の位置（正規化デバイス座標）になる
- **2D なら `w = 1`**：1で割っても変わらないので、x・y をそのまま画面の位置として書ける。本の第2章や WebGPU Fundamentals の最初の三角形は、これ
- **3D では遠さが入る**：透視投影の行列をかけると、w に「カメラからの遠さ」が入る。遠い物ほど大きな数で割られ、小さく映る。遠近感は、この割り算が作っている
- **補間にも使う**：フラグメントへ渡す値（`@location` の値）を、遠近で歪まないように補間するときにも、GPU は w を使う
- **JS の `{x, y, z, w}` との違い**：`vec4f` は「4つの値の入れ物」で、w 自体に特別な意味は無い。意味を持つのは、`@builtin(position)` に返したときだけ

**WebGL2 では**：`gl_Position` が同じ `vec4`。GPU が x・y・z を w で割るのも同じ。
**違いに注意**：割ったあとの z（深度）の範囲が違う。WebGL2 は −1〜1、WebGPU は 0〜1。WebGL2 用の投影行列をそのまま使うと、奥行きがずれる（第4章）

### `@location` は変数ではなく「目印」

- `@` で始まる物は、WGSL の**属性**（attribute）。関数の引数・戻り値・構造体のメンバー・変数に付けて、「これは何か」を GPU に教える目印で、値を持たない
- `@location(0)` は「この値は 0 番の席を通る」という意味。頂点シェーダーの入力なら頂点バッファーの 0 番、頂点の出力とフラグメントの入力なら段と段のあいだの 0 番、フラグメントの出力なら描き先の 0 番
- ほかの属性：`@vertex`・`@fragment`・`@compute`（入口の関数の目印）、`@builtin(position)`（GPU の決まった値）、`@group(0) @binding(0)`（資源の場所）、`@interpolate(flat)`（補間のしかた）、`@workgroup_size(64)`（計算シェーダーの大きさ）

```wgsl
struct VSOut {
  @builtin(position) position: vec4f,   // GPU が x・y・z を w で割る
  @location(0) color: vec4f,            // 0 番の席を通ってフラグメントへ
};

@vertex fn vs(@location(0) pos: vec2f, @location(1) color: vec4f) -> VSOut {
  var out: VSOut;
  out.position = vec4f(pos, 0.0, 1.0);  // 2D なので w = 1
  out.color = color;
  return out;
}
```

- **WGSL のグローバル変数**は、関数の外で `var` を書いた物。たとえば `@group(0) @binding(0) var<uniform> u: Uniforms;`。ここでも `@group`・`@binding` は変数に付けた目印で、変数は `u` のほう

**WebGL2 では**：`@location(0)` に当たるのは `layout(location = 0)` という修飾子。こちらも変数ではなく、変数に付ける目印。WebGL2 では `in`・`out`・`uniform` の変数は関数の外に書くグローバル変数だが、WebGPU では入力と出力を関数の引数と戻り値で書く

**参考**
- [WebGPU Fundamentals 基礎](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-fundamentals.html)
- [WebGPU Fundamentals WGSL（属性）](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-wgsl.html#属性)
- [WebGPU Fundamentals 透視投影](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-perspective-projection.html)
- [WebGL2 Fundamentals 3D Perspective](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-3d-perspective.html)

## WebGL2 の変数を WebGPU に置き換えるときの対応（思い違いの整理）と、varying が出てくるコード（2027-01-01）

**思い違い**：attribute は `gl_Position` のようなもので、WebGPU では `@builtin` になる、ではない。

| WebGL2 | 何か | WebGPU |
|---|---|---|
| attribute（`in vec3 aPosition;`） | 頂点バッファーから、頂点ごとに読む入力 | 頂点シェーダーの引数の **`@location(N)`**。JS 側はパイプラインの `shaderLocation: N` |
| `gl_Position` | 頂点シェーダーが GPU に返す位置（attribute ではない） | 出力の **`@builtin(position)`** |
| uniform | 全部の頂点・ピクセルで同じ値 | **uniform バッファー**に書き、**バインドグループ**で渡す。シェーダーでは `@group(0) @binding(0) var<uniform> u: Uniforms;` と宣言し、型は構造体 |
| varying（`out`／`in`） | 頂点 → フラグメントへ渡す値 | 頂点の出力の構造体と、フラグメントの引数の **`@location(N)`** |

- uniform の理解は合っている：バッファーを作り、バインドグループにまとめ、シェーダーでは構造体の変数として読む。`@group` がバインドグループの番号、`@binding` がその中の何番目か
- 覚え方：**頂点ごと・ピクセルごとに流れる値は `@location`、全体で同じ値は `@group`/`@binding`、GPU の決まった値は `@builtin`**

**varying が出てくるコード**
- study-webgpu の WebGPU 版で、頂点からフラグメントへ値を渡す（varying に当たる）最初のコードは **第3章** の `src/webgpu/ch03/ch03_01_goraud-lambert.html`（815〜880行あたり）。`struct VertexOutput` に `@builtin(position)` と `@location(0) fragColor` があり、フラグメントシェーダーが同じ構造体を引数で受け取る。同じファイルに、uniform（`struct Uniforms` と `@group(0) @binding(0)`）と、頂点の入力（`@location(0) position`・`@location(1) normal`）もそろっている
- 第2章のコードには varying は出てこない。WebGL2 版も同じで、最初は第3章の `src/webgl2/ch03/ch03_01_goraud-lambert.html`（第1章の `ch01_04_showroom.html` にもあるが、WebGPU 版はまだ置き換えていない）

## `ch02_07_ajax-cone.html` で builtin を使わずに `@location(0)` で渡しているのはなぜか。頂点シェーダーは GPU ではないのか。attribute と uniform の使い分け（2027-01-01）

### このファイルは builtin も使っている

`src/webgpu/ch02/ch02_07_ajax-cone.html` の 61〜77 行：

```wgsl
@group(0) @binding(0) var<uniform> uTransform: mat4x4<f32>;   // uniform：全体で同じ行列
@group(0) @binding(1) var<uniform> uColor: vec4<f32>;         // uniform：全体で同じ色

@vertex
fn vertexMain(@location(0) position: vec3<f32>) -> @builtin(position) vec4<f32> {
    return uTransform * vec4<f32>(position, 1.0);
}

@fragment
fn fragmentMain() -> @location(0) vec4<f32> {
  return uColor;
}
```

| 書いてある所 | 何か | なぜその目印か |
|---|---|---|
| 入力 `@location(0) position` | 頂点バッファーから読む、頂点ごとの位置（attribute） | 自分で用意したデータなので `@location`。名前が `position` でも GPU の決まった値ではない。JS 側の `shaderLocation: 0` とつながる |
| 戻り値 `@builtin(position)` | 次の決まった処理に渡す位置（`gl_Position`） | GPU が三角形を組むために使う決まった値なので `@builtin` |
| フラグメントの戻り値 `@location(0)` | 描き先の 0 番に書く色 | 描き先（`colorAttachments[0]`）の番号なので `@location` |

- 「position」という名前が2か所にあるが、入力の `position` は自分で付けた名前、`@builtin(position)` は GPU が決めた名前。別の物
- 頂点の入力に builtin を使うのは、頂点の番号（`@builtin(vertex_index)`）やインスタンスの番号（`@builtin(instance_index)`）を読むときだけ。頂点の位置そのものは自分のデータなので、いつも `@location`

### 頂点シェーダーは「GPU で動くプログラム」

- GPU は装置、シェーダーは GPU の上で動く**自分で書くプログラム**。GPU の中には、シェーダーのほかに、書き換えられない**決まった処理**がある
- 流れ：頂点シェーダー（自分のプログラム）→ 三角形を組む・ラスタライズ（決まった処理）→ フラグメントシェーダー（自分のプログラム）→ 深度テスト・ブレンド（決まった処理）
- 前の答えの「頂点シェーダーが GPU に返す位置」は言葉が足りなかった。正しくは「頂点シェーダーが、**次の決まった処理**（三角形を組む・ラスタライズ）に渡す位置」。`@builtin` は、この決まった処理とのやり取りに使う目印

### attribute と uniform の使い分け

決め手は「**何ごとに値が変わるか**」。

| 値が変わる単位 | WebGL2 | WebGPU | この円すいの例 |
|---|---|---|---|
| 頂点ごと | attribute | 頂点バッファー＋`@location`（`stepMode: 'vertex'`） | 頂点の位置 |
| インスタンス（部品）ごと | attribute＋`gl.vertexAttribDivisor(場所, 1)` | 頂点バッファー＋`stepMode: 'instance'`、かストレージバッファーを `@builtin(instance_index)` で読む | （無し） |
| 描く命令1回ごと（全体で同じ） | uniform | uniform バッファー＋`@group`/`@binding` | 変換の行列、色 |

- **大きさの上限も違う**：WebGPU の uniform バッファーは、1つのバインディングで既定 64KiB まで（`maxUniformBufferBindingSize`）。部品数万個分の行列は入らないので、ストレージバッファー（既定 128MiB まで）に入れる
- **速さ**：uniform を部品ごとに書き換えて描くと、描く回数だけ書き換えと付け替えが要る。部品ごとの値は、インスタンスの属性かストレージバッファーに並べ、1回で描くほうが速い（3段の構造の「一覧表」）

**参考**
- [WebGPU Fundamentals 頂点バッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-vertex-buffers.html)
- [WebGPU Fundamentals ユニフォーム](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-uniforms.html)
- [WebGPU Fundamentals ストレージバッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-storage-buffers.html)
- [WebGPU Fundamentals 基礎](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-fundamentals.html)

## 座標データはすべて自分で用意したものでは？ attribute と uniform の使い分けを study-webgpu の例で（2027-01-01）

### 分かれ目は「誰が作ったか」ではなく「どの席を通るか」

そのとおりで、座標はすべて自分で用意したデータ。`@builtin(position)` に返す値も、自分の座標に行列をかけて自分で計算した物。前の答えの「自分で用意したデータなので `@location`」という言い方は不正確だった。

- **`@location(N)`**：番号だけの席。何を入れるかは自分で決める（位置でも法線でも色でもよい）。JS 側やほかの段と、番号で対応を取る
- **`@builtin(名前)`**：GPU が意味を決めている席。`@builtin(position)` に返すと、GPU の決まった処理が「これが頂点の位置だ」と読んで三角形を組む。入力の `@builtin(vertex_index)`・`@builtin(instance_index)` は、逆に GPU が作って渡してくる値
- 頂点の位置を入力で `@location(0)` に受けるのは、頂点シェーダーに届く時点では「ただのデータ」だから。どう使うか（行列をかける、ずらす）はシェーダーが決め、その結果を `@builtin(position)` に入れたとき初めて「位置」として扱われる

### 例1：第3章 `src/webgpu/ch03/ch03_01_goraud-lambert.html`（光の当たった球）

頂点ごとに明るさを計算する例（グーローシェーディング）。attribute と uniform が両方そろっている。

| 値 | 渡し方 | 理由（何ごとに変わるか） |
|---|---|---|
| 位置 `position` | attribute（`@location(0)`） | 球の頂点ごとに違う |
| 法線 `normal` | attribute（`@location(1)`） | 頂点ごとに向きが違う |
| 投影×モデルビュー行列 `projectionModelView` | uniform | 球全体で同じ |
| 法線行列 `normalMatrix` | uniform | 球全体で同じ |
| 光の向き `lightDirection`・光の色 `lightDiffuse` | uniform | どの頂点にも同じ光が当たる |
| 球の色 `materialDiffuse` | uniform | 球全体で同じ色 |
| 計算した色 `fragColor` | 頂点の出力の `@location(0)`（varying） | 頂点ごとに計算し、間のピクセルは補間する |

**逆にしたらどうなるか**
- **光の向きを attribute にすると**：全頂点に同じ値をコピーして持つことになる。頂点が 1 万なら 1 万回同じ値。光を動かすたびに、頂点バッファー全体を書き直す
- **法線を uniform にすると**：球全体で1つの向きしか持てず、どこも同じ明るさになる（立体に見えない）

### 例2：第10章 `src/webgpu/ch10/10_2/10_2_2/`（テクスチャ付きのパーティクル）

3つ目の単位「インスタンス（粒）ごと」と、GPU が作る builtin の入力が出てくる例。

| 値 | 渡し方 | 理由 |
|---|---|---|
| 四角形の角の番号 `vertexIndex` | `@builtin(vertex_index)`（GPU が作る） | 1粒を描く6頂点の何番目か。角の位置はシェーダーの中の配列から引く |
| 粒の位置と寿命 `particle`、大きさ `size` | attribute、ただし `stepMode: "instance"`（`@location(0)`・`@location(1)`） | 粒ごとに違い、1粒の6頂点では同じ |
| 投影行列・モデルビュー行列 | uniform | 全部の粒で同じ |
| 寿命 `lifeSpan`・テクスチャ座標 `texCoord` | 頂点の出力の `@location`（varying） | フラグメントで色と透明度を決めるのに使う |

- 描く命令は `pass.draw(6, particles.length)`：6頂点の四角形を、粒の数だけインスタンスとして1回で描く
- `stepMode: "instance"` にすると、頂点バッファーの値は頂点ごとではなく、インスタンスが1つ進むごとに次の値へ進む（WebGL2 の `gl.vertexAttribDivisor(場所, 1)`）

### まとめ：何ごとに値が変わるかで決める

| 値が変わる単位 | 例 | WebGL2 | WebGPU |
|---|---|---|---|
| 頂点ごと | 位置、法線 | attribute | 頂点バッファー＋`@location` |
| インスタンスごと | 粒の位置・大きさ、部品の行列 | attribute＋`vertexAttribDivisor` | `stepMode: "instance"`、かストレージバッファー＋`@builtin(instance_index)` |
| 描く命令1回ごと | カメラの行列、光、マテリアルの色 | uniform | uniform バッファー＋`@group`/`@binding` |

**参考**
- [WebGPU Fundamentals 頂点バッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-vertex-buffers.html)（`stepMode: 'instance'` も出てくる）
- [WebGPU Fundamentals ユニフォーム](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-uniforms.html)
- [WebGPU Fundamentals inter-stage（シェーダ間）変数](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-inter-stage-variables.html)

## `@builtin` は、頂点シェーダーが GPU に送りたい物・受け取りたい物を書くのか（2027-01-01）

ほぼそのとおり。正確には「GPU の**決まった処理**とやり取りする値」を書く（シェーダー自体も GPU の上で動いているので、相手は GPU 全体ではなく、書き換えられない決まった処理）。

```
頂点バッファー ──@location──▶ 頂点シェーダー ──@builtin(position)──▶ 決まった処理（三角形を組む・ラスタライズ）
                 決まった処理 ──@builtin(vertex_index など)──▶ 頂点シェーダー
頂点シェーダー ──@location（varying）──▶ フラグメントシェーダー ──@location──▶ 描き先（色）
                 決まった処理 ──@builtin(position など)──▶ フラグメントシェーダー ──@builtin(frag_depth)──▶ 深度テスト
```

| | 受け取る（決まった処理 → シェーダー） | 送る（シェーダー → 決まった処理） |
|---|---|---|
| 頂点シェーダー | `vertex_index`（何番目の頂点か）、`instance_index`（何番目のインスタンスか） | `position`（クリップ空間の位置。必須） |
| フラグメントシェーダー | `position`（ピクセルの座標）、`front_facing`（表か裏か）、`sample_index`・`sample_mask`（MSAA） | `frag_depth`（深度を書き換える）、`sample_mask` |
| 計算シェーダー | `global_invocation_id`（全体で何番目か）、`local_invocation_id`、`workgroup_id` など | 無し |

- **`@location` との違い**：`@location` は、相手が自分のデータ（頂点バッファー、ほかのシェーダー、描き先）で、番号の意味は自分で決める。`@builtin` は、相手が決まった処理で、名前の一覧は WGSL が決めている。自分で新しい builtin を作ることはできない
- **必須なのは1つだけ**：頂点シェーダーの出力の `@builtin(position)`。これが無いと、どこに三角形を描くかが決まらない。ほかは使いたいときだけ書く
- **WebGL2 との対応**：`gl_VertexID`・`gl_InstanceID`・`gl_Position`・`gl_FragCoord`・`gl_FrontFacing`・`gl_FragDepth` が、それぞれ `vertex_index`・`instance_index`・`position`（出力）・`position`（入力）・`front_facing`・`frag_depth`。WebGL2 では `gl_` の変数が最初から用意されていて宣言しないが、WebGPU は使う物を引数や戻り値に書いて宣言する

**参考**
- [WebGPU Fundamentals WGSL（builtin の節）](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-wgsl.html#builtinname)
- [WebGPU Fundamentals inter-stage（シェーダ間）変数](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-inter-stage-variables.html)
- [WGSL 仕様 Built-in Values](https://www.w3.org/TR/WGSL/#builtin-value-names)

## シェーダーへの入力と出力の一覧（WebGL2 → WebGPU）（2027-01-01）

WebGL2 の attribute・uniform・テクスチャ・varying を、WebGPU でどう書くかの一覧。WebGPU では、シェーダーに値が届く道は4つしかない。

1. **頂点バッファー**（`@location`）：頂点ごと・インスタンスごとの値
2. **バインドグループ**（`@group`/`@binding`）：バッファー、テクスチャ、サンプラー。全体で同じ資源
3. **段と段のあいだ**（`@location`）：頂点 → フラグメントへ渡す値
4. **決まった処理**（`@builtin`）：GPU が作る値・受け取る値

加えて、パイプラインを作るときに決める定数（`override`）がある。

### 頂点の入力（attribute）

| WebGL2 | WebGPU（WGSL） | JS 側 | 説明 |
|---|---|---|---|
| `layout(location = 0) in vec3 aPos;` | 頂点シェーダーの引数 `@location(0) pos: vec3f` | パイプラインの `vertex.buffers[].attributes[]`（`shaderLocation`・`format`・`offset`）、描くときは `setVertexBuffer` | 頂点ごとの値（位置、法線、UV、色） |
| 上の attribute ＋ `gl.vertexAttribDivisor(0, 1)` | 同じ書き方で、頂点バッファーの `stepMode: 'instance'` | 同上 | インスタンスごとの値（部品の行列、粒の位置） |
| `gl.vertexAttrib4f(0, …)`（バッファー無しの固定値） | 無い | — | 全頂点で同じなら uniform にする |

### 全体で同じ値（uniform）

| WebGL2 | WebGPU（WGSL） | JS 側 | 説明 |
|---|---|---|---|
| `uniform mat4 uMVP;`（1個ずつ） | 無い。構造体にまとめて下の形にする | — | WebGPU は値を1個ずつ送れない |
| uniform ブロック（`uniform Block { … };`） | `@group(0) @binding(0) var<uniform> u: Uniforms;`（`Uniforms` は構造体） | `createBuffer`（`UNIFORM`）→ `writeBuffer` → バインドグループ → `setBindGroup(0, …)` | 行列、光、マテリアルの色。既定 64KiB まで。並びと隙間に決まりがある |
| 無い（テクスチャで代わりをする） | `@group(0) @binding(1) var<storage, read> parts: array<Part>;` | `createBuffer`（`STORAGE`）→ バインドグループ | 大きな配列（部品ごとの行列など）。既定 128MiB まで。`@builtin(instance_index)` で自分の行を読む |
| 無い | `var<storage, read_write>` | 同上 | シェーダーから書き込める配列。フラグメントと計算シェーダーで使う |

### テクスチャとサンプラー

| WebGL2 | WebGPU（WGSL） | 説明 |
|---|---|---|
| `uniform sampler2D uTex;` ＋ `texture(uTex, uv)` | `var t: texture_2d<f32>;` と `var s: sampler;` を別の binding に置き、`textureSample(t, s, uv)` | 絵と読み方（補間・繰り返し）が別の資源になる。同じサンプラーをいくつもの絵で使い回せる |
| `samplerCube` | `texture_cube<f32>` ＋ `sampler` | 環境マップ（第7章） |
| `sampler2DArray`・`sampler3D` | `texture_2d_array<f32>`・`texture_3d<f32>` | 絵を重ねた物、立体の絵 |
| `sampler2DShadow` ＋ `texture()` で比べる | `texture_depth_2d` ＋ `sampler_comparison`、`textureSampleCompare` | 影（深度と比べた結果を読む） |
| `texelFetch(uTex, ivec2, lod)` | `textureLoad(t, vec2u, lod)`（サンプラー不要） | 補間せず、1ピクセルをそのまま読む |
| `isampler2D`・`usampler2D` | `texture_2d<i32>`・`texture_2d<u32>` | 整数の絵（ID の絵など） |
| 無い | `texture_storage_2d<rgba8unorm, write>` ＋ `textureStore` | シェーダーから書き込める絵（計算シェーダーの出力など） |
| 無い（動画は毎フレーム `texImage2D` で写す） | `texture_external` ＋ `textureSampleBaseClampToEdge` | 動画を写さずに読む |

JS 側：テクスチャは `createTexture` → `copyExternalImageToTexture` か `writeTexture`、サンプラーは `createSampler`、両方をバインドグループに入れる。

### 頂点 → フラグメント（varying）

| WebGL2 | WebGPU（WGSL） | 説明 |
|---|---|---|
| 頂点の `out vec3 vNormal;` とフラグメントの `in vec3 vNormal;` | 頂点の出力の構造体と、フラグメントの引数の `@location(0) normal: vec3f` | 名前ではなく番号で対応する。JS 側は何もしない |
| `smooth`（既定） | 何も書かない（既定は `@interpolate(perspective)`） | 遠近で歪まないように補間 |
| `flat` | `@interpolate(flat)` | 補間しない。整数は必ずこれ |
| `noperspective` は無い | `@interpolate(linear)` | 画面上でまっすぐ補間 |
| `centroid` | `@interpolate(perspective, centroid)` | MSAA のとき、三角形の中の点で値を取る |

### フラグメントの出力

| WebGL2 | WebGPU（WGSL） | 説明 |
|---|---|---|
| `layout(location = 0) out vec4 fragColor;` | 戻り値 `@location(0) vec4f` | 描き先の 0 番に書く色。JS 側は `fragment.targets[0]` と `colorAttachments[0]` |
| `location = 1, 2 …`（`gl.drawBuffers`） | `@location(1)`・`@location(2)` …（構造体で返す） | 複数の描き先に同時に書く（色と ID を同時に、など） |
| `gl_FragDepth` | `@builtin(frag_depth)` | 深度を書き換える（使うと早めの深度テストが効かなくなる） |

### 決まった処理とやり取りする値（builtin）

| WebGL2 | WebGPU（WGSL） | 説明 |
|---|---|---|
| `gl_Position` | 頂点の出力の `@builtin(position)` | クリップ空間の位置。必須 |
| `gl_VertexID`・`gl_InstanceID` | `@builtin(vertex_index)`・`@builtin(instance_index)` | 何番目の頂点・インスタンスか |
| `gl_FragCoord` | フラグメントの入力の `@builtin(position)` | ピクセルの座標 |
| `gl_FrontFacing` | `@builtin(front_facing)` | 表か裏か |
| `gl_PointSize` | 無い | 点は常に1ピクセル。大きな点は四角形で描く（第10章） |
| 無い | `@builtin(global_invocation_id)` など | 計算シェーダーの何番目か |

### パイプラインを作るときに決める定数

| WebGL2 | WebGPU（WGSL） | 説明 |
|---|---|---|
| `#define` を文字列で書き換えて、シェーダーを作り直す | `override useShadow: bool = true;` と、パイプラインの `constants: { useShadow: false }` | 同じシェーダーから設定違いのパイプラインを作る。変えると別のパイプラインになる |

**参考**
- [WebGPU Fundamentals 頂点バッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-vertex-buffers.html)
- [WebGPU Fundamentals ユニフォーム](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-uniforms.html)
- [WebGPU Fundamentals ストレージバッファ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-storage-buffers.html)
- [WebGPU Fundamentals 構造体とメモリレイアウト](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-memory-layout.html)
- [WebGPU Fundamentals テクスチャ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-textures.html)
- [WebGPU Fundamentals ストレージテクスチャ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-storage-textures.html)
- [WebGPU Fundamentals ビデオの効率的な使用](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-textures-external-video.html)
- [WebGPU Fundamentals キューブマップ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-cube-maps.html)
- [WebGPU Fundamentals シャドウ](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-shadows.html)
- [WebGPU Fundamentals inter-stage（シェーダ間）変数](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-inter-stage-variables.html)
- [WebGPU Fundamentals WGSL（builtin の節）](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-wgsl.html#builtinname)
- [WebGPU Fundamentals シェーダー定数](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-constants.html)
- [WebGL2 Fundamentals WebGL シェーダーと GLSL](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-shaders-and-glsl.html)

## WebGL2 の `gl_` の変数とフレームバッファーは違うのか（2027-01-01）

違う物。`gl_` の変数は「シェーダーの中の、1回の計算で使う値」、フレームバッファーは「描いた結果を書き込む先の絵（メモリ）」。

| | `gl_` の変数 | フレームバッファー |
|---|---|---|
| 何か | シェーダー言語（GLSL）に最初から用意された変数 | 色・深度・ステンシルの絵をまとめた、書き込み先 |
| どこにあるか | シェーダーの中 | GPU のメモリ |
| 大きさ | 1頂点分、1ピクセル分の値（`gl_Position` は4つの数） | 画面全体の絵（1920×1080 ピクセルなど） |
| 例 | `gl_Position`、`gl_FragCoord`、`gl_VertexID` | 画面の描き先（既定）、`gl.createFramebuffer()` で作る自前の描き先 |

**つながり**
- フラグメントシェーダーの出力 `layout(location = 0) out vec4 fragColor` → フレームバッファーの色の 0 番（`COLOR_ATTACHMENT0`）に書かれる
- `gl_FragDepth` → フレームバッファーの深度に書かれる（書かなければ、三角形から計算した深度が使われる）
- `gl_FragCoord` → 今フレームバッファーのどのピクセルを計算しているか、を教えてくれる

**混ざりやすい所**：JS の `gl`（コンテキスト。`gl.bindFramebuffer` など）と、GLSL の `gl_`（シェーダーの変数）は名前が似ているが別物。`gl.` は JS から GPU への命令、`gl_` はシェーダーの中の変数。

**WebGPU では**
- `gl_` の変数 → `@builtin`（前の答えのとおり）
- フレームバッファー → 専用の物は無い。描画パスを始めるときの `colorAttachments`（色を書くテクスチャ）と `depthStencilAttachment`（深度のテクスチャ）が、その役。画面に描くときは `context.getCurrentTexture()` を色の書き込み先にする
- フラグメントの出力 `@location(0)` → `colorAttachments[0]` に書かれる

**参考**
- [WebGPU Fundamentals 基礎](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-fundamentals.html)
- [WebGL2 Fundamentals Framebuffers](https://webgl2fundamentals.org/webgl/lessons/ja/webgl-framebuffers.html)

## WebGL2 の描画モードと WebGPU の描画モードは同じか（2027-01-01）

同じではない。WebGL2 は7種類、WebGPU は5種類で、決める場所も違う。

| WebGL2（`drawElements` の第1引数） | WebGPU（パイプラインの `primitive.topology`） | 違い |
|---|---|---|
| `gl.POINTS` | `'point-list'` | WebGPU の点は常に1ピクセル（`gl_PointSize` に当たる物が無い）。大きな点は四角形をインスタンスで描く |
| `gl.LINES` | `'line-list'` | どちらも線は1ピクセル（WebGL2 の `gl.lineWidth()` も多くの環境で効かない） |
| `gl.LINE_STRIP` | `'line-strip'` | 同じ |
| `gl.LINE_LOOP` | 無い | `line-strip` の番号の最後に始点を足して輪を閉じる |
| `gl.TRIANGLES` | `'triangle-list'` | 同じ |
| `gl.TRIANGLE_STRIP` | `'triangle-strip'` | 同じ |
| `gl.TRIANGLE_FAN` | 無い | 番号を並べ直して `triangle-list` にする（`[0,1,2,3,4]` → `[0,1,2, 0,2,3, 0,3,4]`） |

**決める場所の違い**
- WebGL2：描くたびに `drawElements(gl.TRIANGLES, …)` の引数で選ぶ。同じ VAO・同じプログラムのまま、形だけ変えられる
- WebGPU：パイプラインを作るときに `primitive.topology` で決める。形を変えるには、別のパイプラインが要る。起動時に使う形の分だけ作っておき、描くときは選ぶだけにする

**strip の区切り（primitive restart）**
- strip（つながった線・三角形）の途中で区切りたいとき、番号の最大値（16ビットなら `0xFFFF`）を入れると、そこで切れる。WebGL2 も WebGPU もいつも有効
- WebGPU では、strip の形で番号付きで描くとき、パイプラインの `stripIndexFormat`（`'uint16'` か `'uint32'`）を、`setIndexBuffer` の形式と合わせておく

**2024年のコード**：`src/webgpu/ch02/ch02_04_rendering-modes.html` に食い違いが2つある（`triangle-fan` の代わりの番号の3つ目の三角形、`line-strip` が実は `LINE_LOOP` の代わり）。教本の第2章 8節に書き足した。

**参考**
- [WebGPU Fundamentals ポイント](https://webgpufundamentals.org/webgpu/lessons/ja/webgpu-points.html)
- [WebGPU 仕様 GPUPrimitiveTopology](https://www.w3.org/TR/webgpu/#enumdef-gpuprimitivetopology)
- [WebGPU 仕様 stripIndexFormat](https://www.w3.org/TR/webgpu/#dom-gpuprimitivestate-stripindexformat)

## WebGL2 では描画モードを簡単に切り替えられるのか（2027-01-01）

命令の上では簡単。`gl.drawElements` の第1引数を変えるだけで、同じプログラム・同じ VAO のまま形が変わる。WebGPU は形ごとにパイプラインが要る。

```js
// WebGL2：引数を変えるだけ
gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
gl.drawElements(gl.LINES,     count, gl.UNSIGNED_SHORT, 0);

// WebGPU：読み込み時に形ごとのパイプラインを作っておき、描くときは選ぶだけ
const pipelines = {
  triangles: device.createRenderPipeline({ ...base, primitive: { topology: 'triangle-list' } }),
  lines:     device.createRenderPipeline({ ...base, primitive: { topology: 'line-list' } }),
};
pass.setPipeline(pipelines[mode]);
```

- **ただし番号は変わることが多い**：同じ番号を別の形で読んでも、欲しい絵にはならない。三角形の番号 `[0,1,2, 2,3,4]` を線で読むと `0-1`・`2-2`・`3-4` になる。輪郭（稜線）を線で描くなら、辺の番号を別に作る。2024年のコードも、形を変えるたびに番号を入れ替えている。これは WebGL2 でも WebGPU でも同じ
- **WebGPU の手間は読み込み時だけ**：パイプラインを作るのは重いが、起動時や読み込み時に1回作っておけば、切り替えは `setPipeline` だけで軽い。シェーダーモジュールやバインドグループの形（レイアウト）は共有できるので、違うのは `primitive.topology` の1か所
- **WebGL2 の「簡単」の裏側**：形を描くたびに渡すので、ブラウザーは描くたびに組み合わせを確かめる。WebGPU は作るときに1回確かめ、描くときは確かめ直さない

**大量のモデルデータでは**：面（三角形）と稜線（線）を重ねて描くことが多い。どちらの API でも、面用の番号と辺用の番号を別に持ち、WebGPU なら `triangle-list` と `line-list` の2つのパイプラインを読み込み時に作っておく（第2章の施策「稜線をまとめて描き、太い線は四角形で描く」）

## 本の例のように switch 文で描画モードを切り替える処理は、実際に使うのか（2027-01-01）

本の例（`ch02_04_rendering-modes`）は、モードの違いを見せるための練習。GUI で選んだモードを毎回 switch で分けて描く形は、実際のアプリではまず書かない。ただ「描画モードを選ぶ」こと自体は、形を変えていつも使う。

**1. 描く物ごとに、データで決まる**
- 描画モードは、描く物の種類で最初から決まる。面は三角形、稜線は線、点群は点
- glTF では、部品の1つ1つ（primitive）に `mode`（0＝点、1＝線、4＝三角形 など）が書いてあり、読み込んだ値をそのまま使う
- three.js は物の種類で決める。`Mesh` は `gl.TRIANGLES`、`LineSegments` は `gl.LINES`、`Points` は `gl.POINTS`。マテリアルの `wireframe: true` では線で描く
- 実装は switch ではなく、描く物の一覧の各行に「どの形で描くか」を持たせておき、それを読むだけ

**2. 表示の切り替え（CAD の表示モード）は、描く物の組み合わせを変える**
- CAD のビューアーには「陰影」「ワイヤーフレーム」「陰影＋稜線」「隠線消去」などの切り替えがある。これは同じ番号の形を変えるのではなく、何を描くかを変える
  - 陰影：面を三角形で描く
  - ワイヤーフレーム：辺の番号を線で描く
  - 陰影＋稜線：面を描いたあと、稜線を線で重ねる（線が面に埋もれないよう、深度を少しずらす）
  - 隠線消去：面を深度だけ描き（色は書かない）、その上に稜線を線で描く。隠れた線は深度テストで消える

**WebGL2 と WebGPU での書き方**
- WebGL2：描く物ごとに持たせた形の値を、そのまま `gl.drawElements(item.mode, …)` に渡す。switch は要らない
- WebGPU：形ごと（と、面・稜線・深度だけ、の描き方ごと）のパイプラインを読み込み時に作って `Map` にしまい、描く物の値で引く。`pass.setPipeline(pipelines.get(item.kind))`。切り替えを減らすため、同じパイプラインの物をまとめて描く（面を全部 → 稜線を全部）

## 描画したい物ごとに描画モードを持たせる書き方が一般的、でよいか（2027-01-01）

よい。ただし、物が持つのは「種類（どの形で、どのマテリアルで、どの描き方で描くか）」までで、パイプラインそのものは持たせない。

- **物が持つ**：形（三角形・線・点）、マテリアル、どのパスで描くか（面・稜線・影など）
- **描く側が持つ**：その組み合わせをキーにしたパイプラインの置き場（`Map`）。同じ組み合わせの物は、同じパイプラインを共有する
- **なぜ物に持たせないか**：部品が10万個あっても、組み合わせは数十種類しかない。物ごとにパイプラインを作ると、作る時間もメモリも切り替えも増える

```js
// 描く物の一覧の1行（3段の構造の「一覧表」）
{ geometry: 12, material: 3, topology: 'triangle-list', pass: 'shaded' }

// 描く側：組み合わせのキーでパイプラインを引く（無ければ読み込み時に作る）
const key = `${layoutOf(row.geometry)}|${row.material}|${row.topology}|${row.pass}`;
pass.setPipeline(pipelineCache.get(key));
```

- **WebGL2 でも同じ**：物に形の値（`gl.TRIANGLES` など）とマテリアルを持たせ、描く側はプログラムを組み合わせで引く。形は `drawElements` の引数にそのまま渡す
- **並べる順**：一覧表をこのキーで並べ替えてから描くと、同じパイプラインの物が続き、切り替えが減る（第2章の施策「切り替えの少ない順に並べて描く」、第1章の質問への答えの「パイプラインは何で決まるか」）
