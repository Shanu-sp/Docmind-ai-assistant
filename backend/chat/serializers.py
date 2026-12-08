from rest_framework import serializers
from .models import ChatSession, ChatMessage

class ChatMessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ChatMessage
        fields = ['id', 'session', 'sender', 'content', 'citations', 'timestamp']
        read_only_fields = ['id', 'citations', 'timestamp']


class ChatSessionSerializer(serializers.ModelSerializer):
    messages = ChatMessageSerializer(many=True, read_only=True)
    document_title = serializers.CharField(source='document.title', read_only=True, default=None)

    class Meta:
        model = ChatSession
        fields = ['id', 'document', 'document_title', 'title', 'messages', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_document(self, value):
        request = self.context.get('request')
        if value and request and request.user and request.user.is_authenticated:
            if value.user_id != request.user.id:
                raise serializers.ValidationError("You do not have permission to access this document.")
        return value


class ChatMessageCreateSerializer(serializers.Serializer):
    content = serializers.CharField(required=True)
