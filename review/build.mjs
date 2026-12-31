// chNN/notes.md から chNN/index.html を、chNN/qa.md から chNN/qa.html を作る。正本は .md で、HTML は読むための写し。
// 使い方：node review/build.mjs（.md を直したら流し直す）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const chapters = Array.from({ length: 10 }, (_, i) => `ch${String(i + 1).padStart(2, '0')}`);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// 行の中の書式（コード・リンク・太字）。コードは先に退避して、中を書式として読まない
function inline(src) {
  const codes = [];
  const kept = src.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`);
  return esc(kept)
    .replace(/\[((?:\\.|[^\]\\])+)\]\(([^)\s]+)\)/g, (_, text, url) => {
      const external = /^https?:/.test(url);
      const href = external ? url : url.replace(/notes\.md$/, 'index.html').replace(/qa\.md$/, 'qa.html');
      return `<a href="${href}"${external ? ' target="_blank" rel="noopener"' : ''}>${text.replace(/\\(.)/g, '$1')}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[n])}</code>`);
}

const youtubeId = (line) => line.match(/^\[[^\]]+\]\(https:\/\/www\.youtube\.com\/watch\?v=([\w-]+)\)/)?.[1];

// 動画の項目は、サムネイル付きの札にする
function videoCard(text, id) {
  const [, title, rest] = text.match(/^\[([^\]]+)\]\([^)]+\)(.*)$/);
  const [, meta = '', desc = ''] = rest.match(/^（([^）]*)）：(.*)$/) ?? [];
  const url = `https://www.youtube.com/watch?v=${id}`;
  return (
    `<li class="video"><a class="thumb" href="${url}" target="_blank" rel="noopener">` +
    `<img src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" alt="" loading="lazy" width="320" height="180"></a>` +
    `<div><a class="vt" href="${url}" target="_blank" rel="noopener">${esc(title)}</a>` +
    `<span class="vm">${esc(meta)}</span><p>${inline(desc || rest)}</p></div></li>`
  );
}

// 字下げ（2 文字で 1 段）で入れ子になった箇条書きを組み立てる
function list(items) {
  const ordered = items[0].ordered;
  const video = items.some((it) => it.depth === 0 && youtubeId(it.text));
  let html = `<${ordered ? 'ol' : 'ul'}${video ? ' class="videos"' : ''}>`;
  for (let i = 0; i < items.length; ) {
    const item = items[i];
    let j = i + 1;
    while (j < items.length && items[j].depth > item.depth) j++;
    const children = items.slice(i + 1, j);
    const id = youtubeId(item.text);
    if (id) {
      html += videoCard(item.text, id);
    } else {
      html += `<li>${inline(item.text)}${children.length ? list(children) : ''}</li>`;
    }
    i = j;
  }
  return html + `</${ordered ? 'ol' : 'ul'}>`;
}

function table(rows) {
  const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const [head, , ...body] = rows;
  return (
    '<div class="scroll"><table><thead><tr>' +
    cells(head).map((c) => `<th>${inline(c)}</th>`).join('') +
    '</tr></thead><tbody>' +
    body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('') +
    '</tbody></table></div>'
  );
}

// notes.md で使っている書き方だけを読む（見出し・段落・箇条書き・表・コード・区切り線）
function render(md) {
  const lines = md.split('\n');
  const out = [];
  const toc = [];
  let title = '';
  let open = false; // 節（h2）の中にいるか
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const code = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i]);
      i++;
      out.push(`<pre${lang ? ` data-lang="${lang}"` : ''}><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (line.startsWith('# ')) {
      title = line.slice(2);
      i++;
    } else if (line.startsWith('## ')) {
      const [, num, name] = line.slice(3).match(/^(?:(\d+)\.\s*)?(.*)$/);
      const id = num ? `s${num}` : 'qa';
      toc.push({ id, num, name });
      if (open) out.push('</section>');
      open = true;
      out.push(`<section id="${id}"><h2>${num ? `<span class="sec">${num}</span>` : ''}${inline(name)}</h2>`);
      i++;
    } else if (line.startsWith('### ')) {
      const name = line.slice(4);
      const track = name === 'WebGL2' ? ' class="gl"' : name === 'WebGPU' ? ' class="gpu"' : '';
      out.push(`<h3${track}>${inline(name)}</h3>`);
      i++;
    } else if (line.startsWith('|')) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
      out.push(table(rows));
    } else if (/^\s*(-|\d+\.)\s/.test(line)) {
      const items = [];
      for (; i < lines.length && /^\s*(-|\d+\.)\s/.test(lines[i]); i++) {
        const [, indent, mark, text] = lines[i].match(/^(\s*)(-|\d+\.)\s+(.*)$/);
        items.push({ depth: indent.length / 2, ordered: mark !== '-', text });
      }
      out.push(list(items));
    } else if (line.trim() === '---') {
      i++;
    } else if (line.trim() === '') {
      i++;
    } else {
      const para = [];
      for (; i < lines.length && lines[i].trim() !== '' && !/^(#|\||```|\s*(-|\d+\.)\s|---$)/.test(lines[i]); i++) {
        para.push(inline(lines[i]));
      }
      out.push(`<p>${para.join('<br>')}</p>`);
    }
  }
  if (open) out.push('</section>');
  return { title, toc, body: out.join('\n') };
}

