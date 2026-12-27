#!/usr/bin/env python3
"""Generate 4-accent TOEIC Listening MP3 clips from scripts/audio-manifest.json using edge-tts."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any

import edge_tts

CHOICE_MARKER_RE = re.compile(r"\(([A-D])\)\s*")
WHITESPACE_RE = re.compile(r"\s+")


def format_tts_text(text: str, part: int | None, audio_url: str) -> str:
    """Polish choice labels for Part 1 & Part 2 so Edge TTS reads them with a natural pause."""
    cleaned = text.strip()
    is_p1_or_p2 = (part in (1, 2)) or audio_url.startswith(("/audio/p1/", "/audio/p2/"))
    if is_p1_or_p2:
        cleaned = CHOICE_MARKER_RE.sub(r"\1. ", cleaned)
    cleaned = WHITESPACE_RE.sub(" ", cleaned).strip()
    return cleaned


def is_valid_mp3(path: Path, min_bytes: int) -> bool:
    if not path.is_file():
        return False
    try:
        size = path.stat().st_size
        if size <= min_bytes:
            return False
        with path.open("rb") as fh:
            header = fh.read(3)
        if len(header) < 2:
            return False
        return header[:3] == b"ID3" or (header[0] == 0xFF and (header[1] & 0xE0) == 0xE0)
    except OSError:
        return False


def resolve_under_public(public_dir: Path, url: str) -> Path:
    if not url.startswith("/") or "\\" in url or ".." in url.split("/"):
        raise ValueError(f"Unsafe asset URL: {url!r}")
    rel = url.lstrip("/")
    target = (public_dir / rel).resolve()
    root = public_dir.resolve()
    if root != target and root not in target.parents:
        raise ValueError(f"Resolved path escapes public directory: {target}")
    return target


async def synthesize_clip(
    clip: dict[str, Any],
    public_dir: Path,
    semaphore: asyncio.Semaphore,
    *,
    retries: int,
    min_bytes: int,
    force: bool,
    dry_run: bool,
) -> dict[str, Any]:
    audio_url = clip["audioUrl"]
    voice = clip["voice"]
    part = clip.get("part")
    spoken_text = format_tts_text(clip["text"], part, audio_url)
    target = resolve_under_public(public_dir, audio_url)

    if not force and is_valid_mp3(target, min_bytes):
        return {
            "audioUrl": audio_url,
            "status": "skipped",
            "bytes": target.stat().st_size,
            "attempts": 0,
            "error": None,
        }

    if dry_run:
        return {
            "audioUrl": audio_url,
            "status": "dry-run",
            "bytes": 0,
            "attempts": 0,
            "error": None,
            "spokenText": spoken_text,
        }

    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_name(f"{target.name}.tmp")
    max_attempts = retries + 1
    last_error: str | None = None

    async with semaphore:
        for attempt in range(1, max_attempts + 1):
            try:
                communicate = edge_tts.Communicate(spoken_text, voice)
                await communicate.save(str(tmp_path))

                if not is_valid_mp3(tmp_path, min_bytes):
                    size = tmp_path.stat().st_size if tmp_path.exists() else 0
                    raise RuntimeError(f"Invalid or tiny MP3 output ({size} bytes)")

                os.replace(tmp_path, target)
                return {
                    "audioUrl": audio_url,
                    "status": "generated",
                    "bytes": target.stat().st_size,
                    "attempts": attempt,
                    "error": None,
                }
            except Exception as exc:  # noqa: BLE001
                last_error = f"{type(exc).__name__}: {exc}"
                try:
                    if tmp_path.exists():
                        tmp_path.unlink()
                except OSError:
                    pass
                if attempt < max_attempts:
                    delay = 1.5 * (2 ** (attempt - 1))
                    print(
                        f"[retry {attempt}/{retries}] {audio_url} ({voice}) -> {last_error}; waiting {delay:.1f}s",
                        flush=True,
                    )
                    await asyncio.sleep(delay)

    return {
        "audioUrl": audio_url,
        "status": "failed",
        "bytes": 0,
        "attempts": max_attempts,
        "error": last_error,
    }


async def run(args: argparse.Namespace) -> int:
    manifest_path = Path(args.manifest)
    public_dir = Path(args.public_dir)

    raw = json.loads(manifest_path.read_text(encoding="utf-8"))
    clips = raw["clips"] if isinstance(raw, dict) and "clips" in raw else raw
    if not isinstance(clips, list) or not clips:
        print(f"Manifest has no clips: {manifest_path}", file=sys.stderr)
        return 1

    # Validate uniqueness and only touch /audio/ files
    seen: set[str] = set()
    for clip in clips:
        url = clip["audioUrl"]
        if not url.startswith("/audio/"):
            print(f"Refusing non-audio URL in manifest: {url}", file=sys.stderr)
            return 1
        if url in seen:
            print(f"Duplicate audioUrl in manifest: {url}", file=sys.stderr)
            return 1
        seen.add(url)

    concurrency = max(1, min(16, args.concurrency))
    semaphore = asyncio.Semaphore(concurrency)
    start = time.monotonic()

    print(
        f"Processing {len(clips)} clips (concurrency={concurrency}, retries={args.retries}, force={args.force}) -> {public_dir}",
        flush=True,
    )

    tasks = [
        asyncio.create_task(
            synthesize_clip(
                clip,
                public_dir,
                semaphore,
                retries=args.retries,
                min_bytes=args.min_bytes,
                force=args.force,
                dry_run=args.dry_run,
            )
        )
        for clip in clips
    ]

    generated = 0
    skipped = 0
    failed = 0
    retried_clips = 0
    total_bytes = 0
    failures: list[dict[str, Any]] = []
    completed = 0
    total = len(tasks)

    for coro in asyncio.as_completed(tasks):
        res = await coro
        completed += 1
        status = res["status"]
        if status == "generated":
            generated += 1
            total_bytes += res["bytes"]
            if res["attempts"] > 1:
                retried_clips += 1
        elif status == "skipped":
            skipped += 1
            total_bytes += res["bytes"]
        elif status == "dry-run":
            if completed <= 5:
                print(f"  [dry-run] {res['audioUrl']}: {res['spokenText']}", flush=True)
        else:
            failed += 1
            failures.append(res)

        if completed % 25 == 0 or completed == total:
            print(
                f"Progress: {completed}/{total} (generated={generated}, skipped={skipped}, failed={failed})",
                flush=True,
            )

    elapsed = time.monotonic() - start
    mb = total_bytes / (1024 * 1024)
    print(
        f"Done in {elapsed:.1f}s | generated={generated} skipped={skipped} retried={retried_clips} failed={failed} total={mb:.2f} MB",
        flush=True,
    )

    if failures:
        print("Failed clips:", file=sys.stderr)
        for f in failures:
            print(f"  - {f['audioUrl']}: {f['error']}", file=sys.stderr)
        return 1
    return 0


def parse_args() -> argparse.Namespace:
    root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--manifest",
        default=str(root / "scripts" / "audio-manifest.json"),
        help="Path to audio-manifest.json",
    )
    parser.add_argument(
        "--public-dir",
        default=str(root / "public"),
        help="Target public directory containing audio/",
    )
    parser.add_argument("--concurrency", type=int, default=6, help="Max concurrent TTS requests (1-16)")
    parser.add_argument("--retries", type=int, default=3, help="Max retries per clip on transient failure")
    parser.add_argument("--min-bytes", type=int, default=2048, help="Minimum valid MP3 size in bytes")
    parser.add_argument("--force", action="store_true", help="Regenerate even if valid MP3 already exists")
    parser.add_argument("--dry-run", action="store_true", help="Validate manifest and print sample phrasing without synthesizing")
    return parser.parse_args()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run(parse_args())))
