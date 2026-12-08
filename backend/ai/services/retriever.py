import math
import re
import logging
from typing import List, Dict, Any, Optional
from django.db import connection
from documents.models import DocumentChunk
from ai.services.embeddings import EmbeddingService

logger = logging.getLogger(__name__)


class HybridRetriever:
    """
    Enterprise-grade hybrid retrieval service with strict multi-tenant isolation.
    
    Capabilities:
      1. Dense vector cosine similarity search on PostgreSQL pgvector with HNSW index.
      2. Lexical full-text search (PostgreSQL tsvector + ts_rank_cd) fused via Reciprocal Rank Fusion (RRF).
      3. Automated database adaptation (PostgreSQL hybrid CTE, SQLite hybrid fallback for tests).
      4. Strict tenant isolation: Every query enforces WHERE user_id = %s.
      5. Optional document-scoped filtering: AND document_id = %s.
      6. Conversational query condensation only when follow-up references exist.
    """

    RRF_K = 60.0
    CONVERSATIONAL_CUE_RE = re.compile(
        r"\b(it|its|they|them|their|he|his|him|she|her|this|that|these|those|"
        r"former|latter|above|previous|more|else|same|there|such|also|clarify|elaborate)\b",
        re.IGNORECASE,
    )

    def __init__(self, embedder: Optional[EmbeddingService] = None):
        self.embedder = embedder or EmbeddingService()

    def retrieve(
        self,
        query: str,
        user_id: int,
        document_id: Optional[int] = None,
        top_k: int = 5,
        similarity_threshold: float = 0.0,
    ) -> List[Dict[str, Any]]:
        """
        Retrieves the top-k most relevant chunks using Hybrid Vector + Lexical RRF fusion.
        """
        # 1. Guard Clauses & Input Sanitization
        if not user_id:
            raise ValueError("user_id is strictly required for multi-tenant retrieval.")

        if not query or not query.strip():
            return []

        clean_query = query.strip()
        top_k = max(1, int(top_k))

        # 2. Vector Embedding Generation
        query_vector = self.embedder.generate_embedding(clean_query)

        # 3. Database Execution Path
        is_postgres = connection.vendor == 'postgresql'

        if is_postgres:
            return self._retrieve_postgres(
                clean_query=clean_query,
                query_vector=query_vector,
                user_id=user_id,
                document_id=document_id,
                top_k=top_k,
                similarity_threshold=similarity_threshold,
            )
        else:
            return self._retrieve_sqlite_fallback(
                clean_query=clean_query,
                query_vector=query_vector,
                user_id=user_id,
                document_id=document_id,
                top_k=top_k,
                similarity_threshold=similarity_threshold,
            )

    def _retrieve_postgres(
        self,
        clean_query: str,
        query_vector: List[float],
        user_id: int,
        document_id: Optional[int],
        top_k: int,
        similarity_threshold: float,
    ) -> List[Dict[str, Any]]:
        """
        Executes Hybrid Search (pgvector HNSW cosine distance + PostgreSQL full-text search)
        fused via Reciprocal Rank Fusion (RRF) strictly within the user's tenant boundary.
        """
        vector_str = f"[{','.join(str(f) for f in query_vector)}]"
        candidate_limit = max(top_k * 3, 15)

        doc_clause = ""
        doc_params: List[Any] = []
        if document_id is not None:
            doc_clause = "AND c.document_id = %s"
            doc_params = [document_id]

        params: List[Any] = (
            [vector_str, vector_str, user_id]
            + doc_params
            + [vector_str, candidate_limit]
            + [clean_query, clean_query, user_id]
            + doc_params
            + [clean_query, candidate_limit]
            + [vector_str, self.RRF_K, self.RRF_K, similarity_threshold, top_k]
        )

        sql = f"""
            WITH vector_hits AS (
                SELECT
                    c.id,
                    ROW_NUMBER() OVER (ORDER BY c.embedding <=> %s::vector ASC) AS v_rank,
                    1 - (c.embedding <=> %s::vector) AS cosine_sim
                FROM documents_documentchunk c
                WHERE c.user_id = %s
                  {doc_clause}
                ORDER BY c.embedding <=> %s::vector ASC
                LIMIT %s
            ),
            lexical_hits AS (
                SELECT
                    c.id,
                    ROW_NUMBER() OVER (
                        ORDER BY ts_rank_cd(to_tsvector('english', c.content), plainto_tsquery('english', %s)) DESC,
                                 c.chunk_index ASC
                    ) AS l_rank,
                    ts_rank_cd(to_tsvector('english', c.content), plainto_tsquery('english', %s)) AS lex_score
                FROM documents_documentchunk c
                WHERE c.user_id = %s
                  {doc_clause}
                  AND plainto_tsquery('english', %s) != ''::tsquery
                  AND to_tsvector('english', c.content) @@ plainto_tsquery('english', %s)
                ORDER BY lex_score DESC, c.chunk_index ASC
                LIMIT %s
            ),
            fused AS (
                SELECT
                    COALESCE(v.id, l.id) AS chunk_id,
                    COALESCE(v.cosine_sim, 1 - (c.embedding <=> %s::vector)) AS similarity_score,
                    COALESCE(l.lex_score, 0.0) AS lexical_score,
                    (COALESCE(1.0 / (%s + v.v_rank), 0.0) + COALESCE(1.0 / (%s + l.l_rank), 0.0)) AS rrf_score
                FROM vector_hits v
                FULL OUTER JOIN lexical_hits l ON v.id = l.id
                JOIN documents_documentchunk c ON c.id = COALESCE(v.id, l.id)
            )
            SELECT
                c.id,
                c.document_id,
                d.title AS document_title,
                c.page_number,
                c.chunk_index,
                c.content,
                f.similarity_score,
                f.lexical_score,
                f.rrf_score
            FROM fused f
            JOIN documents_documentchunk c ON c.id = f.chunk_id
            JOIN documents_document d ON d.id = c.document_id
            WHERE (f.similarity_score >= %s OR f.lexical_score > 0.0)
            ORDER BY f.rrf_score DESC, f.similarity_score DESC
            LIMIT %s;
        """

        # Note: lexical_hits uses 2nd plainto_tsquery twice in WHERE -> update params cleanly
        params = (
            [vector_str, vector_str, user_id]
            + doc_params
            + [vector_str, candidate_limit]
            + [clean_query, clean_query, user_id]
            + doc_params
            + [clean_query, clean_query, candidate_limit]
            + [vector_str, self.RRF_K, self.RRF_K, similarity_threshold, top_k]
        )

        with connection.cursor() as cursor:
            cursor.execute(sql, params)
            rows = cursor.fetchall()

        results: List[Dict[str, Any]] = []
        for row in rows:
            results.append({
                "chunk_id": row[0],
                "document_id": row[1],
                "document_title": row[2],
                "page_number": row[3],
                "chunk_index": row[4],
                "content": row[5],
                "similarity_score": round(float(row[6]), 4),
                "lexical_score": round(float(row[7]), 4),
                "rrf_score": round(float(row[8]), 6),
            })

        return results

    def _retrieve_sqlite_fallback(
        self,
        clean_query: str,
        query_vector: List[float],
        user_id: int,
        document_id: Optional[int],
        top_k: int,
        similarity_threshold: float,
    ) -> List[Dict[str, Any]]:
        """
        Fallback implementation for SQLite (used during local in-memory automated tests).
        Computes hybrid dense cosine similarity + lexical token overlap fused via RRF.
        """
        qs = DocumentChunk.objects.select_related('document').filter(user_id=user_id)
        if document_id is not None:
            qs = qs.filter(document_id=document_id)

        norm_q = math.sqrt(sum(x * x for x in query_vector))
        if norm_q == 0.0:
            return []

        query_tokens = {
            tok for tok in re.findall(r"[a-z0-9]+", clean_query.lower())
            if len(tok) > 2
        }

        candidates = []
        for chunk in qs:
            vec = chunk.embedding
            if isinstance(vec, str):
                import json
                try:
                    vec = json.loads(vec)
                except Exception:
                    continue

            if not vec or not isinstance(vec, (list, tuple)):
                continue

            norm_c = math.sqrt(sum(y * y for y in vec))
            if norm_c == 0.0:
                continue

            dot = sum(x * y for x, y in zip(query_vector, vec))
            sim = dot / (norm_q * norm_c)

            lex_score = 0.0
            if query_tokens:
                content_lower = (chunk.content or "").lower()
                matched_tokens = sum(1 for tok in query_tokens if tok in content_lower)
                lex_score = matched_tokens / len(query_tokens)

            if sim >= similarity_threshold or lex_score > 0.0:
                candidates.append({
                    "chunk": chunk,
                    "sim": sim,
                    "lex_score": lex_score,
                })

        if not candidates:
            return []

        # Compute dense ranks and lexical ranks for RRF fusion
        by_vec = sorted(candidates, key=lambda item: item["sim"], reverse=True)
        for rank, item in enumerate(by_vec, start=1):
            item["v_rank"] = rank

        lex_only = sorted(
            [c for c in candidates if c["lex_score"] > 0.0],
            key=lambda item: (item["lex_score"], item["sim"]),
            reverse=True,
        )
        for rank, item in enumerate(lex_only, start=1):
            item["l_rank"] = rank

        for item in candidates:
            v_rrf = 1.0 / (self.RRF_K + item["v_rank"])
            l_rrf = (1.0 / (self.RRF_K + item["l_rank"])) if "l_rank" in item else 0.0
            item["rrf_score"] = v_rrf + l_rrf

        candidates.sort(key=lambda item: (item["rrf_score"], item["sim"]), reverse=True)

        results: List[Dict[str, Any]] = []
        for item in candidates[:top_k]:
            chunk = item["chunk"]
            results.append({
                "chunk_id": chunk.id,
                "document_id": chunk.document_id,
                "document_title": chunk.document.title if chunk.document else None,
                "page_number": chunk.page_number,
                "chunk_index": chunk.chunk_index,
                "content": chunk.content,
                "similarity_score": round(float(item["sim"]), 4),
                "lexical_score": round(float(item["lex_score"]), 4),
                "rrf_score": round(float(item["rrf_score"]), 6),
            })

        return results

    def _needs_condensation(self, clean_query: str) -> bool:
        """Returns True only when a query appears to depend on prior chat turns."""
        word_count = len(clean_query.split())
        if word_count <= 4:
            return True
        return bool(self.CONVERSATIONAL_CUE_RE.search(clean_query))

    def condense_query(
        self,
        query: str,
        history: Optional[List[Any]] = None,
        llm_service: Optional[Any] = None,
    ) -> str:
        """
        Reformulates conversational follow-up questions into standalone search queries
        only when conversational references exist, saving LLM latency on standalone questions.
        """
        if not query or not query.strip():
            return ""

        clean_query = query.strip()

        if not history or not self._needs_condensation(clean_query):
            return clean_query

        # Extract last 3 non-warning conversation turns
        turns = []
        for item in history[-3:]:
            if isinstance(item, dict):
                sender = item.get("sender", "user")
                content = item.get("content", "")
            else:
                sender = getattr(item, "sender", "user")
                content = getattr(item, "content", "")
            if content and content.strip() and not content.strip().startswith("⚠️"):
                turns.append(f"{sender}: {content.strip()[:150]}")

        if not turns:
            return clean_query

        # 1. Neural Reformulation if LLM is provided
        if llm_service:
            try:
                formatted_history = "\n".join(turns)
                prompt = (
                    "Given the following chat history and a follow-up user question, "
                    "rephrase the question into a single, specific, standalone search query. "
                    "Do NOT answer the question. Do NOT include preambles or explanations. "
                    "If the question is already complete and standalone, return it exactly as is.\n\n"
                    f"Conversation:\n{formatted_history}\n\n"
                    f"Follow-up: {clean_query}\n\n"
                    "Standalone Search Query:"
                )
                if hasattr(llm_service, "answer_question"):
                    response = llm_service.answer_question(prompt=prompt)
                elif hasattr(llm_service, "provider") and hasattr(llm_service.provider, "generate_response"):
                    response = llm_service.provider.generate_response(prompt=prompt)
                elif hasattr(llm_service, "provider") and hasattr(llm_service.provider, "generate_content"):
                    response = llm_service.provider.generate_content(prompt)
                else:
                    response = None

                if response and response.strip() and not response.strip().startswith("⚠️"):
                    return response.strip().strip('"')
            except Exception as e:
                logger.debug(f"LLM query condensation failed; falling back to contextual concatenation: {e}")

        # 2. Deterministic Contextual Concatenation Fallback
        # Append recent conversational context so vector embeddings capture relevant keywords
        last_turn = turns[-1]
        return f"{clean_query} (Context: {last_turn})"
