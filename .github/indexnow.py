"""Notify IndexNow of changed public pages after a successful Pages release."""
import hashlib
import json
import os
import re
import secrets
import sys
import time
import subprocess
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import unquote, urlsplit

HOST = "omoi.viuk-light.org"
ORIGIN = "https://" + HOST
KEY_PATH = "indexnow-key.txt"
ENDPOINT = "https://api.indexnow.org/indexnow"


def live_key():
    url = ORIGIN + "/" + KEY_PATH
    with urllib.request.urlopen(url, timeout=8) as res:
        key = res.read(256).strip()
        if res.url != url or not re.fullmatch(b"[a-f0-9]{32}", key):
            raise ValueError("Invalid IndexNow verification file")
        return key.decode("ascii")


def snapshot(root):
    data = {}
    for entry in ET.parse(root / "sitemap.xml").getroot().findall("{*}url"):
        url = entry.findtext("{*}loc", "").strip()
        parsed = urlsplit(url)
        path = unquote(parsed.path)
        if (parsed.scheme != "https" or parsed.netloc != HOST or parsed.query
                or parsed.fragment or not path.startswith("/") or "//" in path
                or "\\" in path or any(p.startswith(".") for p in path.split("/"))
                or not path.endswith(("/", ".html"))):
            continue
        page = root / (path[1:] + ("index.html" if path.endswith("/") else ""))
        if not page.is_file() or not page.resolve().is_relative_to(root.resolve()):
            continue
        html = page.read_bytes()
        if re.search(rb'<meta\b[^>]*\bnoindex\b', html, re.I):
            continue
        # lastmod also covers content updates to data-backed pages.
        stamp = entry.findtext("{*}lastmod", "").encode()
        data[url] = hashlib.sha256(html + b"\0" + stamp).hexdigest()
    if not data:
        raise ValueError("No public sitemap pages")
    return data


def git_changes(pages):
    # If the cache expired, use the push range (or the latest manual release commit).
    event_path = os.environ.get("GITHUB_EVENT_PATH")
    if not event_path:
        return []
    before = json.loads(Path(event_path).read_text()).get("before", "")
    if not re.fullmatch("[0-9a-f]{40}", before) or before == "0" * 40:
        before = "HEAD^"
    result = subprocess.run(["git", "diff", "--name-only", "-z", before, "HEAD", "--"],
                            capture_output=True, check=False)
    if result.returncode:
        print("::warning::No previous revision for IndexNow comparison")
        return []
    files = set(result.stdout.decode("utf-8", "replace").split("\0"))
    return [u for u in pages if unquote(urlsplit(u).path[1:]) +
            ("index.html" if u.endswith("/") else "") in files]


def stage(root):
    # A public verification file only. Never use a GitHub token as this key.
    try:
        key = live_key()
    except (OSError, ValueError):
        key = secrets.token_hex(16)
    (root / KEY_PATH).write_text(key, encoding="ascii")
    pages = snapshot(root)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        print("pages=" + json.dumps(pages, separators=(",", ":")), file=out)
        print("fallback=" + json.dumps(git_changes(pages)), file=out)
        print("proof=" + hashlib.sha256(key.encode()).hexdigest(), file=out)
    print(f"Prepared {len(pages)} public pages for comparison")


def verify():
    for delay in (0, 5, 10, 20, 30):
        time.sleep(delay)
        try:
            key = live_key()
            if hashlib.sha256(key.encode()).hexdigest() == os.environ["PROOF"]:
                return key
        except (OSError, ValueError):
            pass
    raise RuntimeError("Verification file is not live yet")


def submit(urls, key):
    payload = {"host": HOST, "key": key, "keyLocation": ORIGIN + "/" + KEY_PATH,
               "urlList": urls}
    req = urllib.request.Request(ENDPOINT, json.dumps(payload).encode(),
                                 {"Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(req, timeout=30) as res:
        if res.status not in (200, 202):
            raise RuntimeError(f"IndexNow returned {res.status}")
        print(f"IndexNow HTTP {res.status}, submitted {len(urls)} URL(s)")


def notify(state):
    current = json.loads(os.environ["PAGES"])
    if not current:
        raise ValueError("Missing build snapshot")
    key = verify()
    if state.is_file():
        previous = json.loads(state.read_text())
        changed = sorted(u for u in current.keys() | previous.keys()
                         if current.get(u) != previous.get(u)
                         and u.startswith(ORIGIN + "/"))
    else:
        changed = [u for u in json.loads(os.getenv("FALLBACK", "[]")) if u in current]
    if changed:
        submit(changed, key)
    else:
        print("No changes to notify")
    state.write_text(json.dumps(current, sort_keys=True), encoding="utf-8")


if __name__ == "__main__":
    {"stage": stage, "notify": notify}[sys.argv[1]](Path(sys.argv[2]))
