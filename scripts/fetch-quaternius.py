"""Download the free Standard tiers of the Quaternius packs Farshore's characters use.

All four packs are CC0 ("Free to use in personal, educational and commercial
projects"). itch.io serves them through its "name your own price" page; this
script follows the page's own "No thanks, just take me to the downloads" path,
the same requests the browser makes, and saves each zip into its own folder:

    .tmp/asset-sources/quaternius/<pack>/<file>.zip   (git-ignored)

plus a `sources.json` with each file's URL, size and sha256. Nothing here is
shipped; `scripts/build-character-assets.mjs` turns these into the GLBs under
public/assets/.

Run with:  python -I scripts/fetch-quaternius.py [--force] [pack-slug ...]

Naming packs fetches only those; sources.json keeps the records of the others.
"""

from __future__ import annotations

import hashlib
import http.cookiejar
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / ".tmp" / "asset-sources" / "quaternius"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) FarshoreAssetFetch/1.0"

PACKS = {
    "universal-animation-library": "https://quaternius.itch.io/universal-animation-library",
    "universal-animation-library-2": "https://quaternius.itch.io/universal-animation-library-2",
    "universal-base-characters": "https://quaternius.itch.io/universal-base-characters",
    "modular-character-outfits-fantasy": "https://quaternius.itch.io/modular-character-outfits-fantasy",
    # The open world's vegetation and rocks (scripts/build-world-assets.mjs).
    "stylized-nature-megakit": "https://quaternius.itch.io/stylized-nature-megakit",
}


def opener() -> urllib.request.OpenerDirector:
    jar = http.cookiejar.CookieJar()
    o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    o.addheaders = [("User-Agent", UA)]
    return o


def get(o, url: str) -> str:
    with o.open(url, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def post_json(o, url: str, fields: dict[str, str], referer: str) -> dict:
    data = urllib.parse.urlencode(fields).encode()
    req = urllib.request.Request(url, data=data, method="POST", headers={"Referer": referer, "X-Requested-With": "XMLHttpRequest"})
    with o.open(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def csrf(html: str) -> str:
    m = re.search(r'name="csrf_token" value="([^"]+)"', html)
    if not m:
        raise RuntimeError("no csrf token on the page (itch.io changed its markup or blocked the request)")
    return m.group(1)


def fetch_pack(slug: str, page: str, force: bool) -> list[dict]:
    o = opener()
    folder = OUT / slug
    folder.mkdir(parents=True, exist_ok=True)
    purchase = get(o, f"{page}/purchase")
    token = csrf(purchase)
    dl = post_json(o, f"{page}/download_url", {"csrf_token": token}, f"{page}/purchase")
    download_page = dl.get("url")
    if not download_page:
        raise RuntimeError(f"{slug}: itch.io did not return a download page: {dl}")
    html = get(o, download_page)
    token = csrf(html) if 'name="csrf_token"' in html else token
    uploads = re.findall(r'data-upload_id="(\d+)".*?<strong title="([^"]+)" class="name"', html, re.S)
    if not uploads:
        raise RuntimeError(f"{slug}: no files listed on the download page")
    files = []
    for upload_id, name in uploads:
        target = folder / name
        # Free uploads are served without the download page's key (sending it is rejected as "invalid key").
        meta = post_json(o, f"{page}/file/{upload_id}?source=game_download", {"csrf_token": token}, download_page)
        url = meta.get("url")
        if not url:
            raise RuntimeError(f"{slug}: no file URL for {name}: {meta}")
        if force or not target.exists():
            print(f"  downloading {name} ...", flush=True)
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with o.open(req, timeout=600) as r, open(target, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
        digest = hashlib.sha256(target.read_bytes()).hexdigest()
        files.append({"pack": slug, "page": page, "file": name, "upload_id": upload_id, "bytes": target.stat().st_size, "sha256": digest, "fetched": time.strftime("%Y-%m-%d")})
        print(f"  {name}: {target.stat().st_size / 1e6:.1f} MB sha256 {digest[:12]}")
    return files


def main() -> int:
    force = "--force" in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    unknown = [a for a in only if a not in PACKS]
    if unknown:
        print(f"unknown pack(s): {', '.join(unknown)}; known: {', '.join(PACKS)}")
        return 2
    OUT.mkdir(parents=True, exist_ok=True)
    previous = OUT / "sources.json"
    kept = []
    if only and previous.exists():
        kept = [r for r in json.loads(previous.read_text()).get("files", []) if r.get("pack") not in only]
    records = list(kept)
    for slug, page in PACKS.items():
        if only and slug not in only:
            continue
        print(slug)
        records += fetch_pack(slug, page, force)
    (OUT / "sources.json").write_text(json.dumps({"licence": "CC0-1.0", "author": "Quaternius", "files": records}, indent=2))
    print(f"wrote {OUT / 'sources.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
