"""L5 数据存储层：SQLite 单一数据源连接管理与自动建表。"""

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

# 项目根目录: d:\agent-dev
BASE_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "tianxi.db"


def utc_now() -> str:
    """统一生成 ISO 8601 UTC 时间字符串。"""
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    """创建并配置一个 SQLite 短连接。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10.0)
    conn.row_factory = sqlite3.Row  # 允许用 row["字段名"] 访问
    conn.execute("PRAGMA foreign_keys = ON;")  # 每个新连接都要显式开启外键
    return conn


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    """上下文管理器：自动提交、异常回滚、退出关闭连接。"""
    conn = get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """初始化WAL模式、创建7张核心表并预置默认知识库。"""
    with get_db() as conn:
        # 启用 WAL 模式：读写不互相阻塞
        conn.execute("PRAGMA journal_mode = WAL;")

        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                id         TEXT PRIMARY KEY,
                title      TEXT NOT NULL DEFAULT '新对话',
                pinned     INTEGER NOT NULL DEFAULT 0,
                kb_id      TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id              TEXT PRIMARY KEY,
                session_id      TEXT NOT NULL,
                role            TEXT NOT NULL,
                content         TEXT NOT NULL,
                sources_json    TEXT,
                tool_calls_json TEXT,
                created_at      TEXT NOT NULL,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS knowledge_bases (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_default  INTEGER NOT NULL DEFAULT 0,
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS kb_documents (
                id          TEXT PRIMARY KEY,
                kb_id       TEXT NOT NULL,
                filename    TEXT NOT NULL,
                file_path   TEXT NOT NULL,
                file_size   INTEGER NOT NULL DEFAULT 0,
                chunk_count INTEGER NOT NULL DEFAULT 0,
                status      TEXT NOT NULL DEFAULT 'processing',
                error_msg   TEXT,
                created_at  TEXT NOT NULL,
                FOREIGN KEY (kb_id) REFERENCES knowledge_bases(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key        TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS meetings (
                id              TEXT PRIMARY KEY,
                title           TEXT NOT NULL DEFAULT '未命名会议',
                participants    TEXT NOT NULL DEFAULT '',
                source_filename TEXT NOT NULL DEFAULT '',
                transcript      TEXT NOT NULL DEFAULT '',
                summary_md      TEXT NOT NULL DEFAULT '',
                created_at      TEXT NOT NULL,
                updated_at      TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notes (
                id         TEXT PRIMARY KEY,
                title      TEXT NOT NULL DEFAULT '',
                content    TEXT NOT NULL DEFAULT '',
                color      TEXT NOT NULL DEFAULT 'default',
                pinned     INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id          TEXT PRIMARY KEY,
                name        TEXT NOT NULL,
                folder_path TEXT NOT NULL,
                kb_id       TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL,
                updated_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS project_synced_files (
                id         TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                rel_path   TEXT NOT NULL,
                abs_path   TEXT NOT NULL,
                file_size  INTEGER NOT NULL DEFAULT 0,
                mtime      REAL NOT NULL DEFAULT 0,
                doc_id     TEXT NOT NULL,
                synced_at  TEXT NOT NULL,
                UNIQUE(project_id, rel_path),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            -- 常用查询索引：按会话拉取消息、按知识库拉取文档
            CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_kb_documents_kb_id ON kb_documents(kb_id, created_at);
            CREATE INDEX IF NOT EXISTS idx_meetings_updated_at ON meetings(updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_notes_pinned_updated ON notes(pinned DESC, updated_at DESC);
            CREATE INDEX IF NOT EXISTS idx_project_files_pid ON project_synced_files(project_id, rel_path);
            """
        )

        # 幂等迁移：为老库 sessions 补齐 project_id 列
        cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(sessions)").fetchall()
        }
        if "project_id" not in cols:
            conn.execute("ALTER TABLE sessions ADD COLUMN project_id TEXT")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_sessions_project_id ON sessions(project_id, updated_at DESC)"
        )

        # 预置默认知识库（已存在则忽略，保证幂等）
        now = utc_now()
        conn.execute(
            """
            INSERT OR IGNORE INTO knowledge_bases (id, name, description, is_default, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            ("default", "默认知识库", "系统预置的默认本地知识库", 1, now, now),
        )