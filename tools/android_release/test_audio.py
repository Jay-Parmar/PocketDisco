import io
import unittest
import zipfile
from pathlib import Path

from check_audio import check_audio

ROOT = Path(__file__).resolve().parents[2]
PULSE = "assets/demo_pulse.m4a"
ELECTRIC = "assets/electric.m4a"


def apk(files):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return data


class AudioPackagingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pulse = ROOT / "apps/mobile/android/app/src/main/assets/demo_pulse.m4a"
        cls.release = {PULSE: pulse.read_bytes()}
        cls.internal = cls.release | {
            f"assets/{path.name}": path.read_bytes()
            for path in (ROOT / "assets/test-audio").glob("*.m4a")
        }

    def test_variant_contents(self):
        for variant in ("debug", "internal"):
            check_audio(apk(self.internal), variant)
            with self.assertRaisesRegex(ValueError, "missing"):
                check_audio(apk(self.release), variant)
        check_audio(apk(self.release), "release")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            check_audio(apk(self.internal), "release")

    def test_missing_or_modified_pulse(self):
        for files in ({}, {PULSE: b"wrong"}):
            with self.assertRaisesRegex(ValueError, "demo_pulse"):
                check_audio(apk(files), "release")

    def test_same_size_is_not_a_match(self):
        changed = bytes(len(self.internal[ELECTRIC]))
        with self.assertRaisesRegex(ValueError, "electric"):
            check_audio(apk(self.internal | {ELECTRIC: changed}), "internal")
        check_audio(apk(self.release | {"classes.dex": changed}), "release")

    def test_renamed_copy_outside_assets(self):
        data = apk(self.release)
        with zipfile.ZipFile(data, "a", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("res/raw/sample.bin", self.internal[ELECTRIC])
        with self.assertRaisesRegex(ValueError, "sample.bin"):
            check_audio(data, "release")

    def test_duplicate_and_extra_tracks(self):
        data = apk(self.internal)
        with zipfile.ZipFile(data, "a") as archive, self.assertWarns(UserWarning):
            archive.writestr(ELECTRIC, self.internal[ELECTRIC])
        with self.assertRaisesRegex(ValueError, "electric"):
            check_audio(data, "internal")
        for name in ("assets/other.m4a", "assets/catalog.json"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "unexpected"):
                check_audio(apk(self.internal | {name: b"extra"}), "debug")
