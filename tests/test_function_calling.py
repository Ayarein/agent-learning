from langchain_core.tools import tool
from langchain_core.messages import ToolMessage, SystemMessage, HumanMessage, AIMessage
from src.core.llm import LLMManager

manager = LLMManager()
llm = manager.get_local_main_model()

@tool
def get_memory_usage() -> str:
    """查询电脑的内存占用情况"""
    import psutil
    return f"内存占用{psutil.virtual_memory().percent}%"

tools = [get_memory_usage]
llm_with_tools = llm.bind_tools(tools) # 把工具说明书给模型

# 第一次调用：模型决定是否调用工具以及调用什么工具
messages = [HumanMessage(content="我电脑内存占了多少？")]
resp = llm_with_tools.invoke(messages)
print(resp.tool_calls)

# 第二次调用：把要调用的工具填回上下文，再传给模型
if resp.tool_calls:
    messages.append(resp)
    for call in resp.tool_calls:
        result = get_memory_usage.invoke(call["args"])
        messages.append(ToolMessage(content=result, tool_call_id = call["id"]))

    final = llm_with_tools.invoke(messages)
    print(final.content)
else:
    print(resp.content)