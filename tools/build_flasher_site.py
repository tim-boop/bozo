#!/usr/bin/env python3
"""Assemble the flasher Pages site: the page itself, plus one firmware bin and
an index entry per published release.

Bins are copied in here because the page must fetch them same-origin: GitHub
release assets send no CORS header, so the browser can't read them directly."""

import argparse
import json
import os
import shutil
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = "https://api.github.com"


def gh(url, token, accept="application/vnd.github+json"):
    headers = {
        "Accept": accept,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "bozo-flasher-build",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers)) as r:
        return r.read()


def list_releases(repo, token):
    releases, page = [], 1
    while True:
        batch = json.loads(gh(f"{API}/repos/{repo}/releases?per_page=100&page={page}", token))
        if not batch:
            return releases
        releases.extend(batch)
        page += 1


def pick_asset(release):
    assets = release.get("assets", [])
    for suffix in (".factory.bin", ".bin"):
        for asset in assets:
            if asset["name"].endswith(suffix):
                return asset
    return None


def safe_tag(tag):
    # Release tags can carry characters that don't belong in a filename.
    return "".join(c if c.isalnum() or c in "._-" else "-" for c in tag)


def build(repo, token, webflasher, out):
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(webflasher, out)
    firmware = out / "firmware"
    firmware.mkdir()

    try:
        releases = list_releases(repo, token)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            sys.exit(
                f"release lookup for {repo} returned 404 — the repo is private "
                "or missing. Pass --token (or set GITHUB_TOKEN)."
            )
        raise

    index = []
    for release in releases:
        if release.get("draft"):
            continue
        asset = pick_asset(release)
        if not asset:
            continue
        tag = release["tag_name"]
        name = f"{safe_tag(tag)}.bin"
        (firmware / name).write_bytes(gh(asset["url"], token, accept="application/octet-stream"))
        index.append(
            {
                "tag": tag,
                "name": release.get("name") or tag,
                "date": (release.get("published_at") or "")[:10],
                "prerelease": bool(release.get("prerelease")),
                "file": f"firmware/{name}",
                "size": asset["size"],
            }
        )

    index.sort(key=lambda e: e["date"], reverse=True)
    (firmware / "index.json").write_text(json.dumps(index, indent=2) + "\n")
    print(f"wrote {len(index)} release(s) to {firmware / 'index.json'}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY"))
    ap.add_argument("--token", default=os.environ.get("GITHUB_TOKEN"))
    ap.add_argument("--webflasher", default="webflasher")
    ap.add_argument("--out", default="_site")
    args = ap.parse_args()
    if not args.repo:
        sys.exit("no repo: pass --repo or set GITHUB_REPOSITORY")
    build(args.repo, args.token, Path(args.webflasher), Path(args.out))


if __name__ == "__main__":
    main()
