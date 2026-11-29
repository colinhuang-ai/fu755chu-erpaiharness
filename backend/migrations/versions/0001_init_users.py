"""init users

Revision ID: 0001_init_users
Revises:
Create Date: 2026-11-29

"""
import sqlalchemy as sa
from alembic import op

revision = "0001_init_users"
down_revision = None
branch_labels = None
depends_on = None

ROLES = ("NVKD", "TPKD", "GD", "DIEUDO", "THUKHO", "TAIXE", "KTBH", "KTCN", "THUQUY", "KTT")


def upgrade():
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("role", sa.Enum(*ROLES, name="user_role"), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("phone", sa.String(length=20), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_users")),
        sa.UniqueConstraint("phone", name=op.f("uq_users_phone")),
    )


def downgrade():
    op.drop_table("users")
    sa.Enum(name="user_role").drop(op.get_bind(), checkfirst=True)
