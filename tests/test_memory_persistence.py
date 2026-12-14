import os
import sqlite3
from dotenv import load_dotenv
from langchain.agents import create_agent
from langgraph.checkpoint.serde.encrypted import EncryptedSerializer
from langgraph.checkpoint.sqlite import SqliteSaver

from src.core.llm import LLMManager
from src.tools.tool_user_memory import UserMemoryState, save_user_name, greet

# 从 .env 加载 LANGGRAPH_AES_KEY（不硬编码在源码里）
load_dotenv()
assert os.getenv("LANGGRAPH_AES_KEY"), "请先在 .env 中配置 LANGGRAPH_AES_KEY"

DB_PATH = "memory_test.db"
THREAD_ID = "user-memory-001"
TEST_NAME = "小明"

# 模拟进程重启
def build_agent(db_path: str):
    """每次调用都新建连接、序列化器、checkpointer 和 agent，用于模拟重启。"""
    conn = sqlite3.connect(db_path, check_same_thread=False)
    serde = EncryptedSerializer.from_pycryptodome_aes()
    checkpointer = SqliteSaver(conn, serde=serde)

    agent = create_agent(
        model=LLMManager().get_local_main_model(),
        tools=[save_user_name, greet],
        state_schema=UserMemoryState,
        checkpointer=checkpointer,
    )
    return agent, conn


if __name__ == "__main__":
    # 清理旧库，保证每次测试干净
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)

    config = {"configurable": {"thread_id": THREAD_ID}}

    # === 阶段 1：告知姓名（触发 save_user_name 写入 state）===
    print("=== 阶段 1：首次会话写入记忆 ===")
    agent_1, conn_1 = build_agent(DB_PATH)
    res_1 = agent_1.invoke(
        {"messages": [{"role": "user", "content": f"你好，我叫{TEST_NAME}，请记住我的名字"}]},
        config=config,
    )
    print("助手 1:", res_1["messages"][-1].content)
    print("阶段 1 state.user_name:", res_1.get("user_name"))
    conn_1.close()  # 关闭连接，模拟进程退出

    # === 阶段 2：模拟重启（重建 checkpointer_2 和 agent_2）===
    print("\n=== 阶段 2：模拟重启后恢复记忆 ===")
    agent_2, conn_2 = build_agent(DB_PATH)
    res_2 = agent_2.invoke(
        {"messages": [{"role": "user", "content": "用打招呼工具向我问好"}]},
        config=config,
    )
    print("助手 2:", res_2["messages"][-1].content)
    print("阶段 2 state.user_name:", res_2.get("user_name"))
    conn_2.close()

    # === 阶段 3：验证数据库里不是明文 ===
    print("\n=== 阶段 3：检查 SQLite 原始数据是否已加密 ===")
    with sqlite3.connect(DB_PATH) as check_conn:
        rows = check_conn.execute("SELECT checkpoint FROM checkpoints").fetchall()
    raw_bytes = b"".join(r[0] for r in rows if isinstance(r[0], (bytes, bytearray)))
    found_plain = TEST_NAME.encode("utf-8") in raw_bytes
    print(f"checkpoints 记录数: {len(rows)}，原始字节中能否搜到「{TEST_NAME}」明文: {found_plain}")