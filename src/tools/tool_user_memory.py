from langchain.agents import AgentState
from langchain.tools import ToolRuntime
from langchain_core.tools import tool
from langgraph.types import Command
from langchain_core.messages import ToolMessage
from pydantic import Field

class UserMemoryState(AgentState):
    user_name: str = Field(description="需由工具写入的用户姓名，供后续工具读取")


@tool
def save_user_name(name: str, runtime: ToolRuntime) -> Command:
    """当用户主动告知姓名时，记住他的名字"""
    # 写入记忆：更新 state 的自定义字段，随 checkpointer 持久化
    return Command(update={"user_name": name,
                           "messages": [ToolMessage(f"已记住您叫 {name}", tool_call_id=runtime.tool_call_id)]})

@tool
def greet(runtime: ToolRuntime) -> str:
    """向用户打招呼"""
    name = runtime.state.get("user_name", "朋友") # 读取记忆
    return f"你好，{name}！今天想用天禧做点什么？"