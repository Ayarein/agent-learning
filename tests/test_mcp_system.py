from langchain_mcp_adapters.client import MultiServerMCPClient
from langchain.agents import create_agent
import asyncio
from src.core.llm import LLMManager


async def test_stateless_call():
    # 连接mcp服务
    client = MultiServerMCPClient(
        {
            "system": {
                "transport": "streamable_http",
                "url": "http://127.0.0.1:5001/mcp",
            },
        }
    )
    tools = await client.get_tools()
    print("获取到的MCP工具列表:", tools)


    # 初始化智能体
    agent = create_agent(model=LLMManager().get_local_main_model(), tools=tools)

    # 查询电脑的CPU、内存、磁盘、电池和系统信息
    print("=== 查询电脑的CPU、内存、磁盘、电池和系统信息 ===")
    response = await agent.ainvoke(
        {"messages": [{"role": "user", "content": "查询查一下电脑的CPU、内存、磁盘、电池和系统信息"}]}
    )
    print("结果：", response["messages"][-1].content, "\n")


if __name__ == "__main__":
    asyncio.run(test_stateless_call())