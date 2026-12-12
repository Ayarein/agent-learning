from src.tools.tool_disk_check import check_disk_usage
from src.core.llm import LLMManager
from langchain.agents import create_agent
from langchain.agents.middleware import wrap_model_call, ModelRequest, ModelResponse


# 定义工具列表
tools = [check_disk_usage]

# 定义大模型
larger_llm = LLMManager().get_local_main_model()
small_llm = LLMManager().get_local_small_model()

# 创建动态模型选择中间件（核心：运行时切换模型）
@wrap_model_call
def dynamic_model_middleware(request: ModelRequest, handler) -> ModelResponse:
    # 从请求状态中获取对话消息数量
    message_count = len(request.state.get("messages", []))

    # 逻辑：消息数＞2时用进阶模型，否则用轻量模型
    if message_count > 2:
        # request.model = larger_llm
        request = request.override(model=larger_llm)
        print(f"[wrap_model_call] 当前消息数={message_count} -> 使用模型: {request.model.model}")
    else:
        # request.model = small_llm
        request = request.override(model=small_llm)
        print(f"[wrap_model_call] 当前消息数={message_count} -> 使用模型: {request.model.model}")
    
    # 继续处理请求
    return handler(request)

# 定义agent
agent = create_agent(
    model=small_llm,
    tools=tools,
    middleware=[dynamic_model_middleware]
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