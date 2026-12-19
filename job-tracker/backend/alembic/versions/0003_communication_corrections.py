"""communication corrections

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-19 18:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('communication', schema=None) as batch_op:
        batch_op.add_column(sa.Column('corrects_id', sa.String(length=36), nullable=True))
        batch_op.create_index(batch_op.f('ix_communication_corrects_id'), ['corrects_id'], unique=False)
        batch_op.create_foreign_key(batch_op.f('fk_communication_corrects_id_communication'), 'communication', ['corrects_id'], ['id'])


def downgrade() -> None:
    with op.batch_alter_table('communication', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_communication_corrects_id_communication'), type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_communication_corrects_id'))
        batch_op.drop_column('corrects_id')
