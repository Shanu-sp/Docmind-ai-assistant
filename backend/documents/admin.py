from django.contrib import admin
from .models import Document, DocumentChunk


@admin.register(Document)
class DocumentAdmin(admin.ModelAdmin):
    list_display = ('id', 'title', 'user', 'file_type', 'indexing_status', 'created_at')
    list_filter = ('file_type', 'indexing_status')
    search_fields = ('title', 'user__email', 'user__username')


@admin.register(DocumentChunk)
class DocumentChunkAdmin(admin.ModelAdmin):
    list_display = ('id', 'document', 'user', 'chunk_index', 'page_number', 'created_at')
    list_filter = ('page_number',)
    search_fields = ('content', 'document__title')
