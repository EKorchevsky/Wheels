from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Формат: postgresql://пользователь:пароль@хост:порт/имя_базы
DATABASE_URL = "postgresql://postgres:123789@localhost:5432/dnd_shop"

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()