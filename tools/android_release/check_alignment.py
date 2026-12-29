"""Check the universal PocketDisco APK's 64-bit native alignment."""

import argparse
import struct
import zipfile
import zlib
from collections import Counter
from pathlib import Path

PAGE = 16384
MACHINES = {"arm64-v8a": 183, "x86_64": 62}
PROGRAM = struct.Struct("<IIQQQQQQ")
PT_LOAD = 1
PT_GNU_RELRO = 0x6474E552
MAX_APK_BYTES = 256 * 1024 * 1024
MAX_NATIVE_BYTES = 128 * 1024 * 1024
MAX_LIBRARIES = 512
STATUS = ("PASS", "FAIL", "UNVERIFIED")
READ_ERRORS = (OSError, ValueError, RuntimeError, EOFError, zipfile.BadZipFile, zlib.error)


def elf_issues(data, abi):
    if len(data) < 64 or data[:7] != b"\x7fELF\x02\x01\x01":
        raise ValueError("expected little-endian ELF64")
    if struct.unpack_from("<HHI", data, 16) != (3, MACHINES[abi], 1):
        raise ValueError("expected a shared object matching its ABI")
    start = struct.unpack_from("<Q", data, 32)[0]
    header, stride, count = struct.unpack_from("<HHH", data, 52)
    if header != 64 or start < header or stride != PROGRAM.size or not 1 <= count <= 1024:
        raise ValueError("invalid program header table")
    end = start + stride * count
    if end > len(data):
        raise ValueError("truncated program header table")

    issues = set()
    loads = []
    relros = []
    for kind, _, offset, address, _, size, memory, align in PROGRAM.iter_unpack(data[start:end]):
        if kind not in (PT_LOAD, PT_GNU_RELRO):
            continue
        if not memory or size > memory or offset + size > len(data):
            raise ValueError("invalid segment size")
        if kind == PT_LOAD:
            loads.append((address, address + memory))
            if align < PAGE or align & (align - 1) or (address - offset) % align:
                issues.add("LOAD")
        else:
            relros.append((address, address + memory))

    if not loads:
        raise ValueError("missing LOAD")
    for start, end in relros:
        # Android permits an unaligned end when no data follows in the containing LOAD.
        if end % PAGE and not any(left <= start and right == end for left, right in loads):
            issues.add("RELRO")
    return issues, bool(relros)


def data_offset(source, entry):
    # ZIP padding lives in the local extra field, which may differ from the central directory.
    source.seek(entry.header_offset)
    local = source.read(30)
    if len(local) != 30 or local[:4] != b"PK\x03\x04":
        raise ValueError("invalid ZIP local header")
    if struct.unpack_from("<H", local, 8)[0] != entry.compress_type:
        raise ValueError("inconsistent ZIP compression")
    name_size, extra_size = struct.unpack_from("<HH", local, 26)
    return entry.header_offset + 30 + name_size + extra_size


def inspect_abi(source, apk, abi, entries):
    if not entries:
        print(f"{abi} UNVERIFIED: no native libraries")
        return 2
    if len({entry.filename for entry in entries}) != len(entries):
        print(f"{abi} UNVERIFIED: duplicate native library")
        return 2

    details = []
    counts = Counter()
    skipped = 0
    status = 0
    for entry in entries:
        name = entry.filename.split("/")[-1]
        try:
            if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError("unsupported ZIP compression")
            offset = data_offset(source, entry)
            data = apk.read(entry)
            if len(data) != entry.file_size:
                raise ValueError("truncated library")
            issues, has_relro = elf_issues(data, abi)
        except READ_ERRORS as exc:
            details.append(f"{name}: UNVERIFIED ({exc})")
            status = 2
            continue
        if not has_relro:
            details.append(f"{name}: ADVISORY: missing GNU_RELRO, review linker hardening")
        if entry.compress_type == zipfile.ZIP_DEFLATED:
            skipped += 1
        elif offset % PAGE:
            issues.add("ZIP")
        if issues:
            counts.update(issues)
            details.append(f"{name}: {', '.join(sorted(issues))}")
            status = max(status, 1)

    print(
        f"{abi} {STATUS[status]}: {len(entries)} libraries, failures: "
        f"LOAD {counts['LOAD']}, RELRO {counts['RELRO']}, ZIP {counts['ZIP']}, "
        f"ZIP skipped {skipped}"
    )
    for detail in details:
        print(f"  {detail}")
    return status


def inspect_apk(source):
    print("Static 16 KiB check only. Device compatibility is untested.")
    try:
        if source.seek(0, 2) > MAX_APK_BYTES:
            raise ValueError("APK too large")
        with zipfile.ZipFile(source) as apk:
            libraries = {abi: [] for abi in MACHINES}
            total = 0
            count = 0
            for entry in apk.infolist():
                parts = entry.filename.split("/")
                if len(parts) != 3 or parts[0] != "lib" or not parts[2].endswith(".so"):
                    continue
                if parts[1] in libraries:
                    count += 1
                    total += max(entry.file_size, entry.compress_size)
                    if total > MAX_NATIVE_BYTES or count > MAX_LIBRARIES:
                        raise ValueError("native libraries exceed the inspection limit")
                    libraries[parts[1]].append(entry)
            return max(inspect_abi(source, apk, abi, items) for abi, items in libraries.items())
    except READ_ERRORS as exc:
        print(f"APK UNVERIFIED: {exc}")
        return 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    args = parser.parse_args()
    try:
        with args.apk.open("rb") as source:
            return inspect_apk(source)
    except OSError as exc:
        print(f"APK UNVERIFIED: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
