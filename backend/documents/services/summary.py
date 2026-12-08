from typing import Optional, Dict, Any
from ai.services import LLMService


class DocumentSummaryService:
    """
    Service responsible for orchestrating document summarization and question generation.
    """

    def __init__(self, llm_provider=None):
        self.llm_provider = llm_provider
        self.llm_service = LLMService(provider=llm_provider)

    def process_insights(self, extracted_text: str, focus: Optional[str] = None) -> Dict[str, Any]:
        """Generate structured executive summary and suggested questions from extracted text."""
        return self.llm_service.summarize_document(document_text=extracted_text or "", focus=focus)
