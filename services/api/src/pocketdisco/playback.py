from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field, model_validator

from .errors import ApiError

PULSE_ID = "generated-pulse"
DURATIONS_MS = {
    PULSE_ID: 24_000,
    "cc0-electric-v1": 201_273,
    "cc0-technological-messup-v1": 106_667,
    "cc0-technomania101-v1": 130_307,
}
START_LEAD_MS = 2_500


def known_item(value: str) -> str:
    if value not in DURATIONS_MS:
        raise ValueError("Unknown playback item")
    return value


ItemId = Annotated[str, AfterValidator(known_item)]


class PlaybackCommand(BaseModel):
    action: Literal["play", "pause", "seek", "select"]
    expected_revision: int = Field(strict=True, ge=0, lt=2**53)
    position_ms: int | None = Field(None, strict=True, ge=0, le=max(DURATIONS_MS.values()))
    item_id: ItemId | None = None

    @model_validator(mode="after")
    def check_arguments(self):
        if self.action == "select":
            if self.item_id is None:
                raise ValueError("Select requires a track")
        elif "item_id" in self.model_fields_set:
            raise ValueError("Only select accepts a track")
        if self.action == "seek":
            if self.position_ms is None:
                raise ValueError("Seek requires a position")
        elif "position_ms" in self.model_fields_set:
            raise ValueError("Only seek accepts a position")
        return self


class Playback(BaseModel):
    item_id: ItemId = PULSE_ID
    revision: int = 0
    status: Literal["paused", "playing"] = "paused"
    anchor_position_ms: int = 0
    anchor_server_time_ms: int = 0

    def apply(self, command: PlaybackCommand, now_ms: int, *, test_catalog=False) -> "Playback":
        if command.expected_revision != self.revision:
            raise ApiError(409, "conflict", "Playback changed. Check the latest position.")

        if command.action == "select":
            if not test_catalog:
                raise ApiError(409, "catalog_disabled", "Track selection is unavailable.")
            return Playback(
                item_id=command.item_id, revision=self.revision + 1, anchor_server_time_ms=now_ms
            )

        duration = DURATIONS_MS[self.item_id]
        position = self.anchor_position_ms
        playing = self.status == "playing"
        if playing:
            elapsed = max(0, now_ms - self.anchor_server_time_ms)
            position = min(duration, position + elapsed)
            playing = position < duration

        if command.action == "play":
            if playing:
                raise ApiError(409, "conflict", "The room is already playing.")
            if position == duration:
                position = 0
            playing = True
        elif command.action == "pause":
            playing = False
        else:
            position = command.position_ms
            if position > duration:
                raise ApiError(422, "invalid_command", "Seek exceeds the track duration.")
            playing = playing and position < duration

        return Playback(
            item_id=self.item_id,
            revision=self.revision + 1,
            status="playing" if playing else "paused",
            anchor_position_ms=position,
            anchor_server_time_ms=now_ms + START_LEAD_MS if playing else now_ms,
        )
