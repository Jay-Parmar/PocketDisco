from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .errors import ApiError

PULSE_DURATION_MS = 24_000
START_LEAD_MS = 2_500


class PlaybackCommand(BaseModel):
    action: Literal["play", "pause", "seek"]
    expected_revision: int = Field(strict=True, ge=0, lt=2**53)
    position_ms: int | None = Field(None, strict=True, ge=0, le=PULSE_DURATION_MS)

    @model_validator(mode="after")
    def check_position(self):
        if self.action == "seek":
            if self.position_ms is None:
                raise ValueError("Seek requires a position")
        elif "position_ms" in self.model_fields_set:
            raise ValueError("Only seek accepts a position")
        return self


class Playback(BaseModel):
    item_id: Literal["generated-pulse"] = "generated-pulse"
    revision: int = 0
    status: Literal["paused", "playing"] = "paused"
    anchor_position_ms: int = 0
    anchor_server_time_ms: int = 0

    def apply(self, command: PlaybackCommand, now_ms: int) -> "Playback":
        if command.expected_revision != self.revision:
            raise ApiError(409, "conflict", "Playback changed. Check the latest position.")

        position = self.anchor_position_ms
        playing = self.status == "playing"
        if playing:
            elapsed = max(0, now_ms - self.anchor_server_time_ms)
            position = min(PULSE_DURATION_MS, position + elapsed)
            playing = position < PULSE_DURATION_MS

        if command.action == "play":
            if playing:
                raise ApiError(409, "conflict", "The room is already playing.")
            if position == PULSE_DURATION_MS:
                position = 0
            playing = True
        elif command.action == "pause":
            playing = False
        else:
            position = command.position_ms
            playing = playing and position < PULSE_DURATION_MS

        return Playback(
            revision=self.revision + 1,
            status="playing" if playing else "paused",
            anchor_position_ms=position,
            anchor_server_time_ms=now_ms + START_LEAD_MS if playing else now_ms,
        )
