"""application follow-up interval

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-19 21:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('application', schema=None) as batch_op:
        batch_op.add_column(sa.Column('followup_interval_days', sa.Integer(), nullable=True))
        batch_op.create_check_constraint(
            batch_op.f('ck_application_followup_interval_days'),
            'followup_interval_days IS NULL OR followup_interval_days > 0')


def downgrade() -> None:
    with op.batch_alter_table('application', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('ck_application_followup_interval_days'), type_='check')
        batch_op.drop_column('followup_interval_days')
