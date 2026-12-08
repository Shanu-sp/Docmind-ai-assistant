import logging
import re
from typing import List, Dict, Any, Tuple
from ai.services import LLMService
from ai.services.retriever import HybridRetriever
from chat.models import ChatMessage
from documents.services.indexer import DocumentIndexer

logger = logging.getLogger(__name__)


class ChatOrchestratorService:
    """
    Enterprise RAG Chat Orchestration Service.
    Coordinates:
      1. JIT (Just-In-Time) indexing fallback for unindexed documents
      2. Multi-turn conversational query condensation
      3. Top-k semantic vector retrieval via HybridRetriever with tenant isolation
      4. Structured citation metadata extraction and grounded prompt assembly
      5. Execution of LLM inference and persistence of citations in ChatMessage
    """

    MAX_HISTORY_MESSAGES = 20
    DOC_SIMILARITY_THRESHOLD = 0.48
    GENERAL_SIMILARITY_THRESHOLD = 0.55

    GREETING_RE = re.compile(
        r"^\s*(hi|hello|hey|good\s+(morning|afternoon|evening)|thanks?|thank\s+you|ok(ay)?|bye|how\s+are\s+you)[!.\s?]*$",
        re.IGNORECASE,
    )
    OVERVIEW_RE = re.compile(
        r"\b(summarize|summary|overview|main\s+points|key\s+points|key\s+takeaways|action\s+items|recommendations|"
        r"what\s+is\s+this\s+(document|file|pdf)\s+about|explain\s+this\s+(document|file|pdf)|tl;?dr)\b",
        re.IGNORECASE,
    )

    def __init__(self, llm_service=None, retriever=None):
        self.llm_service = llm_service or LLMService()
        self.retriever = retriever or HybridRetriever()

    def _jit_index_document(self, document) -> None:
        """
        Ensures a document has generated vector chunks before retrieval.
        Triggers indexer on-demand if chunks are missing or status is not 'ready'.
        """
        if not document or document.indexing_status == 'failed':
            return

        if document.indexing_status != 'ready' or document.chunks.count() == 0:
            logger.info(f"JIT indexing triggered for document {document.id} ('{document.title}').")
            try:
                indexer = DocumentIndexer()
                indexer.index_document(document)
                document.refresh_from_db()
            except Exception as e:
                logger.error(f"JIT auto-indexing failed for document {document.id}: {e}", exc_info=True)

    def _get_clean_history(self, session) -> List[Dict[str, str]]:
        """Fetches recent conversation history, excluding prior warning/error notices."""
        past_messages = session.messages.order_by('timestamp')
        total_count = past_messages.count()
        if total_count > self.MAX_HISTORY_MESSAGES:
            past_messages = past_messages[total_count - self.MAX_HISTORY_MESSAGES:]

        return [
            {"sender": msg.sender, "content": msg.content}
            for msg in past_messages
            if msg.content and not msg.content.strip().startswith("⚠️")
        ]

    @staticmethod
    def _assemble_grounded_prompt(user_query: str, context: str) -> str:
        """Assembles RAG grounding instructions when source excerpts are present."""
        if not context:
            return user_query

        grounded_instruction = (
            "Answer the user's question accurately using ONLY the provided Source excerpts above. "
            "Cite your sources directly in the text whenever stating facts, using exact notation like [Source 1 (Page X)] or [Source 2]. "
            "If the sources do not contain enough information to answer, state that the document does not contain this information, then provide helpful general context."
        )
        return f"{user_query}\n\n[Instruction: {grounded_instruction}]"

    def _build_rag_context_and_citations(
        self,
        session,
        user_query: str,
        history: List[Dict[str, str]],
        skip_jit: bool = False,
    ) -> Tuple[str, List[Dict[str, Any]]]:
        """
        Retrieves relevant semantic chunks and formats both structured context and citation metadata.
        """
        # Skip retrieval and citations completely on pure greetings/pleasantries
        if self.GREETING_RE.match(user_query or ""):
            return "", []

        user_id = session.user_id if session.user_id else (
            session.document.user_id if (session.document and session.document.user_id) else None
        )

        # Trigger JIT indexing if document is attached and not already checked in this turn
        if session.document and not skip_jit:
            self._jit_index_document(session.document)

        is_overview = bool(self.OVERVIEW_RE.search(user_query or ""))
        chunks: List[Dict[str, Any]] = []

        if user_id:
            try:
                # 1. Condense conversational follow-up questions when needed
                search_query = self.retriever.condense_query(
                    query=user_query,
                    history=history,
                    llm_service=self.llm_service
                )

                # 2. Retrieve top semantic + lexical chunks
                if session.document:
                    threshold = 0.0 if is_overview else self.DOC_SIMILARITY_THRESHOLD
                    chunks = self.retriever.retrieve(
                        query=search_query,
                        user_id=user_id,
                        document_id=session.document.id,
                        top_k=5,
                        similarity_threshold=threshold
                    )
                else:
                    # General chat: search user's document knowledge base with threshold
                    chunks = self.retriever.retrieve(
                        query=search_query,
                        user_id=user_id,
                        document_id=None,
                        top_k=3,
                        similarity_threshold=self.GENERAL_SIMILARITY_THRESHOLD
                    )
            except Exception as e:
                logger.warning(f"Vector retrieval failed for session {session.id}: {e}. Falling back to document text.")

        # 3. Format structured context and citations
        context_parts = []
        citations_data = []

        if chunks:
            for idx, chunk in enumerate(chunks, start=1):
                page_num = chunk.get("page_number")
                page_label = f"Page {page_num}" if page_num else "Document"
                content_text = chunk.get("content", "").strip()
                doc_title = chunk.get("document_title") or (session.document.title if session.document else None)

                title_prefix = f"{doc_title} - " if doc_title and not session.document else ""
                context_parts.append(f"--- [Source {idx} ({title_prefix}{page_label})] ---\n{content_text}")

                # Clean snippet preview - sanitize leading bullets, formatting marks & collapse extra whitespace
                clean_snippet = re.sub(r'[\s\n\r]+', ' ', content_text).strip()
                clean_snippet = re.sub(r'^[\s•\-*#|]+', '', clean_snippet).strip()
                preview = clean_snippet[:180] + ("..." if len(clean_snippet) > 180 else "")

                citations_data.append({
                    "source_id": idx,
                    "page_number": page_num,
                    "chunk_id": chunk.get("chunk_id"),
                    "document_id": chunk.get("document_id"),
                    "document_title": doc_title,
                    "similarity_score": chunk.get("similarity_score"),
                    "snippet": preview
                })
            structured_context = "\n\n".join(context_parts)
        elif session.document and session.document.extracted_text and (is_overview or not session.document.chunks.exists()):
            # Fallback when broad summary is requested or document has no vectors yet
            structured_context = session.document.extracted_text[:3000]
        else:
            structured_context = ""

        return structured_context, citations_data

    def _prepare_turn(self, session, user_query: str):
        """
        Validates document readiness, runs single-pass JIT check, prepares clean history & RAG context.
        Returns (failure_warning_or_none, history, context, citations_data).
        """
        if session.document:
            doc = session.document
            if doc.indexing_status != 'ready' or doc.chunks.count() == 0:
                self._jit_index_document(doc)
                doc.refresh_from_db()

            if doc.indexing_status == 'failed' or (not doc.extracted_text and not doc.chunks.exists()):
                warning = (
                    f"⚠️ The attached document ('{doc.title}') could not be processed or contains no readable text. "
                    "Please re-upload the document or use 'Reanalyze' in the Documents tab before chatting."
                )
                return warning, [], "", []

        history = self._get_clean_history(session)
        context, citations_data = self._build_rag_context_and_citations(
            session, user_query, history, skip_jit=True
        )
        return None, history, context, citations_data

    def handle_user_message(self, session, user_query: str) -> Tuple[ChatMessage, ChatMessage]:
        """
        Handles synchronous message orchestration with RAG context injection and citation persistence.
        """
        warning, history, context, citations_data = self._prepare_turn(session, user_query)
        if warning:
            user_message = ChatMessage.objects.create(session=session, sender='user', content=user_query)
            assistant_message = ChatMessage.objects.create(
                session=session, sender='assistant', content=warning, citations=[]
            )
            return user_message, assistant_message

        # Persist User Message
        user_message = ChatMessage.objects.create(
            session=session,
            sender='user',
            content=user_query
        )

        prompt_for_llm = self._assemble_grounded_prompt(user_query, context)

        # Generate AI Response
        try:
            ai_response_text = self.llm_service.answer_question(
                prompt=prompt_for_llm,
                context=context,
                history=history
            )
        except Exception as e:
            logger.error(f"Error calling LLMService.answer_question: {e}", exc_info=True)
            ai_response_text = (
                "⚠️ An unexpected error occurred while communicating with the AI service. "
                "Please verify your Gemini API key in AI Config or try again."
            )

        # Suppress citations whenever the output is an error or warning notice
        if not ai_response_text or ai_response_text.strip().startswith("⚠️"):
            citations_data = []

        assistant_message = ChatMessage.objects.create(
            session=session,
            sender='assistant',
            content=ai_response_text,
            citations=citations_data
        )

        return user_message, assistant_message

    def stream_user_message(self, session, user_query: str):
        """
        Streams raw response tokens while capturing and persisting verified citations.
        """
        warning, history, context, citations_data = self._prepare_turn(session, user_query)
        if warning:
            ChatMessage.objects.create(session=session, sender='user', content=user_query)
            ChatMessage.objects.create(session=session, sender='assistant', content=warning, citations=[])
            yield warning
            return

        ChatMessage.objects.create(
            session=session,
            sender='user',
            content=user_query
        )

        prompt_for_llm = self._assemble_grounded_prompt(user_query, context)

        full_response_chunks = []
        try:
            for chunk in self.llm_service.stream_question(prompt=prompt_for_llm, context=context, history=history):
                full_response_chunks.append(chunk)
                yield chunk
        except Exception as e:
            logger.error(f"Error streaming response from LLMService: {e}", exc_info=True)
            error_chunk = "⚠️ An unexpected error occurred while communicating with the AI service."
            full_response_chunks.append(error_chunk)
            yield error_chunk

        full_text = "".join(full_response_chunks)

        # Suppress citations whenever the streamed output is a warning/error notice
        if not full_text or full_text.strip().startswith("⚠️"):
            citations_data = []

        ChatMessage.objects.create(
            session=session,
            sender='assistant',
            content=full_text,
            citations=citations_data
        )
