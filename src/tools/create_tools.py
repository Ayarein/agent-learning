from langchain_core.tools import tool
from langchain_core.prompts import ChatPromptTemplate
from src.core.llm import LLMManager

manager = LLMManager()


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
    llm = manager.get_active_chat_model()
    chain = prompt | llm   # LCEL管道语法
    return chain.invoke({"topic": topic, "tone": tone, "recipient": recipient}).content



@tool
def generate_meeting_notice(meeting_time, agenda, attendees):
    """
    这个工具用于生成正式会议通知。meeting_time为会议时间，如未提供地点则标注待定；agenda为会议议程要点；attendees为参会人员/部门
    """

    prompt = ChatPromptTemplate.from_messages([
        ("system", "你是一名专业的行政与会议助手，请根据用户提供的信息生成一份结构清晰、可直接发送的会议通知。要求严格包含以下四个部分： 1）会议标题：简洁醒目，体现会议主题； 2）时间与地点：明确列出会议时间与地点（若未提供地点则注明“待定/线上会议”）； 3）议程表：根据提供的议程内容，按顺序分点或以简洁列表形式呈现每项议题； 4）注意事项：列出参会人员需提前准备的事项或准时参会提醒（结合参会对象 {attendees} 撰写）。 整体语气正式得体，排版整洁，避免冗长废话。"),
        ("human", "参会人员：{attendees} 会议时间（及地点）：{meeting_time} 会议议程：{agenda}")
    ])

    llm = manager.get_active_chat_model()
    chain = prompt | llm
    return chain.invoke({"meeting_time": meeting_time, "agenda": agenda, "attendees": attendees}).content