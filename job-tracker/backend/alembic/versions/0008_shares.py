"""shares: one person lets another look at their tracker, read-only

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-31 12:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('share',
    sa.Column('sharer_id', sa.String(length=36), nullable=False),
    sa.Column('email', sa.String(length=320), nullable=False),
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('email = lower(email)', name=op.f('ck_share_email_is_lower_case')),
    sa.ForeignKeyConstraint(['sharer_id'], ['user.id'], name=op.f('fk_share_sharer_id_user')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_share')),
    sa.UniqueConstraint('sharer_id', 'email', name='uq_share_sharer_email')
    )
    with op.batch_alter_table('share', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_share_email'), ['email'], unique=False)
        batch_op.create_index(batch_op.f('ix_share_sharer_id'), ['sharer_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('share', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_share_sharer_id'))
        batch_op.drop_index(batch_op.f('ix_share_email'))
    op.drop_table('share')
