from langchain_core.tools import tool
from langchain_core.messages import ToolMessage, SystemMessage, HumanMessage, AIMessage
from src.core.llm import LLMManager
from src.tools.create_tools import generate_email, generate_meeting_notice


llm = LLMManager().get_local_main_model()

@tool
def get_memory_usage() -> str:
    """查询电脑的内存占用情况"""
    import psutil
    return f"内存占用{psutil.virtual_memory().percent}%"

@tool
def get_cpu_percent() -> str:
    """查询cpu使用率"""
    import psutil
    return f"cpu占用{psutil.cpu_percent(interval=1)}%"

@tool
def get_disk_usage() -> str:
    """查询C盘情况"""
    import psutil
    usage = psutil.disk_usage("C:\\")
    used_gb = usage.used / (1024 ** 3)
    total_gb = usage.total / (1024 ** 3)
    return f"C盘占用{usage.percent}%（已用{used_gb:.1f}GB / 共{total_gb:.1f}GB）"

tools = [get_memory_usage, get_cpu_percent, get_disk_usage, generate_email, generate_meeting_notice]
llm_with_tools = llm.bind_tools(tools) # 把工具说明书给模型

# 建一个字典 {工具名: 工具对象}
tool_dict = {t.name: t for t in tools}


# 第一次调用：模型决定是否调用工具以及调用什么工具
messages = [HumanMessage(content="帮我写个会议通知，明天下午两点在A302开项目复盘会，参会的是研发和测试团队，议程包括进度同步和风险排查")]

while True:

    resp = llm_with_tools.invoke(messages)

    # 当模型不再调用工具时就输出最终回复
    if not resp.tool_calls:
        print (resp.content)
        break

    # 执行工具并将工具执行结果填回上下文，再进行第二次调用让模型汇总分析
    print("调用工具：",resp.tool_calls) # 检查调用了几个tools
    messages.append(resp)
    for call in resp.tool_calls:
        tool_found = tool_dict.get(call["name"])
        if tool_found:
            result = tool_found.invoke(call["args"]) # 工具的代码执行
        else:
            result = f"未能找到工具：{call['name']}"
        messages.append(ToolMessage(content=result, tool_call_id = call["id"]))

#final = llm_with_tools.invoke(messages)
#print(final.content)

# 流式输出
# for chunk in llm_with_tools.stream(messages):
#     if chunk.content:
#         print(chunk.content, end="", flush=True)
#     print()
# else:
#     print(resp.content)