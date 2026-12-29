import pytest
from pydantic import ValidationError

from pocketdisco.errors import ApiError
from pocketdisco.playback import Playback, PlaybackCommand


def command(action, revision=0, **payload):
    return PlaybackCommand(action=action, expected_revision=revision, **payload)


@pytest.mark.parametrize(
    "payload",
    [
        {"action": "seek"},
        {"action": "seek", "position_ms": -1},
        {"action": "seek", "position_ms": 201274},
        {"action": "seek", "position_ms": True},
        {"action": "seek", "position_ms": "100"},
        {"action": "play", "position_ms": 0},
        {"action": "pause", "position_ms": None},
        {"action": "play", "expected_revision": -1},
        {"action": "play", "expected_revision": False},
        {"action": "play", "expected_revision": 2**53},
        {"action": "skip"},
        {"action": "select"},
        {"action": "select", "item_id": None},
        {"action": "select", "item_id": "https://example.org/song.mp3"},
        {"action": "select", "item_id": "cc0-electric-v1", "position_ms": 0},
        {"action": "play", "item_id": "cc0-electric-v1"},
        {"action": "seek", "position_ms": 10, "item_id": "generated-pulse"},
    ],
)
def test_invalid_command(payload):
    with pytest.raises(ValidationError):
        PlaybackCommand.model_validate({"expected_revision": 0, **payload})


def test_start_pause_resume():
    initial = Playback()
    assert initial.item_id == "generated-pulse"
    assert initial.status == "paused"
    assert initial.anchor_position_ms == initial.anchor_server_time_ms == 0
    playing = initial.apply(command("play"), 1000)
    assert playing.anchor_server_time_ms == 3500
    assert playing.status == "playing"
    assert playing.apply(command("pause", 1), 3000).anchor_position_ms == 0
    paused = playing.apply(command("pause", 1), 4000)
    assert paused.anchor_position_ms == 500
    assert paused.anchor_server_time_ms == 4000
    assert paused.status == "paused"
    resumed = paused.apply(command("play", 2), 10000)
    assert resumed.anchor_position_ms == 500
    assert resumed.anchor_server_time_ms == 12500
    assert resumed.revision == 3


def test_seek_preserves_transport_and_schedules_playing_only():
    paused = Playback().apply(command("seek", position_ms=2200), 1000)
    assert paused.status == "paused"
    assert paused.anchor_position_ms == 2200
    assert paused.anchor_server_time_ms == 1000
    playing = paused.apply(command("play", 1), 1000)
    seek = playing.apply(command("seek", 2, position_ms=1000), 5000)
    assert seek.status == "playing"
    assert seek.anchor_position_ms == 1000
    assert seek.anchor_server_time_ms == 7500
    ended = seek.apply(command("seek", 3, position_ms=24000), 8000)
    assert ended.status == "paused"
    assert ended.anchor_position_ms == 24000


def test_replay_and_seek_after_natural_end():
    playing = Playback().apply(command("play"), 1000)
    assert playing.apply(command("pause", 1), 30000).anchor_position_ms == 24000
    seek = playing.apply(command("seek", 1, position_ms=5000), 27500)
    assert seek.status == "paused"
    replay = playing.apply(command("play", 1), 27500)
    assert replay.status == "playing"
    assert replay.anchor_position_ms == 0
    assert replay.anchor_server_time_ms == 30000


def test_stale_command_cannot_override_newer_timeline():
    playing = Playback().apply(command("play"), 1000)
    with pytest.raises(ApiError) as error:
        playing.apply(command("pause"), 4100)
    assert error.value.code == "conflict"


@pytest.mark.parametrize(
    ("item_id", "duration"),
    [
        ("generated-pulse", 24_000),
        ("cc0-electric-v1", 201_273),
        ("cc0-technological-messup-v1", 106_667),
        ("cc0-technomania101-v1", 130_307),
    ],
)
def test_selection_resets_playback_and_uses_the_selected_duration(item_id, duration):
    playing = Playback().apply(command("play"), 1000)
    selected = playing.apply(command("select", 1, item_id=item_id), 8000, test_catalog=True)
    assert selected.status == "paused"
    assert selected.item_id == item_id
    assert selected.anchor_position_ms == 0
    assert selected.anchor_server_time_ms == 8000
    seek = selected.apply(command("seek", 2, position_ms=duration - 500), 9000)
    resumed = seek.apply(command("play", 3), 10000)
    assert resumed.item_id == item_id
    assert resumed.anchor_position_ms == duration - 500
    end = resumed.apply(command("pause", 4), 13100)
    assert end.anchor_position_ms == duration
    replay = end.apply(command("play", 5), 14000)
    assert replay.item_id == item_id
    assert replay.anchor_position_ms == 0
    assert replay.status == "playing"


def test_seek_limit_depends_on_current_item():
    with pytest.raises(ApiError) as error:
        Playback().apply(command("seek", position_ms=24001), 0)
    assert error.value.code == "invalid_command"


def test_catalog_is_off_by_default():
    with pytest.raises(ApiError) as error:
        Playback().apply(command("select", item_id="cc0-electric-v1"), 0)
    assert error.value.code == "catalog_disabled"
