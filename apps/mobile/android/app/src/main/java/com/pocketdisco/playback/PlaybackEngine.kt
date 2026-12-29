package com.pocketdisco.playback

enum class BundledTrack(val id: String, val assetUri: String, val durationMs: Long) {
    PULSE("generated-pulse", "asset:///demo_pulse.m4a", 24_000),
    ELECTRIC("cc0-electric-v1", "asset:///electric.m4a", 201_273),
    MESSUP("cc0-technological-messup-v1", "asset:///technological-messup.m4a", 106_667),
    TECHNOMANIA("cc0-technomania101-v1", "asset:///technomania101.m4a", 130_307),
}

enum class EngineState { IDLE, BUFFERING, READY, ENDED }

interface PlaybackEngine {
    val state: EngineState
    val isPlaying: Boolean
    val positionMs: Long
    val durationMs: Long?
    var listener: Listener?

    fun prepare(track: BundledTrack, positionMs: Long)
    fun play()
    fun pause()
    fun seek(positionMs: Long)
    fun release()

    interface Listener {
        fun onChanged()
        fun onError()
        fun onInterrupted()
    }
}

fun interface PlaybackCancellation {
    fun cancel()
}

interface PlaybackClock {
    val nowMs: Long
    fun schedule(delayMs: Long, action: () -> Unit): PlaybackCancellation
}

data class PlaybackSnapshot(
    val itemId: String?,
    val status: String,
    val positionMs: Long,
    val durationMs: Long,
    val sampledAtMonotonicMs: Long,
    val scheduledStartMonotonicMs: Long?,
    val errorCode: String?,
)

class PlaybackFailure(val code: String, message: String) : Exception(message)