// plan.html と同じ色と書体。WebGL2 は橙、WebGPU は青
const css = `
:root {
  --bg: #f5f6f9; --surface: #ffffff; --fg: #1a2130; --muted: #5a6478; --line: #dce1ea;
  --gl: #b8410f; --gl-soft: #fbeee7; --gpu: #2d58cc; --gpu-soft: #eaf0fd; --mark: #fff3c4;
  --font-body: "Zen Kaku Gothic New", "Hiragino Kaku Gothic ProN", "Yu Gothic", system-ui, sans-serif;
  --font-code: "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #11141a; --surface: #191e26; --fg: #e5e8ee; --muted: #9ba4b5; --line: #2a313d;
    --gl: #f28b5b; --gl-soft: #2b1d16; --gpu: #86a2ff; --gpu-soft: #18203a; --mark: #3a3216;
    color-scheme: dark;
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 16px; }
body {
  margin: 0; background: var(--bg); color: var(--fg);
  font-family: var(--font-body); font-size: 15px; line-height: 1.85;
  padding-inline: 16px; padding-block: 32px 72px;
}
.wrap { max-width: 860px; margin-inline: auto; display: grid; gap: 28px; }
a { color: var(--gpu); text-underline-offset: 3px; }
h1, h2, h3 { text-wrap: balance; line-height: 1.4; margin: 0; }
h1 { font-size: 28px; font-weight: 700; }
h2 { font-size: 20px; font-weight: 700; display: flex; align-items: baseline; gap: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
h2 .sec { font-family: var(--font-code); font-size: 13px; color: var(--muted); font-weight: 600; }
h3 { font-size: 16px; font-weight: 700; margin-top: 10px; }
h3.gl { color: var(--gl); } h3.gpu { color: var(--gpu); }
p { margin: 0; }
code { font-family: var(--font-code); font-size: .86em; background: var(--line); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
pre { margin: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; overflow-x: auto; line-height: 1.6; }
pre code { background: none; padding: 0; font-size: 13px; overflow-wrap: normal; }
section { display: grid; gap: 12px; min-width: 0; }
ul, ol { margin: 0; padding-left: 1.3em; display: grid; gap: 4px; }
li > ul, li > ol { margin-top: 4px; }
.scroll { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; vertical-align: top; padding: 8px 12px; border-bottom: 1px solid var(--line); min-width: 9em; }
th { font-size: 12px; color: var(--muted); font-weight: 700; }
tbody tr:last-child td { border-bottom: 0; }
nav.top, nav.bottom { display: flex; flex-wrap: wrap; gap: 8px 16px; justify-content: space-between; font-size: 14px; }
.toc { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.toc a { display: block; padding: 3px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); color: var(--fg); text-decoration: none; font-size: 13px; }
.toc a span { font-family: var(--font-code); color: var(--muted); margin-right: 5px; font-size: 12px; }
#s10 { background: var(--mark); border-radius: 12px; padding: 18px; }
#s10 h2 { border-bottom-color: color-mix(in srgb, var(--fg) 18%, transparent); }
.videos { list-style: none; padding: 0; gap: 12px; }
.video { display: grid; grid-template-columns: 200px 1fr; gap: 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 10px; }
.video .thumb { display: block; }
.video img { display: block; width: 100%; height: auto; border-radius: 6px; background: var(--line); }
.video > div { min-width: 0; display: grid; gap: 2px; align-content: start; }
.video .vt { font-weight: 700; color: var(--fg); }
.video .vm { font-size: 12px; color: var(--muted); }
.video p { font-size: 14px; }
@media (max-width: 600px) {
  h1 { font-size: 23px; }
  .video { grid-template-columns: 1fr; }
}
`;

function page(index, { title, toc, body }) {
  const link = (i, label) =>
    i >= 0 && i < chapters.length ? `<a href="../${chapters[i]}/index.html">${label}</a>` : '<span></span>';
  const nav = (cls) =>
    `<nav class="${cls}">${link(index - 1, `← 第${index}章`)}<a href="../plan.html">計画</a>${link(index + 1, `第${index + 2}章 →`)}</nav>`;
  return `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700&family=JetBrains+Mono:wght@400;600&display=swap">
<style>${css}</style>
<!-- .md から build.mjs で作った写し。直すときは .md を直して作り直す -->
<div class="wrap">
${nav('top')}
<h1>${inline(title)}</h1>
<ul class="toc">${toc.map((t) => `<li><a href="#${t.id}">${t.num ? `<span>${t.num}</span>` : ''}${esc(t.name)}</a></li>`).join('')}</ul>
${body}
${nav('bottom')}
</div>
</html>
`;
}

chapters.forEach((ch, index) => {
  for (const [md, html] of [['notes.md', 'index.html'], ['qa.md', 'qa.html']]) {
    const src = join(root, ch, md);
    if (!existsSync(src)) continue;
    writeFileSync(join(root, ch, html), page(index, render(readFileSync(src, 'utf8'))));
    console.log(`${ch}/${html}`);
  }
});
