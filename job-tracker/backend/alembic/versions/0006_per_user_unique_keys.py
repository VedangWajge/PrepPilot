"""a Sheet row id and a Gmail message id are unique for each person, not across everyone

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-31 10:00:00.000000
"""
from alembic import op


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('sheet_baseline', schema=None) as batch_op:
        batch_op.drop_constraint('uq_sheet_baseline_sheet_app_id', type_='unique')
        batch_op.create_unique_constraint('uq_sheet_baseline_owner_sheet_app_id', ['owner_id', 'sheet_app_id'])
    with op.batch_alter_table('communication', schema=None) as batch_op:
        batch_op.drop_constraint('uq_communication_gmail_message_id', type_='unique')
        batch_op.create_unique_constraint('uq_communication_owner_gmail_message_id', ['owner_id', 'gmail_message_id'])


def downgrade() -> None:
    with op.batch_alter_table('communication', schema=None) as batch_op:
        batch_op.drop_constraint('uq_communication_owner_gmail_message_id', type_='unique')
        batch_op.create_unique_constraint('uq_communication_gmail_message_id', ['gmail_message_id'])
    with op.batch_alter_table('sheet_baseline', schema=None) as batch_op:
        batch_op.drop_constraint('uq_sheet_baseline_owner_sheet_app_id', type_='unique')
        batch_op.create_unique_constraint('uq_sheet_baseline_sheet_app_id', ['sheet_app_id'])
