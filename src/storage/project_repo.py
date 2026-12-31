"""L5 数据存储层：Projects 本地文件夹工作区与增量同步文件元数据 CRUD。"""

import uuid
from typing import Any

from src.storage.db import get_db, utc_now


def _row_to_project(row) -> dict[str, Any]:
    keys = row.keys()
    return {
        "id": row["id"],
        "name": row["name"],
        "folder_path": row["folder_path"],
        "kb_id": row["kb_id"],
        "description": row["description"],
        "doc_count": int(row["doc_count"]) if "doc_count" in keys else 0,
        "session_count": int(row["session_count"]) if "session_count" in keys else 0,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_synced_file(row) -> dict[str, Any]:
    keys = row.keys()
    return {
        "id": row["id"],
        "project_id": row["project_id"],
        "rel_path": row["rel_path"],
        "abs_path": row["abs_path"],
        "file_size": int(row["file_size"]),
        "mtime": float(row["mtime"]),
        "doc_id": row["doc_id"],
        "synced_at": row["synced_at"],
        "status": row["status"] if "status" in keys else "completed",
        "chunk_count": int(row["chunk_count"]) if "chunk_count" in keys and row["chunk_count"] is not None else 0,
        "error_msg": row["error_msg"] if "error_msg" in keys else None,
    }


def list_projects() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT p.*,
                   (SELECT COUNT(*) FROM kb_documents d WHERE d.kb_id = p.kb_id AND d.status = 'completed') AS doc_count,
                   (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id) AS session_count
            FROM projects p
            ORDER BY p.updated_at DESC, p.created_at DESC
            """
        ).fetchall()
    return [_row_to_project(r) for r in rows]


def get_project(project_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT p.*,
                   (SELECT COUNT(*) FROM kb_documents d WHERE d.kb_id = p.kb_id AND d.status = 'completed') AS doc_count,
                   (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id) AS session_count
            FROM projects p
            WHERE p.id = ?
            """,
            (project_id,),
        ).fetchone()
    return _row_to_project(row) if row else None


def create_project(
    name: str,
    folder_path: str,
    kb_id: str,
    description: str = "",
) -> dict[str, Any]:
    project_id = uuid.uuid4().hex[:12]
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO projects (id, name, folder_path, kb_id, description, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (project_id, name, folder_path, kb_id, description, now, now),
        )
    return get_project(project_id)  # type: ignore[return-value]


def update_project(
    project_id: str,
    name: str | None = None,
    description: str | None = None,
    folder_path: str | None = None,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []
    if name is not None:
        fields.append("name = ?")
        params.append(name)
    if description is not None:
        fields.append("description = ?")
        params.append(description)
    if folder_path is not None:
        fields.append("folder_path = ?")
        params.append(folder_path)
    if not fields:
        return get_project(project_id)

    fields.append("updated_at = ?")
    params.append(utc_now())
    params.append(project_id)

    with get_db() as conn:
        cursor = conn.execute(
            f"UPDATE projects SET {', '.join(fields)} WHERE id = ?",
            params,
        )
        if cursor.rowcount == 0:
            return None
    return get_project(project_id)


def touch_project(project_id: str) -> None:
    with get_db() as conn:
        conn.execute(
            "UPDATE projects SET updated_at = ? WHERE id = ?",
            (utc_now(), project_id),
        )


def delete_project(project_id: str) -> dict[str, Any] | None:
    proj = get_project(project_id)
    if proj is None:
        return None
    with get_db() as conn:
        # 解除归属会话的 project_id 与项目 kb_id，保留对话历史不丢失
        conn.execute(
            "UPDATE sessions SET project_id = NULL, kb_id = CASE WHEN kb_id = ? THEN NULL ELSE kb_id END WHERE project_id = ?",
            (proj["kb_id"], project_id),
        )
        conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    return proj


def list_synced_files(project_id: str) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT pf.*, d.status, d.chunk_count, d.error_msg
            FROM project_synced_files pf
            LEFT JOIN kb_documents d ON pf.doc_id = d.id
            WHERE pf.project_id = ?
            ORDER BY pf.rel_path ASC
            """,
            (project_id,),
        ).fetchall()
    return [_row_to_synced_file(r) for r in rows]


def upsert_synced_file(
    project_id: str,
    rel_path: str,
    abs_path: str,
    file_size: int,
    mtime: float,
    doc_id: str,
) -> None:
    now = utc_now()
    rec_id = uuid.uuid4().hex
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO project_synced_files (
                id, project_id, rel_path, abs_path, file_size, mtime, doc_id, synced_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(project_id, rel_path) DO UPDATE SET
                abs_path = excluded.abs_path,
                file_size = excluded.file_size,
                mtime = excluded.mtime,
                doc_id = excluded.doc_id,
                synced_at = excluded.synced_at
            """,
            (rec_id, project_id, rel_path, abs_path, file_size, mtime, doc_id, now),
        )


def delete_synced_file(project_id: str, rel_path: str) -> None:
    with get_db() as conn:
        conn.execute(
            "DELETE FROM project_synced_files WHERE project_id = ? AND rel_path = ?",
            (project_id, rel_path),
        )
