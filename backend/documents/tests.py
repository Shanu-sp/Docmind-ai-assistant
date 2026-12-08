import os
from io import BytesIO
from unittest.mock import patch
from django.test import TestCase
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from rest_framework import status
from django.contrib.auth.models import User
from documents.models import Document
import docx

class DocumentUploadAndExtractionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser@example.com", email="testuser@example.com", password="password123")
        self.client.force_authenticate(user=self.user)

    @patch("documents.views.LLMService.summarize_document")
    def test_upload_txt_file_and_extract_text(self, mock_summarize):
        mock_summarize.return_value = {
            "executive_summary": ["Test point 1", "Test point 2"],
            "suggested_questions": ["Test question 1?"]
        }
        content = b"Hello, this is a test TXT document for DocMind."
        uploaded_file = SimpleUploadedFile("sample.txt", content, content_type="text/plain")

        response = self.client.post("/api/documents/", {"file": uploaded_file}, format="multipart")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertEqual(data["title"], "sample.txt")
        self.assertEqual(data["file_type"], "txt")
        self.assertEqual(data["extracted_text"], "Hello, this is a test TXT document for DocMind.")

        # Verify DB entry
        doc = Document.objects.get(id=data["id"])
        self.assertEqual(doc.extracted_text, "Hello, this is a test TXT document for DocMind.")

    @patch("documents.views.LLMService.summarize_document")
    def test_upload_docx_file_and_extract_text(self, mock_summarize):
        mock_summarize.return_value = {
            "executive_summary": ["Docx summary"],
            "suggested_questions": ["Docx question?"]
        }
        doc = docx.Document()
        doc.add_paragraph("DocMind DOCX Extraction Test Paragraph.")
        docx_io = BytesIO()
        doc.save(docx_io)
        docx_io.seek(0)

        uploaded_file = SimpleUploadedFile(
            "sample.docx",
            docx_io.read(),
            content_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        )

        response = self.client.post("/api/documents/", {"file": uploaded_file}, format="multipart")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        data = response.json()
        self.assertEqual(data["file_type"], "docx")
        self.assertIn("DocMind DOCX Extraction Test Paragraph.", data["extracted_text"])

    def test_invalid_file_extension(self):
        content = b"Binary data"
        uploaded_file = SimpleUploadedFile("sample.exe", content, content_type="application/octet-stream")

        response = self.client.post("/api/documents/", {"file": uploaded_file}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_document_extractor_page_awareness(self):
        from documents.services.extractor import DocumentExtractor
        import tempfile

        # 1. Test TXT file with virtual pagination
        with tempfile.NamedTemporaryFile(suffix='.txt', delete=False, mode='w', encoding='utf-8') as f:
            # Write 2500 chars across multiple paragraphs to trigger 2 virtual pages (limit 2000)
            f.write("Paragraph 1: " + "A" * 1200 + "\n\nParagraph 2: " + "B" * 1200)
            temp_path = f.name

        try:
            pages = DocumentExtractor.extract_pages(temp_path, 'txt')
            self.assertEqual(len(pages), 2)
            self.assertEqual(pages[0]['page_number'], 1)
            self.assertEqual(pages[1]['page_number'], 2)
            self.assertTrue(pages[0]['text'].startswith("Paragraph 1:"))
            self.assertTrue(pages[1]['text'].startswith("Paragraph 2:"))

            # Test extract_text backward compatibility
            full_text = DocumentExtractor.extract_text(temp_path, 'txt')
            self.assertIn("Paragraph 1:", full_text)
            self.assertIn("Paragraph 2:", full_text)
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    def test_document_extractor_error_handling(self):
        from documents.services.extractor import DocumentExtractor
        # Non-existent file
        with self.assertRaises(FileNotFoundError):
            DocumentExtractor.extract_pages("non_existent_file.pdf", "pdf")

        # Unsupported format
        import tempfile
        with tempfile.NamedTemporaryFile(suffix='.xyz', delete=False) as f:
            temp_path = f.name
        try:
            with self.assertRaises(ValueError):
                DocumentExtractor.extract_pages(temp_path, "xyz")
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    def test_recursive_semantic_chunker(self):
        from documents.services.chunker import RecursiveSemanticChunker

        # Test overlap validation
        with self.assertRaises(ValueError):
            RecursiveSemanticChunker(chunk_size=100, chunk_overlap=150)

        # Test chunking
        chunker = RecursiveSemanticChunker(chunk_size=200, chunk_overlap=50)
        pages = [
            {"page_number": 1, "text": "Sentence A. " * 15},
            {"page_number": 2, "text": "Sentence B. " * 15}
        ]
        chunks = chunker.chunk_pages(pages)
        self.assertGreater(len(chunks), 1)
        self.assertEqual(chunks[0]['page_number'], 1)
        self.assertEqual(chunks[0]['chunk_index'], 0)
        self.assertEqual(chunks[-1]['page_number'], 2)
        self.assertIn('char_count', chunks[0]['metadata'])

        # Test empty input
        self.assertEqual(chunker.chunk_pages([]), [])
        self.assertEqual(chunker.chunk_pages([{"page_number": 1, "text": ""}]), [])

    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_document_indexer_success_and_idempotency(self, mock_batch_embeddings):
        from documents.services.indexer import DocumentIndexer
        from documents.models import DocumentChunk

        # Mock embedding response with dummy 768-dim float vector
        dummy_vector = [0.01] * 768
        mock_batch_embeddings.side_effect = lambda texts: [dummy_vector for _ in texts]

        # Create a document
        doc = Document.objects.create(
            user=self.user,
            title="Indexer Test Document",
            file_type="txt",
            extracted_text="This is a test paragraph for indexing. " * 10
        )

        indexer = DocumentIndexer()
        success = indexer.index_document(doc)
        self.assertTrue(success)

        doc.refresh_from_db()
        self.assertEqual(doc.indexing_status, "ready")
        self.assertGreater(doc.chunks.count(), 0)

        first_chunk = doc.chunks.first()
        self.assertEqual(first_chunk.user, self.user)
        self.assertEqual(first_chunk.page_number, 1)
        self.assertEqual(len(first_chunk.embedding), 768)

        # Idempotency check: Re-index the document
        initial_chunk_count = doc.chunks.count()
        success_reindex = indexer.index_document(doc)
        self.assertTrue(success_reindex)
        doc.refresh_from_db()
        self.assertEqual(doc.chunks.count(), initial_chunk_count)

    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_document_indexer_edge_cases(self, mock_batch_embeddings):
        from documents.services.indexer import DocumentIndexer

        indexer = DocumentIndexer()

        # 1. Document with no user
        doc_no_user = Document.objects.create(
            user=None,
            title="Orphan Document",
            extracted_text="Some text without owner"
        )
        self.assertFalse(indexer.index_document(doc_no_user))
        doc_no_user.refresh_from_db()
        self.assertEqual(doc_no_user.indexing_status, "failed")

        # 2. Document with no file and no text
        doc_empty = Document.objects.create(
            user=self.user,
            title="Empty Document",
            extracted_text=""
        )
        self.assertFalse(indexer.index_document(doc_empty))
        doc_empty.refresh_from_db()
        self.assertEqual(doc_empty.indexing_status, "failed")

        # 3. Document indexing with API error
        mock_batch_embeddings.side_effect = RuntimeError("Gemini Quota Exceeded")
        doc_err = Document.objects.create(
            user=self.user,
            title="Error Document",
            extracted_text="Some valid content to embed"
        )
        self.assertFalse(indexer.index_document(doc_err))
        doc_err.refresh_from_db()
        self.assertEqual(doc_err.indexing_status, "failed")

    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_index_documents_management_command(self, mock_batch_embeddings):
        from django.core.management import call_command
        from io import StringIO

        dummy_vector = [0.05] * 768
        mock_batch_embeddings.side_effect = lambda texts: [dummy_vector for _ in texts]

        doc = Document.objects.create(
            user=self.user,
            title="Command Test Doc",
            extracted_text="Content for management command testing."
        )

        out = StringIO()
        call_command("index_documents", f"--doc-id={doc.id}", stdout=out)
        output = out.getvalue()

        self.assertIn("READY", output)
        doc.refresh_from_db()
        self.assertEqual(doc.indexing_status, "ready")
        self.assertGreater(doc.chunks.count(), 0)

    @patch("documents.views.LLMService.summarize_document")
    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_reindex_api_action(self, mock_batch_embeddings, mock_summarize):
        dummy_vector = [0.02] * 768
        mock_batch_embeddings.side_effect = lambda texts: [dummy_vector for _ in texts]

        doc = Document.objects.create(
            user=self.user,
            title="API Reindex Doc",
            extracted_text="Content to test reindex action."
        )

        response = self.client.post(f"/api/documents/{doc.id}/reindex/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["indexing_status"], "ready")

    def test_chunker_overlap_snaps_to_word_boundaries(self):
        from documents.services.chunker import RecursiveSemanticChunker

        chunker = RecursiveSemanticChunker(chunk_size=120, chunk_overlap=35, min_chunk_size=20)
        text = (
            "Engineering principles problem solving building scalable web applications. "
            "Fullstack architecture includes PostgreSQL vector indexing and Gemini orchestration. "
            "Reliable production pipelines enforce boundary preservation across overlapping segments."
        )
        chunks = chunker.chunk_text(text)
        self.assertGreater(len(chunks), 1)
        for idx, c in enumerate(chunks):
            content = c["content"]
            if idx > 0:
                # Overlap start must match the beginning of a complete word from source text
                prefix_word = content.split()[0]
                self.assertIn(f" {prefix_word}", text)

    @patch("documents.views.DocumentExtractor.extract_pages", wraps=None)
    @patch("documents.views.LLMService.summarize_document")
    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_upload_single_pass_extraction_avoids_duplicate_parse(
        self, mock_batch_embeddings, mock_summarize, mock_extract_pages
    ):
        mock_extract_pages.return_value = [{"page_number": 1, "text": "Single pass extraction text body."}]
        mock_summarize.return_value = {"executive_summary": ["Summary"], "suggested_questions": ["Q1?"]}
        mock_batch_embeddings.side_effect = lambda texts: [[0.01] * 768 for _ in texts]

        uploaded_file = SimpleUploadedFile("single_pass.txt", b"Single pass extraction text body.", content_type="text/plain")
        response = self.client.post("/api/documents/", {"file": uploaded_file}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        mock_extract_pages.assert_called_once()

    @patch("documents.views.LLMService.summarize_document")
    def test_reanalyze_recovers_missing_text_from_disk(self, mock_summarize):
        import tempfile
        mock_summarize.return_value = {"executive_summary": ["Recovered summary"], "suggested_questions": ["Q?"]}

        with tempfile.NamedTemporaryFile(suffix=".txt", delete=False, mode="w", encoding="utf-8") as tmp:
            tmp.write("Recovered disk text content for reanalysis.")
            tmp_path = tmp.name

        try:
            doc = Document.objects.create(
                user=self.user,
                title="Recoverable.txt",
                file_type="txt",
                extracted_text=""
            )
            with open(tmp_path, "rb") as f:
                doc.file.save("Recoverable.txt", SimpleUploadedFile("Recoverable.txt", f.read()), save=True)
            doc.extracted_text = ""
            doc.save(update_fields=["extracted_text"])

            response = self.client.post(f"/api/documents/{doc.id}/reanalyze/")
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            doc.refresh_from_db()
            self.assertIn("Recovered disk text content", doc.extracted_text)
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            if doc.file and os.path.exists(doc.file.path):
                os.remove(doc.file.path)

    def test_document_viewset_tenant_isolation(self):
        other_user = User.objects.create_user(username="other@example.com", password="password123")
        other_doc = Document.objects.create(user=other_user, title="Secret Doc", extracted_text="Confidential")

        self.assertEqual(self.client.get(f"/api/documents/{other_doc.id}/").status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.post(f"/api/documents/{other_doc.id}/reindex/").status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.post(f"/api/documents/{other_doc.id}/reanalyze/").status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.delete(f"/api/documents/{other_doc.id}/").status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.get(f"/api/documents/{other_doc.id}/file/").status_code, status.HTTP_404_NOT_FOUND)

    def test_upload_rejects_spoofed_pdf_magic_bytes(self):
        fake_pdf = SimpleUploadedFile("malware.pdf", b"MZ\x90\x00not-a-pdf", content_type="application/pdf")
        response = self.client.post("/api/documents/", {"file": fake_pdf}, format="multipart")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    @patch("documents.views.LLMService.summarize_document")
    @patch("ai.services.embeddings.EmbeddingService.generate_batch_embeddings")
    def test_upload_truncates_overlong_filename_and_cleans_disk_on_delete(
        self, mock_batch_embeddings, mock_summarize
    ):
        mock_summarize.return_value = {"executive_summary": ["Ok"], "suggested_questions": ["Q?"]}
        mock_batch_embeddings.side_effect = lambda texts: [[0.01] * 768 for _ in texts]

        long_name = ("A" * 290) + ".txt"
        uploaded = SimpleUploadedFile(long_name, b"Valid text content for file cleanup test.", content_type="text/plain")
        resp = self.client.post("/api/documents/", {"file": uploaded}, format="multipart")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)

        doc = Document.objects.get(id=resp.json()["id"])
        self.assertEqual(len(doc.title), 255)
        file_path = doc.file.path
        self.assertTrue(os.path.exists(file_path))

        # Owner can stream file via authenticated /file/ endpoint
        file_resp = self.client.get(f"/api/documents/{doc.id}/file/")
        self.assertEqual(file_resp.status_code, status.HTTP_200_OK)
        file_resp.close()

        # Deleting document removes physical file from disk
        del_resp = self.client.delete(f"/api/documents/{doc.id}/")
        self.assertEqual(del_resp.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(os.path.exists(file_path))




