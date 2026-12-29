import asyncio
import time
from uuid import uuid4

import pytest
from sqlalchemy import select

from pocketdisco.auth import Auth
from pocketdisco.errors import ApiError
from pocketdisco.live import MemoryLive
from pocketdisco.models import Invite, Message
from pocketdisco.playback import Playback, PlaybackCommand
from pocketdisco.rooms import Rooms


@pytest.fixture
async def room_setup(database, settings):
    auth = Auth(database, settings)
    host = await auth.guest("Mira")
    friend = await auth.guest("Sam")
    identities = [await auth.authenticate(item.access_token) for item in (host, friend)]
    live = MemoryLive(settings)
    rooms = Rooms(database, live, settings)
    snapshot, invite = await rooms.create(identities[0], "Friday night")
    return rooms, live, identities[0], identities[1], snapshot, invite


async def test_create_private_room(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    assert snapshot.name == "Friday night"
    assert snapshot.provider == "generated_demo"
    assert snapshot.playback == Playback()
    assert snapshot.host_id == host.user_id
    assert snapshot.revision == 1
    assert len(invite) == 12
    assert snapshot.members[0].role == "host"
    assert not snapshot.members[0].connected
    assert "test_catalog" not in snapshot.model_dump()


async def test_room_requires_membership(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    for action in (
        rooms.snapshot(friend, snapshot.room_id),
        rooms.leave(friend, snapshot.room_id),
        rooms.set_ready(friend, snapshot.room_id, True),
        rooms.chat(friend, snapshot.room_id, str(uuid4()), "No access"),
    ):
        with pytest.raises(ApiError) as error:
            await action
        assert error.value.code == "not_a_member"


async def test_join_is_idempotent_and_case_insensitive(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    joined = await rooms.join(friend, " " + invite.lower() + " ")
    again = await rooms.join(friend, invite)
    assert joined.revision == 2 == again.revision
    assert len(again.members) == 2


async def test_expired_invite_cannot_join(room_setup, database):
    rooms, live, host, friend, snapshot, invite = room_setup
    async with database.transaction() as db:
        record = await db.scalar(select(Invite))
        record.expires_at_ms = 0
    with pytest.raises(ApiError) as error:
        await rooms.join(friend, invite)
    assert error.value.code == "invite_unavailable"


async def test_host_leave_transfers_to_remaining_member(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    await rooms.join(friend, invite)
    await rooms.leave(host, snapshot.room_id)
    result = await rooms.snapshot(friend, snapshot.room_id)
    assert result.host_id == friend.user_id
    assert result.members[0].role == "host"
    assert result.revision == 3


async def test_last_member_leave_closes_room(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    await rooms.leave(host, snapshot.room_id)
    with pytest.raises(ApiError) as error:
        await rooms.join(friend, invite)
    assert error.value.code == "room_unavailable"


async def test_readiness_requires_connection_and_resets_on_disconnect(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    with pytest.raises(ApiError) as error:
        await rooms.set_ready(host, snapshot.room_id, True)
    assert error.value.code == "not_connected"
    await rooms.connect(host, snapshot.room_id, "one")
    ready = await rooms.set_ready(host, snapshot.room_id, True)
    assert ready.members[0].ready
    repeated = await rooms.set_ready(host, snapshot.room_id, True)
    assert repeated.revision == ready.revision
    await rooms.disconnect(host, snapshot.room_id, "one")
    result = await rooms.snapshot(host, snapshot.room_id)
    assert not result.members[0].ready
    assert not result.members[0].connected


async def test_expired_presence_changes_snapshot_revision(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    connected = await rooms.connect(host, snapshot.room_id, "one")
    live.connections[snapshot.room_id][f"{host.user_id}:one"] = time.monotonic() - 1
    expired = await rooms.snapshot(host, snapshot.room_id)
    assert expired.revision > connected.revision
    assert not expired.members[0].connected


async def test_playback_ready_does_not_follow_reconnect(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    connected = await rooms.connect(host, room_id, "one")
    ready = await rooms.set_playback_ready(host, room_id, "one", True)
    assert ready.members[0].playback_ready
    assert not ready.members[0].ready
    assert ready.revision > connected.revision
    repeated = await rooms.set_playback_ready(host, room_id, "one", True)
    assert repeated.revision == ready.revision
    await rooms.connect(host, room_id, "two")
    await rooms.disconnect(host, room_id, "one")
    fresh = await rooms.snapshot(host, room_id)
    assert not fresh.members[0].playback_ready
    assert fresh.revision > ready.revision
    with pytest.raises(ApiError) as error:
        await rooms.set_playback_ready(host, room_id, "one", True)
    assert error.value.code == "not_connected"


async def test_playback_host_must_prepare_the_controlling_connection(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.connect(host, room_id, "one")
    await rooms.connect(host, room_id, "two")
    await rooms.set_ready(host, room_id, True)
    await rooms.set_playback_ready(host, room_id, "two", True)
    play = PlaybackCommand(action="play", expected_revision=0)
    with pytest.raises(ApiError) as error:
        await rooms.control(host, room_id, "one", str(uuid4()), play)
    assert error.value.code == "playback_not_ready"
    assert (await rooms.snapshot(host, room_id)).playback == Playback()


async def test_select_clears_only_audio_readiness_once(room_setup, settings):
    settings.test_catalog = True
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.join(friend, invite)
    for user, connection in ((host, "one"), (host, "two"), (friend, "three")):
        await rooms.connect(user, room_id, connection)
        await rooms.set_ready(user, room_id, True)
        await rooms.set_playback_ready(user, room_id, connection, True)
    command_id = str(uuid4())
    track = "cc0-technomania101-v1"
    select_track = PlaybackCommand(action="select", expected_revision=0, item_id=track)
    with pytest.raises(ApiError) as error:
        await rooms.control(friend, room_id, "three", command_id, select_track)
    assert error.value.code == "host_only"
    selected = await rooms.control(host, room_id, "one", command_id, select_track)
    assert selected.test_catalog == "pocketdisco-cc0-test-v1"
    assert selected.playback.item_id == track
    assert all(m.ready and not m.playback_ready for m in selected.members)
    play = PlaybackCommand(action="play", expected_revision=1)
    with pytest.raises(ApiError) as error:
        await rooms.control(host, room_id, "one", str(uuid4()), play)
    assert error.value.code == "playback_not_ready"
    with pytest.raises(ApiError) as error:
        await rooms.set_playback_ready(friend, room_id, "three", True)
    assert error.value.code == "conflict"
    armed = await rooms.set_playback_ready(host, room_id, "one", True, track)
    assert await rooms.control(host, room_id, "one", command_id, select_track) == armed
    started = await rooms.control(host, room_id, "one", str(uuid4()), play)
    assert started.playback.status == "playing"
    assert started.playback.item_id == track
    stopped = await rooms.set_playback_ready(host, room_id, "one", False)
    assert not any(m.playback_ready for m in stopped.members)
    switched = await rooms.control(
        host,
        room_id,
        "one",
        str(uuid4()),
        PlaybackCommand(action="select", expected_revision=2, item_id="generated-pulse"),
    )
    assert switched.playback.status == "paused"
    assert switched.playback.item_id == "generated-pulse"


async def test_disabling_catalog_reverts_existing_test_rooms_to_paused_pulse(room_setup, settings):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.connect(host, room_id, "one")
    select_track = PlaybackCommand(action="select", expected_revision=0, item_id="cc0-electric-v1")
    with pytest.raises(ApiError) as error:
        await rooms.control(host, room_id, "one", str(uuid4()), select_track)
    assert error.value.code == "catalog_disabled"
    settings.test_catalog = True
    selection_id = str(uuid4())
    await rooms.control(host, room_id, "one", selection_id, select_track)
    await rooms.set_playback_ready(host, room_id, "one", True, select_track.item_id)
    play = PlaybackCommand(action="play", expected_revision=1)
    started = await rooms.control(host, room_id, "one", str(uuid4()), play)
    settings.test_catalog = False
    recovered = Rooms(rooms.database, MemoryLive(settings), settings)
    fresh = await recovered.connect(host, room_id, "two")
    assert fresh.playback == Playback(revision=started.playback.revision)
    assert "test_catalog" not in fresh.model_dump()
    assert await recovered.control(host, room_id, "two", selection_id, select_track) == fresh
    with pytest.raises(ApiError) as error:
        await recovered.set_playback_ready(host, room_id, "two", True, select_track.item_id)
    assert error.value.code == "conflict"
    await recovered.set_playback_ready(host, room_id, "two", True)
    play = PlaybackCommand(action="play", expected_revision=fresh.playback.revision)
    pulse = await recovered.control(host, room_id, "two", str(uuid4()), play)
    assert pulse.playback.item_id == "generated-pulse"
    assert pulse.playback.anchor_position_ms == 0
    assert pulse.playback.status == "playing"


async def test_playback_recovers_after_host_handoff(room_setup, database, settings):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.connect(host, room_id, "one")
    await rooms.set_playback_ready(host, room_id, "one", True)
    play = PlaybackCommand(action="play", expected_revision=0)
    started = await rooms.control(host, room_id, "one", str(uuid4()), play)
    assert started.playback.revision == 1
    assert started.playback.status == "playing"
    late = await rooms.join(friend, invite)
    assert late.playback == started.playback
    await rooms.connect(friend, room_id, "two")
    pause = PlaybackCommand(action="pause", expected_revision=1)
    with pytest.raises(ApiError) as error:
        await rooms.control(friend, room_id, "two", str(uuid4()), pause)
    assert error.value.code == "host_only"
    await rooms.leave(host, room_id)
    recovered = Rooms(database, MemoryLive(settings), settings)
    saved = await recovered.connect(friend, room_id, "three")
    assert saved.playback == started.playback
    paused = await recovered.control(friend, room_id, "three", str(uuid4()), pause)
    assert paused.playback.status == "paused"
    assert paused.playback.revision == 2


async def test_playback_idempotent_after_newer_seek(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.connect(host, room_id, "one")
    await rooms.set_playback_ready(host, room_id, "one", True)
    command_id = str(uuid4())
    play = PlaybackCommand(action="play", expected_revision=0)
    results = await asyncio.gather(
        *(rooms.control(host, room_id, "one", command_id, play) for _ in range(3))
    )
    assert len({result.revision for result in results}) == 1
    assert all(result.playback.revision == 1 for result in results)
    seek = PlaybackCommand(action="seek", expected_revision=1, position_ms=5000)
    latest = await rooms.control(host, room_id, "one", str(uuid4()), seek)
    assert latest.playback.anchor_position_ms == 5000
    assert latest.playback.status == "playing"
    assert await rooms.control(host, room_id, "one", command_id, play) == latest


async def test_concurrent_controls_commit_once(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    room_id = snapshot.room_id
    await rooms.connect(host, room_id, "one")
    actions = [
        PlaybackCommand(action="seek", expected_revision=0, position_ms=point)
        for point in (2000, 5000)
    ]
    results = await asyncio.gather(
        *(rooms.control(host, room_id, "one", str(uuid4()), action) for action in actions),
        return_exceptions=True,
    )
    assert [error.code for error in results if isinstance(error, ApiError)] == ["conflict"]
    assert (await rooms.snapshot(host, room_id)).playback.revision == 1


async def test_duplicate_chat_is_inserted_once(room_setup, database):
    rooms, live, host, friend, snapshot, invite = room_setup
    command_id = str(uuid4())
    results = await asyncio.gather(
        rooms.chat(host, snapshot.room_id, command_id, "Hello"),
        rooms.chat(host, snapshot.room_id, command_id, "Different body"),
    )
    assert results[0].revision == results[1].revision == 2
    async with database.sessions() as db:
        assert len((await db.scalars(select(Message))).all()) == 1


async def test_chat_dedup_is_per_sender(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    await rooms.join(friend, invite)
    command_id = str(uuid4())
    await rooms.chat(host, snapshot.room_id, command_id, "Hello")
    result = await rooms.chat(friend, snapshot.room_id, command_id, "Hi")
    assert len(result.messages) == 2


async def test_snapshot_bounds_chat_to_latest_fifty(room_setup):
    rooms, live, host, friend, snapshot, invite = room_setup
    for index in range(55):
        live.rates.clear()
        result = await rooms.chat(host, snapshot.room_id, str(uuid4()), f"Message {index}")
    assert len(result.messages) == 50
    assert result.messages[-1].body == "Message 54"
    assert "Message 0" not in {message.body for message in result.messages}


async def test_messages_with_equal_timestamps_keep_commit_order(room_setup, monkeypatch):
    rooms, live, host, friend, snapshot, invite = room_setup
    monkeypatch.setattr("pocketdisco.rooms.now_ms", lambda: 1234)
    for index in range(12):
        result = await rooms.chat(host, snapshot.room_id, str(uuid4()), str(index))
    assert [message.body for message in result.messages] == [str(index) for index in range(12)]


async def test_room_capacity_is_atomic(room_setup, database, settings):
    rooms, live, host, friend, snapshot, invite = room_setup
    auth = Auth(database, settings)
    for index in range(23):
        guest = await auth.guest(str(index))
        await rooms.join(await auth.authenticate(guest.access_token), invite)
    another = await auth.guest("Another")
    another_identity = await auth.authenticate(another.access_token)
    results = await asyncio.gather(
        rooms.join(friend, invite), rooms.join(another_identity, invite), return_exceptions=True
    )
    assert sum(isinstance(result, ApiError) for result in results) == 1
    assert len((await rooms.snapshot(host, snapshot.room_id)).members) == 25
