"""L5 数据存储层：知识库与文档元数据 CRUD。"""

import uuid
from typing import Any

from src.storage.db import get_db, utc_now


def _row_to_kb(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"],
        "is_default": bool(row["is_default"]),
        "doc_count": int(row["doc_count"]) if "doc_count" in row.keys() else 0,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row_to_doc(row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "kb_id": row["kb_id"],
        "filename": row["filename"],
        "file_path": row["file_path"],
        "file_size": int(row["file_size"]),
        "chunk_count": int(row["chunk_count"]),
        "status": row["status"],
        "error_msg": row["error_msg"],
        "created_at": row["created_at"],
    }


# ---------------- 知识库 CRUD ----------------


def list_kbs() -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT kb.*, COUNT(d.id) AS doc_count
            FROM knowledge_bases kb
            LEFT JOIN kb_documents d ON kb.id = d.kb_id
            GROUP BY kb.id
            ORDER BY kb.is_default DESC, kb.created_at ASC
            """
        ).fetchall()
    return [_row_to_kb(r) for r in rows]


def get_kb(kb_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute(
            """
            SELECT kb.*, COUNT(d.id) AS doc_count
            FROM knowledge_bases kb
            LEFT JOIN kb_documents d ON kb.id = d.kb_id
            WHERE kb.id = ?
            GROUP BY kb.id
            """,
            (kb_id,),
        ).fetchone()
    return _row_to_kb(row) if row else None


def create_kb(name: str, description: str = "") -> dict[str, Any]:
    kb_id = uuid.uuid4().hex[:12]
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO knowledge_bases (id, name, description, is_default, created_at, updated_at)
            VALUES (?, ?, ?, 0, ?, ?)
            """,
            (kb_id, name, description, now, now),
        )
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id = ?", (kb_id,)).fetchone()
    return _row_to_kb(row)


def update_kb(
    kb_id: str,
    name: str | None = None,
    description: str | None = None,
) -> dict[str, Any] | None:
    fields: list[str] = []
    params: list[Any] = []

    if name is not None:
        fields.append("name = ?")
        params.append(name)
    if description is not None:
        fields.append("description = ?")
        params.append(description)

    if not fields:
        return get_kb(kb_id)

    fields.append("updated_at = ?")
    params.append(utc_now())
    params.append(kb_id)

    with get_db() as conn:
        cursor = conn.execute(
            f"UPDATE knowledge_bases SET {', '.join(fields)} WHERE id = ?",
            params,
        )
        if cursor.rowcount == 0:
            return None
    return get_kb(kb_id)


def delete_kb(kb_id: str) -> bool:
    with get_db() as conn:
        row = conn.execute(
            "SELECT is_default FROM knowledge_bases WHERE id = ?",
            (kb_id,),
        ).fetchone()
        if row is None:
            return False
        if row["is_default"]:
            raise ValueError("默认知识库不可删除")

        # 解除关联会话的 kb_id 绑定，避免残留失效引用
        conn.execute("UPDATE sessions SET kb_id = NULL WHERE kb_id = ?", (kb_id,))
        cursor = conn.execute("DELETE FROM knowledge_bases WHERE id = ?", (kb_id,))
    return cursor.rowcount > 0


# ---------------- 文档记录 CRUD ----------------


def list_documents(kb_id: str) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT * FROM kb_documents
            WHERE kb_id = ?
            ORDER BY created_at DESC, rowid DESC
            """,
            (kb_id,),
        ).fetchall()
    return [_row_to_doc(r) for r in rows]


def get_document(doc_id: str) -> dict[str, Any] | None:
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM kb_documents WHERE id = ?",
            (doc_id,),
        ).fetchone()
    return _row_to_doc(row) if row else None


def create_document(
    doc_id: str,
    kb_id: str,
    filename: str,
    file_path: str,
    file_size: int,
) -> dict[str, Any]:
    now = utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO kb_documents (
                id, kb_id, filename, file_path, file_size,
                chunk_count, status, error_msg, created_at
            )
            VALUES (?, ?, ?, ?, ?, 0, 'processing', NULL, ?)
            """,
            (doc_id, kb_id, filename, file_path, file_size, now),
        )
        conn.execute(
            "UPDATE knowledge_bases SET updated_at = ? WHERE id = ?",
            (now, kb_id),
        )
        row = conn.execute("SELECT * FROM kb_documents WHERE id = ?", (doc_id,)).fetchone()
    return _row_to_doc(row)


def update_document_status(
    doc_id: str,
    status: str,
    chunk_count: int = 0,
    error_msg: str | None = None,
) -> dict[str, Any] | None:
    with get_db() as conn:
        cursor = conn.execute(
            """
            UPDATE kb_documents
            SET status = ?, chunk_count = ?, error_msg = ?
            WHERE id = ?
            """,
            (status, chunk_count, error_msg, doc_id),
        )
        if cursor.rowcount == 0:
            return None
        row = conn.execute("SELECT * FROM kb_documents WHERE id = ?", (doc_id,)).fetchone()
    return _row_to_doc(row)


def delete_document(doc_id: str) -> bool:
    with get_db() as conn:
        cursor = conn.execute("DELETE FROM kb_documents WHERE id = ?", (doc_id,))
    return cursor.rowcount > 0