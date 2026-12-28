"""L5 数据存储层：智能会议归档 CRUD。"""

import uuid
from typing import Any

from src.storage.db import get_db, utc_now

_LIST_COLUMNS = """
    id,
    title,
    participants,
    source_filename,
    LENGTH(transcript) AS transcript_len,
    LENGTH(summary_md) AS summary_len,
    created_at,
    updated_at
"""


def _row_to_meeting_summary(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "participants": row["participants"],
        "source_filename": row["source_filename"],
        "transcript_len": row["transcript_len"],
        "summary_len": row["summary_len"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_meeting(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "participants": row["participants"],
        "source_filename": row["source_filename"],
        "transcript": row["transcript"],
        "summary_md": row["summary_md"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def create_meeting(
    title: str,
    transcript: str,
    summary_md: str,
    participants: str = "",
    source_filename: str = "",
) -> dict[str, Any]:
    meeting_id = uuid.uuid4().hex
    clean_title = (title or "").strip() or "未命名会议"
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO meetings (
                id, title, participants, source_filename,
                transcript, summary_md, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                meeting_id,
                clean_title,
                participants.strip(),
                source_filename.strip(),
                transcript,
                summary_md,
                now,
                now,
            ),
        )
        row = conn.execute(
            "SELECT * FROM meetings WHERE id = ?",
            (meeting_id,),
        ).fetchone()
    return _row_to_meeting(row)


def list_meetings(keyword: str | None = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        if keyword and keyword.strip():
            like = f"%{keyword.strip()}%"
            rows = conn.execute(
                f"""
                SELECT {_LIST_COLUMNS}
                FROM meetings
                WHERE title LIKE ? OR participants LIKE ? OR summary_md LIKE ?
                ORDER BY updated_at DESC
                """,
                (like, like, like),
            ).fetchall()
        else:
            rows = conn.execute(
                f"""
                SELECT {_LIST_COLUMNS}
                FROM meetings
                ORDER BY updated_at DESC
                """
            ).fetchall()
    return [_row_to_meeting_summary(r) for r in rows]


def get_meeting(meeting_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM meetings WHERE id = ?",
            (meeting_id,),
        ).fetchone()
    return _row_to_meeting(row) if row else None


def update_meeting(
    meeting_id: str,
    title: str | None = None,
    participants: str | None = None,
    summary_md: str | None = None,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []

    if title is not None:
        clean_title = title.strip() or "未命名会议"
        fields.append("title = ?")
        params.append(clean_title)
    if participants is not None:
        fields.append("participants = ?")
        params.append(participants.strip())
    if summary_md is not None:
        fields.append("summary_md = ?")
        params.append(summary_md)

    if not fields:
        return get_meeting(meeting_id)

    fields.append("updated_at = ?")
    params.append(utc_now())
    params.append(meeting_id)

    with get_db() as conn:
        cursor = conn.execute(
            f"UPDATE meetings SET {', '.join(fields)} WHERE id = ?",
            params,
        )
        if cursor.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT * FROM meetings WHERE id = ?",
            (meeting_id,),
        ).fetchone()
    return _row_to_meeting(row)


def delete_meeting(meeting_id: str) -> bool:
    with get_db() as conn:
        cursor = conn.execute(
            "DELETE FROM meetings WHERE id = ?",
            (meeting_id,),
        )
    return cursor.rowcount > 0