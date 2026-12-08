import os
import logging
from django.core.validators import validate_email
from django.core.exceptions import ValidationError as DjangoValidationError
from django.contrib.auth.password_validation import validate_password
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status, permissions
from django.contrib.auth.models import User
from rest_framework_simplejwt.tokens import RefreshToken
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

logger = logging.getLogger(__name__)


def _get_admin_emails():
    raw = os.environ.get('ADMIN_EMAILS', 'shanualr20@gmail.com')
    return {e.strip().lower() for e in raw.split(',') if e.strip()}


class GoogleLoginView(APIView):
    """
    Endpoint for Google Single Sign-On (SSO).
    Strictly verifies cryptographic Google ID Token signatures via Google public keys,
    requires email_verified=True, retrieves/creates the User, and issues SimpleJWT tokens.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        token = request.data.get('token') or request.data.get('credential')
        if not token:
            return Response({'error': 'Google ID token is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # Strictly verify Google ID Token signature, expiry, issuer, and audience
        try:
            client_id = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
            id_info = id_token.verify_oauth2_token(
                token,
                google_requests.Request(),
                client_id if client_id else None
            )
        except Exception as e:
            logger.warning(f"Google ID token verification failed: {e}")
            return Response(
                {'error': 'Invalid or expired Google authentication token.'},
                status=status.HTTP_401_UNAUTHORIZED
            )

        if not id_info.get('email') or not id_info.get('email_verified'):
            return Response(
                {'error': 'Google account email must be verified to sign in.'},
                status=status.HTTP_401_UNAUTHORIZED
            )

        email = id_info['email'].lower().strip()
        first_name = id_info.get('given_name', '')
        last_name = id_info.get('family_name', '')
        picture = id_info.get('picture', '')

        # Get or create Django User (unusable password for pure SSO accounts)
        user, created = User.objects.get_or_create(
            username=email,
            defaults={
                'email': email,
                'first_name': first_name,
                'last_name': last_name,
            }
        )
        if created:
            user.set_unusable_password()
            user.save(update_fields=['password'])

        admin_emails = _get_admin_emails()
        updated_fields = []
        if email in admin_emails and (not user.is_staff or not user.is_superuser):
            user.is_staff = True
            user.is_superuser = True
            updated_fields.extend(['is_staff', 'is_superuser'])

        if not created and (first_name or last_name):
            if first_name and user.first_name != first_name:
                user.first_name = first_name
                updated_fields.append('first_name')
            if last_name and user.last_name != last_name:
                user.last_name = last_name
                updated_fields.append('last_name')

        if updated_fields:
            user.save(update_fields=updated_fields)

        refresh = RefreshToken.for_user(user)

        return Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': {
                'id': user.id,
                'email': user.email,
                'username': user.username,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'name': f"{user.first_name} {user.last_name}".strip() or user.username.split('@')[0],
                'picture': picture,
                'is_staff': user.is_staff
            }
        }, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    """
    Returns current authenticated user details.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        return Response({
            'id': user.id,
            'email': user.email,
            'username': user.username,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'name': f"{user.first_name} {user.last_name}".strip() or user.username.split('@')[0],
            'is_staff': user.is_staff,
        })


class EmailRegisterView(APIView):
    """
    Endpoint for creating a new user account with validated Email & Password.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        email = (request.data.get('email') or '').lower().strip()
        password = (request.data.get('password') or '').strip()
        name = (request.data.get('name') or '').strip()

        if not email or not password:
            return Response({'error': 'Email and password are required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_email(email)
        except DjangoValidationError:
            return Response({'error': 'Please enter a valid email address.'}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(username=email).exists() or User.objects.filter(email=email).exists():
            return Response({'error': 'An account with this email already exists. Please Sign In.'}, status=status.HTTP_400_BAD_REQUEST)

        name_parts = name.split(' ', 1)
        first_name = name_parts[0] if name_parts else ''
        last_name = name_parts[1] if len(name_parts) > 1 else ''

        candidate_user = User(username=email, email=email, first_name=first_name, last_name=last_name)
        try:
            validate_password(password, user=candidate_user)
        except DjangoValidationError as pwd_err:
            return Response({'error': ' '.join(pwd_err.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name
        )

        if email in _get_admin_emails():
            user.is_staff = True
            user.is_superuser = True
            user.save(update_fields=['is_staff', 'is_superuser'])

        refresh = RefreshToken.for_user(user)

        return Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': {
                'id': user.id,
                'email': user.email,
                'username': user.username,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'name': f"{user.first_name} {user.last_name}".strip() or user.username.split('@')[0],
                'picture': '',
                'is_staff': user.is_staff
            }
        }, status=status.HTTP_201_CREATED)


class EmailLoginView(APIView):
    """
    Endpoint for authenticating with Email & Password.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        from django.contrib.auth import authenticate
        email = (request.data.get('email') or '').lower().strip()
        password = (request.data.get('password') or '').strip()

        if not email or not password:
            return Response({'error': 'Email and password are required.'}, status=status.HTTP_400_BAD_REQUEST)

        # Distinguish Google-only SSO accounts cleanly
        existing = User.objects.filter(email=email).first() or User.objects.filter(username=email).first()
        if existing and not existing.has_usable_password():
            return Response(
                {'error': 'This account uses Google Sign-In. Please click "Continue with Google" above.'},
                status=status.HTTP_401_UNAUTHORIZED
            )

        user = authenticate(request, username=email, password=password)
        if not user and existing:
            user = authenticate(request, username=existing.username, password=password)

        if not user:
            return Response({'error': 'Invalid email or password. Please verify your credentials.'}, status=status.HTTP_401_UNAUTHORIZED)

        if email in _get_admin_emails() and (not user.is_staff or not user.is_superuser):
            user.is_staff = True
            user.is_superuser = True
            user.save(update_fields=['is_staff', 'is_superuser'])

        refresh = RefreshToken.for_user(user)

        return Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': {
                'id': user.id,
                'email': user.email,
                'username': user.username,
                'first_name': user.first_name,
                'last_name': user.last_name,
                'name': f"{user.first_name} {user.last_name}".strip() or user.username.split('@')[0],
                'picture': '',
                'is_staff': user.is_staff
            }
        }, status=status.HTTP_200_OK)
