#!/bin/bash
# published-pages.txt に書いたページだけを gh-pages ブランチへ置き、GitHub Pages で公開する。
# 公開しないページへのリンクは、文字だけ残して外す。
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

python3 - "$repo" "$out" <<'PY'
import os, re, sys, pathlib
repo, out = map(pathlib.Path, sys.argv[1:3])
pages = [l.strip() for l in (repo / 'review/published-pages.txt').read_text().splitlines()
         if l.strip() and not l.startswith('#')]
published = {os.path.normpath(p) for p in pages}
for page in pages:
    html = (repo / page).read_text()
    def unlink(m):
        href = m.group(1)
        if re.match(r'(https?:|#|mailto:)', href):
            return m.group(0)
        target = os.path.normpath(os.path.join(os.path.dirname(page), href.split('#')[0]))
        return m.group(0) if target in published else m.group(2)
    html = re.sub(r'<a href="([^"]*)"[^>]*>(.*?)</a>', unlink, html, flags=re.S)
    dest = out / page
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(html)
(out / '.nojekyll').write_text('')
PY

cd "$out"
git init -q && git checkout -q -b gh-pages
git add -A
git -c user.name="$(git -C "$repo" config user.name)" -c user.email="$(git -C "$repo" config user.email)" \
  commit -q -m "公開ページを更新"
git push -q --force "$(git -C "$repo" remote get-url origin)" gh-pages
echo "published:"; grep -v '^#' "$repo/review/published-pages.txt" | sed '/^$/d; s#^#  https://kusanogithub.github.io/study-webgpu/#'
