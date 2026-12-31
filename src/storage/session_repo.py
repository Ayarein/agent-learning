"""L5 数据存储层：会话与消息 CRUD（单一数据源）。"""

import json
import uuid
from typing import Any

from src.storage.db import get_db, utc_now

_UNSET = object()


def _row_to_session(row) -> dict[str, Any]:
    keys = row.keys()
    return {
        "id": row["id"],
        "title": row["title"],
        "pinned": bool(row["pinned"]),
        "kb_id": row["kb_id"],
        "project_id": row["project_id"] if "project_id" in keys else None,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_message(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "session_id": row["session_id"],
        "role": row["role"],
        "content": row["content"],
        "sources": json.loads(row["sources_json"]) if row["sources_json"] else [],
        "tool_calls": json.loads(row["tool_calls_json"]) if row["tool_calls_json"] else [],
        "created_at": row["created_at"],
    }


def create_session(
    title: str = "新对话",
    kb_id: str | None = None,
    project_id: str | None = None,
) -> dict[str, Any]:
    session_id = uuid.uuid4().hex
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO sessions (id, title, pinned, kb_id, project_id, created_at, updated_at)
            VALUES (?, ?, 0, ?, ?, ?, ?)
            """,
            (session_id, title, kb_id, project_id, now, now),
        )
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return _row_to_session(row)


def get_session(session_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return _row_to_session(row) if row else None


def list_sessions(keyword: str | None = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        if keyword and keyword.strip():
            like = f"%{keyword.strip()}%"
            rows = conn.execute(
                """
                SELECT * FROM sessions
                WHERE title LIKE ?
                ORDER BY pinned DESC, updated_at DESC
                """,
                (like,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM sessions ORDER BY pinned DESC, updated_at DESC"
            ).fetchall()
    return [_row_to_session(r) for r in rows]


def update_session(
    session_id: str,
    title: str | None = None,
    pinned: bool | None = None,
    kb_id: Any = _UNSET,
    project_id: Any = _UNSET,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []

    if title is not None:
        fields.append("title = ?")
        params.append(title)
    if pinned is not None:
        fields.append("pinned = ?")
        params.append(1 if pinned else 0)
    if kb_id is not _UNSET:
        fields.append("kb_id = ?")
        params.append(kb_id)
    if project_id is not _UNSET:
        fields.append("project_id = ?")
        params.append(project_id)

    if not fields:
        return get_session(session_id)

    fields.append("updated_at = ?")
    params.append(utc_now())
    params.append(session_id)

    with get_db() as conn:
        cursor = conn.execute(
            f"UPDATE sessions SET {', '.join(fields)} WHERE id = ?",
            params,
        )
        if cursor.rowcount == 0:
            return None
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
    return _row_to_session(row)


def delete_session(session_id: str) -> bool:
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
    return cursor.rowcount > 0


def add_message(
    session_id: str,
    role: str,
    content: str,
    sources: list[dict[str, Any]] | None = None,
    tool_calls: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    message_id = uuid.uuid4().hex
    now = utc_now()
    sources_json = json.dumps(sources, ensure_ascii=False) if sources is not None else None
    tool_calls_json = (
        json.dumps(tool_calls, ensure_ascii=False) if tool_calls is not None else None
    )

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO messages (id, session_id, role, content, sources_json, tool_calls_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (message_id, session_id, role, content, sources_json, tool_calls_json, now),
        )
        conn.execute(
            "UPDATE sessions SET updated_at = ? WHERE id = ?",
            (now, session_id),
        )
        row = conn.execute("SELECT * FROM messages WHERE id = ?", (message_id,)).fetchone()
    return _row_to_message(row)


def list_messages(session_id: str, limit: int | None = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        if limit is not None:
            # 先按时间倒序取“最近 N 条”，再在 Python 里翻回正序给前端/Agent
            rows = conn.execute(
                """
                SELECT * FROM messages
                WHERE session_id = ?
                ORDER BY created_at DESC, rowid DESC
                LIMIT ?
                """,
                (session_id, limit),
            ).fetchall()
            rows = list(reversed(rows))
        else:
            rows = conn.execute(
                """
                SELECT * FROM messages
                WHERE session_id = ?
                ORDER BY created_at ASC, rowid ASC
                """,
                (session_id,),
            ).fetchall()
    return [_row_to_message(r) for r in rows]