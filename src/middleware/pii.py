from langchain.agents.middleware import PIIMiddleware


def get_pii_middlewares(apply_to_output: bool = True, block_api_key: bool = True) -> list[PIIMiddleware]:
    """返回标准 PII 脱敏中间件列表（邮箱 redact / 卡号 mask / 密钥 block）。"""
    middlewares = [
        # 1. 邮箱：完全脱敏 -> [REDACTED_EMAIL]
        PIIMiddleware(
            pii_type="email",
            strategy="redact",
            detector=r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}",
            apply_to_input=True,
            apply_to_output=apply_to_output,
        ),
        # 2. 银行卡/信用卡号：部分掩码，仅保留后 4 位
        PIIMiddleware(
            pii_type="credit_card",
            strategy="mask",
            detector=r"\b\d{4}-\d{4}-\d{4}-\d{4}\b",
            apply_to_input=True,
            apply_to_output=apply_to_output,
        ),
    ]

    if block_api_key:
        # 3. API 密钥：检测到直接报错拦截
        middlewares.append(
            PIIMiddleware(
                pii_type="api_key",
                strategy="block",
                detector=r"sk-[a-zA-Z0-9]{32}",
                apply_to_input=True,
            )
        )

    return middlewares