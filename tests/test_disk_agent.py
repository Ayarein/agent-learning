from src.tools.tool_disk_check import check_disk_usage
from src.core.llm import LLMManager
from langchain.agents import create_agent


# 定义工具列表
tools = [check_disk_usage]

# 定义大模型
llm = LLMManager().get_local_main_model()

# 定义agent
agent = create_agent(
    model=llm,
    tools=tools
)

print("用户提问：帮我查一下D盘还剩多少空间,够不够再拉一个10GB的本地大模型?")
result = agent.invoke(
    input={
        "messages":
            [
                {"role": "user", "content": "帮我查一下D盘还剩多少空间,够不够再拉一个10GB的本地大模型?"}
            ]
        }
)

print(result["messages"][-1].content)

print()
print("检查result['messages']的内容")
for i, msg in enumerate(result["messages"], start=1):
    print(f"--- 第 {i} 条 | 类型: {type(msg).__name__} ---")
    print("内容:", msg.content)
    # 只有 AIMessage 才有 tool_calls 属性，用 getattr 避免其他消息类型报错
    tool_calls = getattr(msg, "tool_calls", None)
    if tool_calls:
        print("工具调用:", tool_calls)