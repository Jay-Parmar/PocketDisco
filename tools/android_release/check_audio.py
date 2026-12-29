import argparse
import hashlib
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "assets/test-audio/catalog.json"
PULSE = ROOT / "apps/mobile/android/app/src/main/assets/demo_pulse.m4a"


def check_audio(source, variant):
    tracks = json.loads(CATALOG.read_text(encoding="utf-8"))["tracks"]
    catalog = {
        "assets/" + track["file"]: (track["size_bytes"], track["sha256"]) for track in tracks
    }
    if len(tracks) != 3 or len(catalog) != 3:
        raise ValueError("expected three distinct test tracks")

    pulse = PULSE.read_bytes()
    expected = {"assets/" + PULSE.name: (len(pulse), hashlib.sha256(pulse).hexdigest())}
    if variant in ("debug", "internal"):
        expected.update(catalog)
    sizes = {size for size, _ in catalog.values()}
    with zipfile.ZipFile(source) as apk:
        for entry in apk.infolist():
            name = entry.filename
            if name in expected:
                size, digest = expected.pop(name)
                if entry.file_size != size or hashlib.sha256(apk.read(entry)).hexdigest() != digest:
                    raise ValueError(f"incorrect audio: {name}")
            elif name.lower().endswith(".m4a") or name == "assets/catalog.json":
                raise ValueError(f"unexpected audio asset: {name}")
            elif entry.file_size in sizes:
                digest = hashlib.sha256(apk.read(entry)).hexdigest()
                if (entry.file_size, digest) in catalog.values():
                    raise ValueError(f"unexpected copy of test audio: {name}")
    if expected:
        raise ValueError(f"missing audio: {', '.join(sorted(expected))}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=("debug", "internal", "release"))
    parser.add_argument("apk", type=Path)
    args = parser.parse_args()
    try:
        check_audio(args.apk, args.variant)
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        sys.exit(f"{args.variant} audio: {error}")
    print(f"{args.variant} audio assets verified")
