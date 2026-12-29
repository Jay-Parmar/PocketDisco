"""Store the latest timeline and command history per room."""

import sqlalchemy as sa
from alembic import op

revision = "0002_playback_commits"
down_revision = "0001_private_rooms"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "playback_commits",
        sa.Column("room_id", sa.String(36), sa.ForeignKey("rooms.id"), primary_key=True),
        sa.Column("revision", sa.BigInteger(), primary_key=True),
        sa.Column("command_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("item_id", sa.String(64), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("anchor_position_ms", sa.BigInteger(), nullable=False),
        sa.Column("anchor_server_time_ms", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("room_id", "command_id", name="uq_playback_command"),
    )


def downgrade():
    op.drop_table("playback_commits")
