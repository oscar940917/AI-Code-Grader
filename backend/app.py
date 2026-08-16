from fastapi import FastAPI


app = FastAPI(
    title="AI Code Grader",
    description="AI 自動程式評分系統",
    version="1.0.0"
)


@app.get("/")
def root():
    return {
        "message": "AI Code Grader Backend is running"
    }