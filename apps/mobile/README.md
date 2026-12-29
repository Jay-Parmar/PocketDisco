# PocketDisco Android

React Native 0.87.1, TypeScript, Android 7 or newer. Target SDK 36.

```powershell
npm ci
npm test -- --runInBand
npm run typecheck
npm run lint
cd android
./gradlew assembleInternal
```

The internal build bundles JavaScript and uses a debug signing key. It is only
for local testing. The release build does not use a debug key or permit HTTP.
Set `POCKETDISCO_API_URL` as an environment variable or a Gradle project
property for a Play build. Use the HTTPS origin only, with a public DNS
name and optional port. The project property wins if both are supplied.
The address check validates syntax, not DNS, TLS or WebSocket connectivity.

Run `./gradlew :app:verifyReleaseApiOrigin` to check the configured origin.
`:app:bundleRelease` requires it before packaging. Without a setting, lint and
unsigned APK checks still use `https://api.invalid` and cannot reach rooms.
The internal build keeps its separate USB route. Configure upload signing
separately. Do not commit signing keys or credentials.

## Phone and emulator

Start the API using [its local-test instructions](../../services/api/README.md).
Set `JAVA_HOME` to JDK 17 and `ANDROID_HOME` to the Android SDK. This workspace
keeps tools and caches under `.local-tools/` at the repository root. Use Node
24.21.0. The build compiles against SDK 37 and targets SDK 36.

The internal package is `com.pocketdisco.internal`. Install
`android/app/build/outputs/apk/internal/app-internal.apk` with `adb install -r`.
For each selected device, run `adb reverse tcp:8000 tcp:8000`. The app defaults
to `http://127.0.0.1:8000`; no Metro server is needed for this variant.

For the deployed server, keep an SSH loopback tunnel running on PC port 18080
and map device port 8000 to that port instead. Inspect existing mappings first;
do not replace another test's mapping. The [deployment checkpoint](../../docs/11-deployment-proposal.md)
records this private route and the separate public HTTPS gate. Disconnecting
USB or stopping the tunnel makes this development address unreachable.

The internal server selection is saved securely before guest sign-in, including
across process restarts and expired sessions. Changing servers never carries
the previous server's credentials to the new address. A confirmed reconnect
clears its old connection error without hiding storage or chat failures.

[The smoke loops](../../tools/mobile_e2e/README.md) cover two-device local tests
and a three-device deployed-backend run with explicit device selection.
Local SQLite tests are separate from the real PostgreSQL/Redis CI job.
For a [shared playback test](../../docs/08-mobile-alpha.md#shared-playback-increment),
use the updated API and two clients in one private room. Open Audio on both
devices and choose **Join room audio**. Wait for both to be ready. On the
host, tap **Play for everyone**. Check pause, seek and replay. Stop listening
on one device, then rejoin mid-track to check catch-up. Keep both foregrounded.
The offline Welcome sound check and local preview play on one device only.

### Music in a test room

Start the test API with `POCKETDISCO_TEST_CATALOG=true` and use matching
internal builds. In **Audio**, the host can **Choose track**. Try a song
from the [bundled catalog](../../assets/test-audio/README.md), wait for
both phones to prepare, then play. Change tracks during playback and check
that both pause at zero before the next host start. Tap the credit to open
the creator's source page. See [the contract](../../docs/08-mobile-alpha.md#internal-music-test).

## Nearby audio test

Debug and internal builds show a `Nearby audio (test)` card inside a connected
room on Android 10 or newer. It opens the [shared capture lab engine](../../experiments/android-capture-relay/core/README.md),
not a second relay implementation. Android 7 through 9 keep the room app and
local preview, but cannot open this test.

This is a separate nearby session with its own 128-bit code and paired Bluetooth
devices. Internet room membership does not grant or restrict nearby admission.
Share only authorized audio; Android consent and source capture policies still
apply. The room connection pauses during the native handoff and reconnects on
return. Back, returning to the room and leaving the room stop nearby audio.

Release builds use a disabled bridge and do not depend on the nearby library.
They contain no capture Activity, capture service or experiment permissions.
The generated-audio preview below remains separate and unchanged.

## Local audio preview

The room's audio card plays the bundled 24-second `generated-pulse` test clip
on this phone only. Joining or becoming ready never starts audio. Play, pause,
five-second seeks and replay use the Kotlin Media3 adapter. Seeking pauses;
resuming always needs another tap. Leaving the room releases the player.

The sound check accepts only the demo. The room player also accepts the
internal test catalog on supported builds. Neither accepts arbitrary URLs or files.
It waits for decoder readiness, schedules against Android's monotonic clock,
and cancels pending starts on pause, seek, backgrounding, interruption or
disconnect. Preparation times out after ten seconds. A callback more than
250 ms late stops with an error instead of starting late. These are control
limits, not a measured output-latency or synchronization guarantee.

The [portable contract](../../packages/domain/src/playback.ts) reports native
playhead observations and capabilities. JavaScript polls observations for the
UI; it does not run the start timer. Room playback maps server anchors to
the native clock. Acoustic verification remains a separate test.

[Audio provenance and generation checks](../../tools/demo_audio/README.md)
are separate from the reviewed CC0 catalog. Media3 is pinned to
[1.11.1](https://developer.android.com/jetpack/androidx/releases/media3).
The player follows Android's [single-thread access rules](https://developer.android.com/media/media3/exoplayer/hello-world)
and [automatic audio-focus handling](https://developer.android.com/media/optimize/audio-focus).

## Security and release boundary

Guest credentials and the saved invite are encrypted with an Android Keystore
key. Writes are serialized and checked before leaving or switching servers.
Session preferences are excluded from cloud backup and device transfer. This
does not provide account recovery after uninstall or device loss.

Without a configured endpoint, unsigned release APKs use `https://api.invalid`
for build checks only. Release bundles require `POCKETDISCO_API_URL`.
Signing, privacy, deletion, retention and moderation remain open.

On 2026-10-07, `npm audit` reports 53 affected dependency entries across two
upstream advisories: [braces](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)
and [sprintf-js](https://github.com/advisories/GHSA-hp3w-g68c-fv3c). Their latest
stable versions are still affected. Do not force-downgrade React Native to
satisfy the audit. Review exposure and available fixes before release, and do
not expose Metro or other development tooling to untrusted networks.

Remaining lint warnings include React Native compatibility settings, template
resource references, and intentional checked preference commits on a worker
thread. Internal and release lint currently have no errors.

The [delivery checkpoint](../../docs/10-mobile-checkpoint.md) records a separate
native RELRO alignment finding. A successful build and ZIP alignment check do
not establish 16 KiB-device compatibility.
