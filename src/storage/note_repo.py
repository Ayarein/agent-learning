"""L5 数据存储层：轻量便签 CRUD。"""

import uuid
from typing import Any

from src.storage.db import get_db, utc_now

VALID_COLORS = ("default", "yellow", "blue", "green", "pink")


def _normalize_color(color: str) -> str:
    clean = (color or "default").strip().lower()
    if clean not in VALID_COLORS:
        raise ValueError(f"不支持的便签颜色: {color}，可选值: {', '.join(VALID_COLORS)}")
    return clean


def _row_to_note(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "content": row["content"],
        "color": row["color"],
        "pinned": bool(row["pinned"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_notes(keyword: str | None = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        if keyword and keyword.strip():
            like = f"%{keyword.strip()}%"
            rows = conn.execute(
                """
                SELECT * FROM notes
                WHERE title LIKE ? OR content LIKE ?
                ORDER BY pinned DESC, updated_at DESC
                """,
                (like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM notes
                ORDER BY pinned DESC, updated_at DESC
                """
            ).fetchall()
    return [_row_to_note(r) for r in rows]


def get_note(note_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM notes WHERE id = ?",
            (note_id,),
        ).fetchone()
    return _row_to_note(row) if row else None


def create_note(
    title: str = "",
    content: str = "",
    color: str = "default",
    pinned: bool = False,
) -> dict[str, Any]:
    note_id = uuid.uuid4().hex
    clean_color = _normalize_color(color)
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO notes (
                id, title, content, color, pinned, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                note_id,
                (title or "").strip(),
                content or "",
                clean_color,
                1 if pinned else 0,
                now,
                now,
            ),
        )
        row = conn.execute(
            "SELECT * FROM notes WHERE id = ?",
            (note_id,),
        ).fetchone()
    return _row_to_note(row)


def update_note(
    note_id: str,
    title: str | None = None,
    content: str | None = None,
    color: str | None = None,
    pinned: bool | None = None,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []

    if title is not None:
        fields.append("title = ?")
        params.append(title.strip())
    if content is not None:
        fields.append("content = ?")
        params.append(content)
    if color is not None:
        fields.append("color = ?")
        params.append(_normalize_color(color))
    if pinned is not None:
        fields.append("pinned = ?")
        params.append(1 if pinned else 0)

    if not fields:
        return get_note(note_id)

    fields.append("updated_at = ?")
    params.append(utc_now())
    params.append(note_id)

    with get_db() as conn:
        cursor = conn.execute(
            f"UPDATE notes SET {', '.join(fields)} WHERE id = ?",
            params,
        )
        if cursor.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT * FROM notes WHERE id = ?",
            (note_id,),
        ).fetchone()
    return _row_to_note(row)


def delete_note(note_id: str) -> bool:
    with get_db() as conn:
        cursor = conn.execute(
            "DELETE FROM notes WHERE id = ?",
            (note_id,),
        )
    return cursor.rowcount > 0