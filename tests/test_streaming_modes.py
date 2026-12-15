from langchain.agents import create_agent
from langchain_core.tools import tool
from langchain_ollama import ChatOllama
from langgraph.config import get_stream_writer
from src.tools.tool_disk_check import check_disk_usage
from src.core.llm import LLMManager

# 定义带自定义流式更新的工具
@tool
def check_disk_with_progress(drive: str = "D:\\") -> str:
    """
    检查指定磁盘的空间使用情况，并实时推送检查进度。
    参数：
        drive: 盘符路径，例如 "C:\\" 或 "D:\\"，默认为 "D:\\"
    """
    # 兜底：兼容模型传 "D" 或 "D:" 的情况
    clean = drive.strip().rstrip(":\\/")
    if len(clean) == 1 and clean.isalpha():
        drive = f"{clean.upper()}:\\"

    writer = get_stream_writer()
    writer(f"🔍 开始采集磁盘「{drive}」的空间数据...")
    result = check_disk_usage.invoke({"drive": drive})
    writer(f"✅ 磁盘「{drive}」数据采集完成，正在整理结果...")
    return result

agent = create_agent(
    model=LLMManager().get_local_main_model(),
    tools=[check_disk_with_progress],
    system_prompt="你是系统巡检助手，请调用工具检查磁盘使用情况并简洁回复。",
)

query = {"messages": [{"role": "user", "content": "帮我检查一下D盘空间占用"}]}

# === 模式 1：updates（按节点推状态） ===
print("\n=== 1. stream_mode='updates' ===")
for chunk in agent.stream(query, stream_mode="updates"):
    for node, state in chunk.items():
        latest_msg = state["messages"][-1]
        if node == "model":
            if getattr(latest_msg, "tool_calls", None):
                print(f"[model 决策] 调用工具: {latest_msg.tool_calls[0]['name']} -> {latest_msg.tool_calls[0]['args']}")
            else:
                print(f"[model 最终回复] {latest_msg.content}")
        elif node == "tools":
            print(f"[tools 返回] {latest_msg.content}")
print()

# === 模式 2：messages（过滤后逐字打字机） ===
print("\n=== 2. stream_mode='messages' ===")
for chunk, metadata in agent.stream(query, stream_mode="messages"):
    if metadata.get("langgraph_node") != "model" or not chunk.content_blocks:
        continue
    for block in chunk.content_blocks:
        if block.get("type") == "text" and block.get("text"):
            print(block["text"], end="", flush=True)
print()

# === 模式 3：custom（只收工具内部自定义进度） ===
print("\n=== 3. stream_mode='custom' ===")
for custom_chunk in agent.stream(query, stream_mode="custom"):
    print(f"[进度] {custom_chunk}")
print()

# === 模式 4：多模式 ["custom", "messages"]（一次执行：进度条 + 打字机） ===
print("\n=== 4. stream_mode=['custom', 'messages'] ===")
for mode, payload in agent.stream(query, stream_mode=["custom", "messages"]):
    if mode == "custom":
        print(f"\n[进度条] {payload}")
    elif mode == "messages":
        chunk, metadata = payload
        if metadata.get("langgraph_node") == "model":
            for block in chunk.content_blocks:
                if block.get("type") == "text":
                    print(block["text"], end="", flush=True)
print()