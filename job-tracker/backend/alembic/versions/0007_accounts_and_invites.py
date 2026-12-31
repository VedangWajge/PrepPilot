"""accounts: a Google address on each user, the admin flag, and the invite list

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-31 11:00:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('user', schema=None) as batch_op:
        batch_op.add_column(sa.Column('email', sa.String(length=320), nullable=True))
        batch_op.add_column(sa.Column('is_admin', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch_op.add_column(sa.Column('disabled_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('last_login_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.create_unique_constraint(batch_op.f('uq_user_email'), ['email'])
        batch_op.create_check_constraint(batch_op.f('ck_user_email_is_lower_case'), 'email IS NULL OR email = lower(email)')
    # The owner is the oldest user: the one who held all the data before there were accounts.
    user = sa.table('user', sa.column('id', sa.String), sa.column('created_at', sa.DateTime),
                    sa.column('is_admin', sa.Boolean))
    first = sa.select(user.c.id).order_by(user.c.created_at, user.c.id).limit(1).scalar_subquery()
    op.execute(user.update().where(user.c.id == first).values(is_admin=True))
    op.create_table('invite',
    sa.Column('email', sa.String(length=320), nullable=False),
    sa.Column('invited_by', sa.String(length=36), nullable=True),
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('email = lower(email)', name=op.f('ck_invite_email_is_lower_case')),
    sa.ForeignKeyConstraint(['invited_by'], ['user.id'], name=op.f('fk_invite_invited_by_user')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_invite')),
    sa.UniqueConstraint('email', name=op.f('uq_invite_email'))
    )


def downgrade() -> None:
    op.drop_table('invite')
    with op.batch_alter_table('user', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('ck_user_email_is_lower_case'), type_='check')
        batch_op.drop_constraint(batch_op.f('uq_user_email'), type_='unique')
        batch_op.drop_column('last_login_at')
        batch_op.drop_column('disabled_at')
        batch_op.drop_column('is_admin')
        batch_op.drop_column('email')
