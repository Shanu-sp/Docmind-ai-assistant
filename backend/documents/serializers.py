from rest_framework import serializers
from .models import Document
import os

class DocumentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = [
            'id',
            'title',
            'file',
            'file_type',
            'file_size',
            'extracted_text',
            'executive_summary',
            'suggested_questions',
            'indexing_status',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'file_type', 'file_size', 'extracted_text', 'executive_summary', 'suggested_questions', 'indexing_status', 'created_at', 'updated_at']


class DocumentUploadSerializer(serializers.Serializer):
    file = serializers.FileField()

    def validate_file(self, value):
        ext = os.path.splitext(value.name)[1].lower()
        valid_extensions = ['.pdf', '.docx', '.txt']
        if ext not in valid_extensions:
            raise serializers.ValidationError(
                f"Unsupported file type '{ext}'. Allowed extensions are: {', '.join(valid_extensions)}"
            )
        # Limit file size to 25MB for V1
        max_size = 25 * 1024 * 1024
        if value.size > max_size:
            raise serializers.ValidationError("File size exceeds maximum allowed limit of 25MB.")

        # Magic-byte content inspection to prevent spoofed binary uploads
        try:
            pos = value.tell() if hasattr(value, 'tell') else 0
            header = value.read(2048)
            if hasattr(value, 'seek'):
                value.seek(pos)
        except Exception:
            header = b""

        if ext == '.pdf' and b'%PDF-' not in header[:1024]:
            raise serializers.ValidationError("Invalid PDF file signature. Please upload a valid PDF document.")
        if ext == '.docx' and not header.startswith((b'PK\x03\x04', b'PK\x05\x06')):
            raise serializers.ValidationError("Invalid DOCX file signature. Please upload a valid Word document.")
        if ext == '.txt' and b'\x00' in header and not header.startswith((b'\xff\xfe', b'\xfe\xff')):
            raise serializers.ValidationError("Binary content is not allowed inside a .txt document.")

        return value
