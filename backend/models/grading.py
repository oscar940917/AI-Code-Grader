from pydantic import BaseModel


class GradingRequest(BaseModel):

    problem: str

    student_code: str

    language: str = "cpp"