# Decisions and open questions

## Decisions recorded now

| Decision | Reason |
|---|---|
| Android first, foreground first | Reduces lifecycle variables and matches the desired first platform |
| Android product development authorized on 2026-10-07 | Private-room implementation can proceed while acoustic and rights gates remain open for release |
| Desktop work paused on 2026-10-07 | Current priority is the end-to-end Android product and UI |
| Separate capture relay lab authorized on 2026-10-12 | Test explicit-consent capture and bounded relaying with generated audio; keep product architecture and provider approval gates unchanged. See the [checkpoint](12-capture-relay-checkpoint.md) for evidence and open hardware tests |
| Synchronized nearby capture requested on 2026-10-12 | Add a shared receiver timeline and an internal mobile entry for private nearby sessions. The owner selected installed-app capture as the desired source. This does not authorize catalog redistribution, change source-app capture rules, or complete Internet-room playback. See [the sync milestone](13-synchronized-capture.md) |
| React Native UI + Kotlin playback core | Uses current skills without putting precise scheduling on JavaScript timers |
| FastAPI modular monolith | Familiar stack and adequate for MVP; easier correctness than early services |
| PostgreSQL + Redis | Durable product data plus low-latency expiring room state/fan-out |
| Owner-managed backend host | The owner selected their existing server instead of a paid hosting provider; deployment requires verified access and HTTPS ingress |
| Isolated native services on the selected host | Reuse installed PostgreSQL 16 binaries for a separate cluster, with dedicated Redis 7.4 and API processes; leave the existing applications unchanged and test PostgreSQL 16 alongside 17 |
| Provider-neutral playback interface | Provider capability and permission vary; Windows can add another implementation |
| Owned/licensed audio proves sync | Removes provider jitter/policy from the core technical experiment |
| Private rooms before discovery | Avoids premature moderation, spam, and child-safety scope |
| Text before voice | Voice competes for audio focus and raises WebRTC/provider-mixing issues |
| No Spotify implementation yet | Current policy directly conflicts with the core use case |
| YouTube trials send controls only | Each visible official player fetches its own media; PocketDisco never handles YouTube media bytes or media URLs |
| No cross-provider matching in MVP | Matching is unreliable and introduces additional policy conflicts |
| Run a native Windows audio proof early | Endpoint fanout and clock behavior must be measured before choosing the final Windows product shell |
| Windows application fanout uses controlled audio only | Provider-controlled audio cannot be captured or duplicated into selected endpoints |
| Android multi-output is capability-gated | Third-party apps cannot guarantee two arbitrary Bluetooth routes; use a system-managed group when available and keep dual-track routing experimental |
| Application fanout requires controlled audio | Provider-controlled players such as YouTube do not expose media bytes for duplication |

## Product questions to answer through prototypes/interviews

1. Is the primary experience remote friends on headphones, or multiple phone speakers in one physical place? The latency and echo problem differs greatly.
2. Does “talk” mean text chat, voice chat, or only that phones communicate over the internet?
3. Must playback continue with the screen off? If yes, YouTube cannot satisfy the requirement via its embedded API.
4. Are rooms private friends-only, discoverable/public, or both?
5. Who can control playback: host only, moderators, voting, or democratic queue?
6. Is this intended to make money? Spotify streaming currently cannot be a commercial integration; Apple also restricts monetizing access.
7. What countries and age groups launch first? Catalog, privacy, child safety, and music/public-performance rights differ.
8. What room size matters: 5, 25, 100, or thousands? A party app and a broadcast product have different rights and architecture.

These do not block the two-phone sync proof. Defaults for the proof: remote/private adult friends, host controls, text only, foreground, built-in/wired audio, maximum five devices.

## Technical questions the proof must measure

- Media3 scheduled-start accuracy across representative Android devices
- Audible latency difference versus reported player position
- Bluetooth latency variance and whether manual delay is usable
- Lead time needed to reach a reliable ready state on mobile data
- WebView IFrame control/position precision and advertisement divergence
- How Android backgrounding, Doze, audio focus, and network handoff affect the room socket
- Whether native correction creates audible artifacts
- Whether Windows Shared Audio is available on the target PC and accessories
- Whether two Windows render endpoints stay acoustically aligned for ten minutes
- Which Windows product shell follows the native proof
- Whether target Android devices expose a system-managed shared output route
- Whether two public `AudioTrack` routes remain distinct and acoustically aligned on tested hardware

## External questions

- Will Spotify provide written approval/partner access for private interactive rooms despite the current prohibited-app example?
- Does Apple approve coordinating independently authorized MusicKit playback across users, and what business model is permitted?
- Will YouTube confirm that room-wide scheduled IFrame commands are compliant when every viewer explicitly opts in and the visible players/ads remain untouched?
- What exact test-audio license covers simultaneous on-demand streams to participants in launch territories?

## Naming note

“PocketDisco” is the chosen project name but has not received formal trademark clearance. Before public use, search app stores, domains, trademarks, and provider branding rules. Do not use branding that implies endorsement by a music provider.
