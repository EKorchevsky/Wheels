from logging.config import fileConfig

from alembic import context

import backend.models  # noqa: F401  (регистрирует таблицы в Base.metadata)
from backend.database import Base, engine

if context.config.config_file_name is not None:
    fileConfig(context.config.config_file_name)

# Первые миграции проверяют текущее состояние БД, поэтому режим --sql не поддерживается
if context.is_offline_mode():
    raise RuntimeError("Offline-режим (--sql) не поддерживается: нужен доступ к БД")

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
