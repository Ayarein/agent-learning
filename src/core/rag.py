"""
RAG检索增强生成引擎
负责文档处理、向量存储、检索、生成的完整流程
"""

import asyncio
import logging
import os
import uuid
from typing import Any, AsyncIterator, Dict, List

import chromadb
from langchain_ollama import OllamaEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

from src.config import settings
from src.core.llm import LLMManager
from src.storage.settings_repo import get_settings

logger = logging.getLogger(__name__)


class RAGEngine:
    """RAG引擎：单例模式"""

    _instance = None
    _client = None
    _embeddings = None
    _text_splitter = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def __init__(self):
        if self._client is None:
            self._client = chromadb.PersistentClient(path=settings.chroma_persist_dir)
            self.refresh_embeddings()
            self._text_splitter = RecursiveCharacterTextSplitter(
                chunk_size=500,
                chunk_overlap=50,
                separators=["\n\n", "\n", "。", "！", "？", "；", ".", "!", "?", ";", " ", ""],
            )

    def refresh_embeddings(self) -> None:
        """根据最新运行时的配置重建Embedding客户端"""
        cfg = get_settings()
        self._embeddings = OllamaEmbeddings(
            base_url=cfg["ollama_base_url"],
            model = cfg["embedding_model"],
        )

    def get_collection(self, kb_id: str):
        return self._client.get_or_create_collection(
            name=f"kb_{kb_id}",
            metadata={"hnsw:space": "cosine"},
        )

    def _parse_file(self, file_path: str) -> str:
        """解析文档，优先unstructured，失败降级到pypdf/docx/openpyxl/纯文本"""
        ext = os.path.splitext(file_path)[1].lower()
        try:
            from unstructured.partition.auto import partition

            elements = partition(filename=file_path)
            return "\n\n".join([str(el) for el in elements])
        except ImportError:
            logger.warning("unstructured未安装，使用基础解析")
        except Exception as e:
            logger.warning(f"unstructured解析失败，使用基础解析: {e}")

        # 降级解析
        try:
            if ext == ".pdf":
                from pypdf import PdfReader

                reader = PdfReader(file_path)
                return "\n".join([page.extract_text() or "" for page in reader.pages])
            elif ext in [".docx", ".doc"]:
                import docx

                doc = docx.Document(file_path)
                return "\n".join([p.text for p in doc.paragraphs])
            elif ext == ".xlsx":
                import openpyxl

                wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
                try:
                    lines: list[str] = []
                    for sheet in wb.worksheets:
                        lines.append(f"【工作表: {sheet.title}】")
                        for row in sheet.iter_rows(values_only=True):
                            cells = [str(c).strip() for c in row if c is not None and str(c).strip()]
                            if cells:
                                lines.append("\t".join(cells))
                    return "\n".join(lines)
                finally:
                    wb.close()
            else:
                with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                    return f.read()
        except Exception as e:
            logger.error(f"文档解析失败: {e}")
            return ""

    def add_document(
        self,
        text: str,
        kb_id: str = "default",
        filename: str = "direct_input",
        doc_id: str | None = None,
    ) -> Dict:
        """直接添加文本到知识库"""
        return self.process_text(text, kb_id, filename, doc_id=doc_id)

    def process_text(
        self,
        text: str,
        kb_id: str,
        filename: str,
        doc_id: str | None = None,
    ) -> Dict:
        try:
            chunks = self._text_splitter.split_text(text)
            if not chunks:
                return {"status": "failed", "error": "文档内容为空"}
            embeddings = self._embeddings.embed_documents(chunks)
            collection = self.get_collection(kb_id)
            doc_id = doc_id or str(uuid.uuid4())
            metadatas = [
                {"source": filename, "chunk_index": i, "doc_id": doc_id}
                for i in range(len(chunks))
            ]
            ids = [f"{doc_id}_chunk_{i}" for i in range(len(chunks))]
            collection.add(
                documents=chunks,
                embeddings=embeddings,
                metadatas=metadatas,
                ids=ids,
            )
            return {"status": "completed", "chunk_count": len(chunks), "doc_id": doc_id}
        except Exception as e:
            return {"status": "failed", "error": str(e)}

    def process_document(
        self,
        file_path: str,
        kb_id: str,
        filename: str,
        doc_id: str | None = None,
    ) -> Dict:
        text = self._parse_file(file_path)
        if not text.strip():
            return {"status": "failed", "error": "文档内容为空或解析失败"}
        return self.process_text(text, kb_id, filename, doc_id=doc_id)

    def delete_document(self, doc_id: str, kb_id: str = "default") -> Dict:
        """按照文档id删除知识库中该文档的全部切片"""
        collection = self.get_collection(kb_id)
        res = collection.get(where={"doc_id": doc_id})
        ids = res.get("ids", [])
        if not ids:
            return {"status": "not_found", "deleted_count": 0}
        collection.delete(ids=ids)
        return {"status": "deleted", "deleted_count": len(ids)}

    def delete_collection(self, kb_id: str) -> bool:
        """删除整个知识库对应的 ChromaDB 集合"""
        try:
            self._client.delete_collection(name=f"kb_{kb_id}")
            return True
        except Exception as e:
            logger.warning(f"删除向量集合 kb_{kb_id} 失败或不存在: {e}")
            return False

    def retrieve(
            self,
            query: str,
            kb_id: str,
            top_k: int | None = None,
            min_score: float | None = None,
    ) -> List[Dict]:
        try:
            if top_k is None or min_score is None:
                cfg = get_settings()
                if top_k is None:
                    top_k = int(cfg["rag_top_k"])
                if min_score is None:
                    min_score = float(cfg["rag_min_score"])
            collection = self.get_collection(kb_id)
            if collection.count() == 0:
                return []
            query_embedding = self._embeddings.embed_query(query)
            results = collection.query(query_embeddings=[query_embedding], n_results=top_k)
            docs = []
            if results["documents"] and results["documents"][0]:
                for i, doc in enumerate(results["documents"][0]):
                    metadata = results["metadatas"][0][i] if results["metadatas"] else {}
                    distance = results["distances"][0][i] if results["distances"] else 0
                    score = round(1 - distance, 4)
                    if score < min_score:
                        continue
                    docs.append(
                        {
                            "content": doc,
                            "source": metadata.get("source", "未知来源"),
                            "score": score,
                            "chunk_index": metadata.get("chunk_index"),
                            "doc_id": metadata.get("doc_id"),
                        }
                    )
            return docs
        except Exception as e:
            logger.error(f"检索失败: {e}")
            return []

    def query(self, query: str, kb_id: str = "default") -> Dict:
        return self.generate_with_rag(query, kb_id)

    def generate_with_rag(self, query: str, kb_id: str, chat_history: str = "") -> Dict:
        docs = self.retrieve(query, kb_id)
        if not docs:
            return {
                "answer": "当前知识库中没有找到与该问题足够相关的资料，无法回答。",
                "sources": [],
            }

        context = "\n\n".join([f"【来自: {d['source']}】\n{d['content']}" for d in docs])
        prompt = f"""请基于以下参考资料回答问题，资料中没有就说明不知道，不要编造。

参考资料:
{context}

用户问题: {query}

回答:
"""
        llm = LLMManager().get_active_chat_model()
        response = llm.invoke(prompt)
        return {
            "answer": response.content,
            "sources": [
                {"source": d["source"], "content": d["content"], "score": d["score"]}
                for d in docs
            ],
        }

    async def stream_rag_events(
        self,
        query: str,
        kb_id: str,
        history: list[dict[str, Any]] | None = None,
        top_k: int | None = None,
        min_score: float | None = None,
        selected_sources: list[dict[str, Any]] | None = None,
        enable_thinking: bool = False,
    ) -> AsyncIterator[dict[str, Any]]:
        """异步流式 RAG：先发 sources 事件，再逐块发 token 事件。"""
        if selected_sources is not None:
            docs = selected_sources
        else:
            docs = await asyncio.to_thread(self.retrieve, query, kb_id, top_k, min_score)

        if not docs:
            yield {
                "type": "token",
                "content": "当前知识库中没有找到与该问题足够相关的资料（或未选择发送任何片段），无法回答。",
            }
            return

        yield {"type": "sources", "sources": docs}

        context = "\n\n".join(
            [f"[{idx}] 来源：{d.get('source', '未知来源')}\n{d.get('content', '')}" for idx, d in enumerate(docs, start=1)]
        )

        history_block = ""
        if history:
            # 取最近 6 条历史辅助理解指代（如“它”“这个政策”）
            recent = history[-6:]
            lines = [
                f"{'用户' if m.get('role') == 'user' else '助手'}: {m.get('content', '')}"
                for m in recent
            ]
            history_block = "最近对话记录:\n" + "\n".join(lines) + "\n\n"

        prompt = f"""请严格基于以下编号参考资料回答用户问题。
要求：
1. 在引用某条资料的结论后，用方括号标注对应编号，例如 [1] 或 [1][2]。
2. 如果资料中没有相关信息，请明确说明“资料中未提及”，不要编造。

参考资料:
{context}

{history_block}当前用户问题: {query}

回答:
"""
        llm = LLMManager().get_active_chat_model(enable_thinking=enable_thinking)
        async for chunk in llm.astream(prompt):
            additional = getattr(chunk, "additional_kwargs", None) or {}
            thinking = additional.get("reasoning_content")
            if isinstance(thinking, str) and thinking:
                yield {"type": "thinking", "content": thinking}
            content = chunk.content if isinstance(chunk.content, str) else ""
            if content:
                yield {"type": "token", "content": content}


rag_engine = RAGEngine()