from src.tools.create_tools import generate_email

# 直接测试工具本身是否能正常生成邮件
result = generate_email.invoke({
    "topic": "催办本周项目周报",
    "tone": "正式",
    "recipient": "各位同事",
})
print(result)