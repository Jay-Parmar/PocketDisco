import io
import struct
import unittest
import zipfile
from contextlib import redirect_stdout
from unittest.mock import patch

import check_alignment


def elf(machine=183, *, alignment=16384, address=0, relro_size=0x3000):
    data = bytearray(64 + 2 * 56)
    data[:7] = b"\x7fELF\x02\x01\x01"
    struct.pack_into("<HHI", data, 16, 3, machine, 1)
    struct.pack_into("<Q", data, 32, 64)
    struct.pack_into("<HHH", data, 52, 64, 56, 2)
    struct.pack_into("<IIQQQQQQ", data, 64, 1, 5, 0, address, 0, len(data), 65536, alignment)
    struct.pack_into("<IIQQQQQQ", data, 120, 0x6474E552, 4, 0, 0x1000, 0, 24, relro_size, 1)
    return data


def apk(*, arm=None, x86=True, padding=True, compressed=False):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as package:
        package.writestr("assets/example", "data")
        entries = {"arm64-v8a": elf() if arm is None else arm}
        if x86:
            entries["x86_64"] = elf(62)
        for abi, data in entries.items():
            entry = zipfile.ZipInfo(f"lib/{abi}/libexample.so")
            if padding:
                length = -(stream.tell() + 30 + len(entry.filename) + 4) % 16384
                entry.extra = struct.pack("<HH", 0xCAFE, length) + bytes(length)
            if compressed:
                entry.compress_type = zipfile.ZIP_DEFLATED
            package.writestr(entry, data)
    stream.seek(0)
    return stream


class AlignmentTest(unittest.TestCase):
    def report(self, stream, expected):
        output = io.StringIO()
        with redirect_stdout(output):
            self.assertEqual(check_alignment.inspect_apk(stream), expected)
        return output.getvalue()

    def test_both_aligned_architectures_pass(self):
        report = self.report(apk(), 0)
        self.assertIn("arm64-v8a PASS", report)
        self.assertIn("x86_64 PASS", report)

    def test_load_checks_alignment_and_congruence(self):
        for library in (elf(alignment=4096), elf(alignment=24576), elf(address=1)):
            with self.subTest(library=library):
                report = self.report(apk(arm=library), 1)
                self.assertIn("arm64-v8a FAIL", report)
                self.assertIn("libexample.so: LOAD", report)
                self.assertIn("x86_64 PASS", report)

    def test_unaligned_relro_fails_when_the_containing_load_continues(self):
        report = self.report(apk(arm=elf(relro_size=0x2000)), 1)
        self.assertIn("libexample.so: RELRO", report)

    def test_unaligned_relro_can_end_at_the_end_of_its_load(self):
        library = elf(relro_size=0x2000)
        struct.pack_into("<Q", library, 64 + 40, 0x3000)
        self.report(apk(arm=library), 0)

    def test_unrelated_load_ending_at_same_address_does_not_exempt_relro(self):
        library = elf(relro_size=0x4000)
        struct.pack_into("<H", library, 56, 3)
        library.extend(struct.pack("<IIQQQQQQ", 1, 6, 0, 0x4000, 0, 0, 0x1000, 16384))
        report = self.report(apk(arm=library), 1)
        self.assertIn("LOAD 0, RELRO 1", report)

    def test_missing_relro_is_a_hardening_advisory(self):
        library = elf()
        struct.pack_into("<I", library, 120, 0)
        report = self.report(apk(arm=library), 0)
        self.assertIn("arm64-v8a PASS", report)
        self.assertIn("libexample.so: ADVISORY", report)
        self.assertIn("missing GNU_RELRO", report)

    def test_every_load_segment_is_checked(self):
        library = elf()
        struct.pack_into("<H", library, 56, 3)
        library.extend(struct.pack("<IIQQQQQQ", 1, 6, 64, 64, 0, 40, 40, 4096))
        self.assertIn("libexample.so: LOAD", self.report(apk(arm=library), 1))

    def test_zip_alignment_applies_only_to_stored_libraries(self):
        self.assertIn("libexample.so: ZIP", self.report(apk(padding=False), 1))
        self.assertIn("ZIP skipped", self.report(apk(padding=False, compressed=True), 0))
        bad = apk(arm=elf(alignment=4096), padding=False, compressed=True)
        self.assertIn("libexample.so: LOAD", self.report(bad, 1))

    def test_zip_data_offset_uses_local_padding(self):
        stream = apk()
        with zipfile.ZipFile(stream, "a") as package:
            package.getinfo("lib/arm64-v8a/libexample.so").extra = b""
            package.writestr("assets/other", "data")
        self.report(stream, 0)

    def test_duplicate_library_cannot_replace_a_failed_check(self):
        stream = apk()
        with zipfile.ZipFile(stream, "a") as package, self.assertWarns(UserWarning):
            package.writestr("lib/arm64-v8a/libexample.so", elf(alignment=4096))
        self.assertIn("duplicate native library", self.report(stream, 2))

    def test_absent_abi_is_not_a_pass(self):
        report = self.report(apk(x86=False), 2)
        self.assertIn("arm64-v8a PASS", report)
        self.assertIn("x86_64 UNVERIFIED", report)

    def test_wrong_machine_truncated_headers_and_missing_load(self):
        no_load = elf()
        struct.pack_into("<I", no_load, 64, 0)
        for library in (elf(62), elf()[:150], b"not ELF", no_load):
            with self.subTest(library=library):
                report = self.report(apk(arm=library), 2)
                self.assertIn("arm64-v8a UNVERIFIED", report)
                self.assertIn("x86_64 PASS", report)

    def test_limits_reject_input_without_extracting_libraries(self):
        with patch.object(check_alignment, "MAX_APK_BYTES", 10):
            self.assertIn("UNVERIFIED", self.report(apk(), 2))
        with patch.object(check_alignment, "MAX_NATIVE_BYTES", 10):
            self.assertIn("UNVERIFIED", self.report(apk(), 2))
        with patch.object(check_alignment, "MAX_LIBRARIES", 1):
            self.assertIn("UNVERIFIED", self.report(apk(), 2))

    def test_corrupt_archive(self):
        self.assertIn("UNVERIFIED", self.report(io.BytesIO(b"not a ZIP"), 2))
