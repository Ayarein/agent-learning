from langchain_core.tools import tool
from langchain_core.prompts import ChatPromptTemplate
from src.core.llm import LLMManager

manager = LLMManager()
llm = manager.get_local_main_model()

@tool
def generate_email(topic: str, tone: str = "正式", recipient: str = "") -> str:
    """
    生成办公邮件。topic 为邮件主题；tone 指定语气（正式/友好/紧急）；
    recipient 为收件人称呼。输入主题即可获得可直接发送的完整邮件。
    """
    
    prompt = ChatPromptTemplate.from_messages([
        ("system",
         "你是一名资深职场邮件助手。要求："
         "1)输出包含主题行与正文两部分；"
         "2)语气{tone}，称呼得体；"
         "3)正文不超过 200 字，分点表达核心诉求；"
         "4)结尾给出下一步行动建议。"
         "收件人：{recipient}"),
        ("human", "邮件主题：{topic}"),
    ])
    chain = prompt | llm   # LCEL管道语法
    return chain.invoke({"topic": topic, "tone": tone, "recipient": recipient}).content