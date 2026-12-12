from src.tools.tool_disk_check import check_disk_usage
from src.core.llm import LLMManager
from langchain.agents import create_agent
from langchain.agents.middleware import wrap_model_call, ModelRequest, ModelResponse, wrap_tool_call, dynamic_prompt
from langchain_core.messages import ToolMessage
from typing import TypedDict

# 定义上下文 schema（规范传递给中间件的上下文结构）
class UserContext(TypedDict):
    user_role: str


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


# 创建工具异常处理中间件（核心：统一拦截工具调用）
@wrap_tool_call
def handle_tool_errors(request, handler):
    """
    拦截工具调用，捕获异常并返回格式化的ToolMessage
    - request：包含工具调用信息（如工具名、参数、ID）
    - handler：继续执行原工具调用的函数
    """
    try:
        # 尝试执行工具调用
        return handler(request)
    except Exception as e:
        # 捕获所有异常，返回统一格式的错误消息
        print(f"捕获异常：{str(e)}")
        return ToolMessage(
            content=f"工具调用出错：请检查输入是否正确（错误详情：{str(e)}）",
            tool_call_id=request.tool_call["id"]  # 关联对应的工具调用ID
        )


# 创建动态提示词中间件（核心：运行时生成提示词）
@dynamic_prompt
def role_based_prompt(request: ModelRequest) -> str:
    """根据用户角色动态生成系统提示词"""
    user_role = (request.runtime.context or {}).get("user_role", "beginner")
    base_prompt = "你是联想天禧本地智助的系统运维助手，需基于工具返回的真实磁盘数据回答问题"

    if user_role == "expert":
        return (
            f"{base_prompt}。要求：使用运维工程师口吻，直接给出核心容量指标与使用率，"
            "语言简洁专业，并补充 Windows 磁盘清理建议或常用命令（如 cleanmgr / dism）。"
        )
    elif user_role == "beginner":
        return (
            f"{base_prompt}。要求：用生活化比喻（如把磁盘比作房间/书柜）解释剩余空间，"
            "避免专业术语，语气温和通俗，并给出日常清理小建议。"
        )

    return base_prompt

# 定义agent
agent = create_agent(
    model=small_llm,
    tools=tools,
    middleware=[dynamic_model_middleware, role_based_prompt, handle_tool_errors],
    context_schema=UserContext
)


# print("用户提问：帮我查一下D盘还剩多少空间,够不够再拉一个10GB的本地大模型?")
# result = agent.invoke(
#     input={
#         "messages":
#             [
#                 {"role": "user", "content": "帮我查一下D盘还剩多少空间,够不够再拉一个10GB的本地大模型?"}
#             ]
#         }
# )

# print(result["messages"][-1].content)

# print()
# print("检查result['messages']的内容")
# for i, msg in enumerate(result["messages"], start=1):
#     print(f"--- 第 {i} 条 | 类型: {type(msg).__name__} ---")
#     print("内容:", msg.content)
#     # 只有 AIMessage 才有 tool_calls 属性，用 getattr 避免其他消息类型报错
#     tool_calls = getattr(msg, "tool_calls", None)
#     if tool_calls:
#         print("工具调用:", tool_calls)


# 测试1：异常容错
print("测试1：异常容错")
result1 = agent.invoke(
    input = { "messages": [{"role": "user", "content": "帮我查一下Z盘还剩多少空间？"}]},
    context={"user_role": "beginner"} 
)
print("回答：", result1["messages"][-1].content, "\n")


# 测试2：用户角色为新手（beginner）
print("测试2：新手用户询问D盘空间")
result2 = agent.invoke(
    input = { "messages": [{"role": "user", "content": "帮我查一下D盘还剩多少空间？"}]},
    context={"user_role": "beginner"}  # 传递上下文：新手角色
)
print("回答：", result2["messages"][-1].content, "\n")

# 测试3：用户角色为专家（expert）
print("测试3：专家用户询问D盘空间")
result3 = agent.invoke(
    input = { "messages": [{"role": "user", "content": "帮我查一下D盘还剩多少空间？"}]},
    context={"user_role": "expert"}  # 传递上下文：专家角色
)
print("回答：", result3["messages"][-1].content)