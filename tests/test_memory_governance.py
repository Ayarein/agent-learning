from langchain.agents import create_agent
from langgraph.checkpoint.memory import InMemorySaver
from src.core.llm import LLMManager
from src.middleware.memory_middleware import MessageWindowMiddleware, SummaryMiddleware

# 6轮固定剧本：第1轮埋信息，中间4轮闲聊，第6轮追问第1轮内容
ROUNDS = [
    "你好，我叫小明，我最喜欢喝乌龙茶，平时喜欢在周末爬山。",
    "今天天气真不错，适合出门。",
    "能推荐一个提高工作效率的小习惯吗？",
    "晚饭吃番茄炒蛋配米饭怎么样？",
    "写一句简短的晚安祝福语吧。",
    "请问我叫什么名字？我最喜欢喝什么？",
]


def run_experiment(title: str, middlewares: list, thread_id: str) -> None:
    print(f"\n{'=' * 15} {title} {'=' * 15}")
    llm = LLMManager().get_local_main_model()
    agent = create_agent(
        model=llm,
        tools=[],
        middleware=middlewares,
        checkpointer=InMemorySaver(),
    )
    config = {"configurable": {"thread_id": thread_id}}

    for idx, user_text in enumerate(ROUNDS, start=1):
        result = agent.invoke(
            {"messages": [{"role": "user", "content": user_text}]},
            config=config,
        )
        print(f"[第 {idx} 轮] 用户: {user_text}")
        print(f"[第 {idx} 轮] 助手: {result['messages'][-1].content}\n")


if __name__ == "__main__":
    # 实验A：仅窗口修剪（只保留最近4条非系统消息，第1轮信息会被裁掉）
    run_experiment(
        title="实验 A：仅 MessageWindowMiddleware（验证遗忘）",
        middlewares=[MessageWindowMiddleware(window_size=4)],
        thread_id="exp-window-only",
    )

    # 实验B：开启摘要（第4轮触发1.7B小模型压缩，第6轮靠SystemMessage摘要救场）
    run_experiment(
        title="实验 B：开启 SummaryMiddleware（验证摘要救场）",
        middlewares=[SummaryMiddleware(trigger_rounds=4, keep_recent=2)],
        thread_id="exp-with-summary",
    )