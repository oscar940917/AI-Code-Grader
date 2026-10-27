from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Optional
from services.openai_service import analyze_code_with_rubrics

router = APIRouter(
    prefix="/api/grading",
    tags=["Grading"]
)


# 定義單一規準格式
class RubricItem(BaseModel):
    name: str
    max_score: int


# 定義前端請求格式
class GradingRequest(BaseModel):
    problem_title: str
    student_code: str
    rubrics: List[RubricItem]


@router.post("/rubric-evaluate")
def evaluate_rubrics(request: GradingRequest):
    """
    接受老師自定義規準，呼叫 AI 進行程式碼評分與行號標註
    """
    if not request.student_code.strip():
        raise HTTPException(status_code=400, detail="學生程式碼不能為空")

    if not request.rubrics:
        raise HTTPException(status_code=400, detail="請至少設定一項評分規準")

    # 將 Pydantic 模型轉為 list[dict]
    rubric_list = [r.dict() for r in request.rubrics]

    result = analyze_code_with_rubrics(
        problem_title=request.problem_title,
        student_code=request.student_code,
        rubrics=rubric_list
    )

    return result