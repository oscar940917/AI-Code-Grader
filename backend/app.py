from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.routes.grading import router as grading_router


app = FastAPI(
    title="AI Code Grader",
    description="AI 自動程式評分系統",
    version="1.0.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(
    grading_router
)


@app.get("/")
def root():
    return {
        "message": "AI Code Grader Backend is running"
    }