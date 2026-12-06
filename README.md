# DnD 5e Shop Manager (Wheels)

Веб-приложение для управления магическими лавками в D&D 5e: генерация витрины, симуляция покупок NPC и караванов поставок, откат дней по снимкам, спецзаказы, чёрный список лавки и глобальный каталог предметов с импортом/экспортом JSON.

## Архитектура

Проект состоит из трёх логических частей:

- **PostgreSQL** (`:5432`) — база данных (`dnd_shop`).
- **Backend** (`backend/`, FastAPI + SQLAlchemy, `:8000`) — REST API, бизнес-логика симуляции и работа с БД.
- **Frontend** (`frontend/`, Next.js + TypeScript + Tailwind CSS, `:3000`) — интерфейс витрины (`/`) и каталога (`/catalog`). Запросы с браузера идут на `/api/*`, а Next.js проксирует их на `BACKEND_URL`.

```text
Wheels/
├── .env.example            # Шаблон переменных окружения
├── alembic.ini             # Настройки Alembic
├── backend/
│   ├── __init__.py
│   ├── database.py         # Подключение к PostgreSQL (читает DATABASE_URL)
│   ├── models.py           # SQLAlchemy-модели
│   ├── schemas.py          # Pydantic-схемы и таксономия предметов
│   ├── services.py         # Бизнес-логика (караваны, NPC, снимки, заказы)
│   ├── main.py             # FastAPI-приложение и маршруты (+ /health)
│   ├── migrations/         # Миграции Alembic
│   └── requirements.txt    # Зависимости Python
└── frontend/
    ├── next.config.ts      # Конфигурация Next.js
    ├── package.json
    └── src/
        ├── app/            # Страницы (/, /catalog) и runtime-прокси (/api/*)
        ├── components/     # Общие UI-компоненты
        ├── lib/api.ts      # Клиент для работы с API
        └── types/index.ts  # Типы TypeScript
```

## Переменные окружения

Скопируйте `.env.example` в `.env` и замените `change_me` на свой пароль PostgreSQL (в `POSTGRES_PASSWORD` и `DATABASE_URL`):

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+psycopg://postgres:postgres@localhost:5432/dnd_shop` | Строка подключения SQLAlchemy к PostgreSQL |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Разрешённые origin через запятую |
| `BACKEND_URL` | `http://127.0.0.1:8000` | Адрес backend, куда `/api/*` проксирует запросы в runtime |
| `ALLOWED_DEV_ORIGINS` | `localhost,127.0.0.1` | Дополнительные dev-хосты для Next.js |

> При запуске в Docker обратите внимание на `DATABASE_URL` (хост контейнера БД вместо `localhost`) и `BACKEND_URL` (например, `http://backend:8000`). Внутри контейнера backend должен слушать `0.0.0.0`, но порт `8000` не публикуйте наружу без авторизации. Для `HEALTHCHECK` в backend доступен эндпоинт `GET /health`.

## Локальный запуск (без Docker)

### 1. База данных

Создайте базу PostgreSQL `dnd_shop` и пропишите строку подключения в `.env` (`DATABASE_URL`). Таблицы создаются и обновляются миграциями Alembic (`alembic upgrade head`), а не при старте backend.

### 2. Backend

```bash
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows:     .venv\Scripts\activate
pip install -r backend/requirements.txt
alembic upgrade head   # из корня проекта, после каждого обновления кода
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

> **Внимание:** в API нет авторизации. Не привязывайте backend к `0.0.0.0` и не открывайте его в сеть без авторизации перед ним (например, на reverse proxy): любой, кто до него дотянется, сможет удалять лавки и каталог.

Документация Swagger будет доступна на `http://localhost:8000/docs`.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Приложение откроется на `http://localhost:3000`.
