import os

from dotenv import load_dotenv


# 取得專案根目錄
BASE_DIR = os.path.dirname(
    os.path.dirname(
        os.path.abspath(__file__)
    )
)

# .env 路徑
ENV_PATH = os.path.join(
    BASE_DIR,
    ".env"
)

# 載入 .env
load_dotenv(ENV_PATH)


# OpenAI API Key
OPENAI_API_KEY = os.getenv(
    "OPENAI_API_KEY"
)

# Debug 模式
DEBUG = os.getenv(
    "DEBUG",
    "False"
).lower() == "true"


# 檢查 API Key
if not OPENAI_API_KEY:
    raise ValueError(
        "OPENAI_API_KEY 未設定，請確認 .env"
    )