# Android release checks

## Packaged manifest

Run from the repository root with the Android SDK command-line tools on PATH:

```sh
apkanalyzer manifest print apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk |
  python tools/android_release/check_manifest.py
```

Check the merged permissions in the APK, including those added by dependencies.
The release app needs Internet access. New permissions, services and custom
network policies require review. Backups, cleartext traffic, debugging and
test-only mode must be off.
The internal Bluetooth and capture build should fail this check.

## Audio packaging

Run from the repository root:

```sh
python tools/android_release/check_audio.py internal apps/mobile/android/app/build/outputs/apk/internal/app-internal.apk
python tools/android_release/check_audio.py release apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
```

Both variants must contain the original sound check. Internal also needs
the three catalog hashes. Release rejects those files, including renamed
byte-for-byte copies. This checks the APK, not Play-generated splits.

## 16 KiB preflight

From the repository root, check a locally built universal APK with Python 3.10+:

```sh
python -m unittest discover -s tools/android_release -v
python tools/android_release/check_alignment.py apps/mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
```

The checker reads native libraries in memory. It expects both `arm64-v8a`
and `x86_64`. For each library it checks ELF LOAD alignment and offset
congruence, the GNU_RELRO end address, and the ZIP data offset. Deflated
libraries skip the ZIP offset check only.

Under [Android's RELRO rules](https://developer.android.com/guide/practices/page-sizes#check-relro-security-flag),
GNU_RELRO can end on a 16 KiB boundary or at the same address as the end of
its containing LOAD segment. A missing GNU_RELRO raises a hardening advisory
but does not fail alignment. Keep RELRO enabled.

- `0`: all applicable static checks passed.
- `1`: at least one library failed alignment.
- `2`: incomplete inspection, including missing ABIs or LOAD segments, duplicate
  libraries, invalid archives or exceeded limits. This takes precedence over
  code 1. The limits are 256 MiB per APK, 512 native libraries and 128 MiB of
  native data across both ABIs.

This checks the [project's alignment criteria](../../docs/10-mobile-checkpoint.md#additional-android-compatibility-finding).
It does not inspect Play-generated splits or prove that a phone with 16 KiB
pages can install, start and play audio. Test those separately.
