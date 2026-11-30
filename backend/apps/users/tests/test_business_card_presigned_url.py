"""Business card presigned URL must require workspace membership and valid MIME types."""

import os
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class BusinessCardPresignedUrlTests(TestCase):
    def setUp(self):
        self.member = User.objects.create_user(
            email='member@example.com',
            password='testpass123',
        )
        self.outsider = User.objects.create_user(
            email='outsider@example.com',
            password='testpass123',
        )
        self.workspace = Workspace.objects.create(name='Test Workspace')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.member,
            role='admin',
            is_active=True,
        )
        self.url = (
            f'/api/v1/users/workspaces/{self.workspace.id}/'
            'business-cards/presigned-url/'
        )
        self.client = APIClient()

    @patch.dict(os.environ, {'AWS_S3_BUCKET_NAME': 'test-bucket'})
    @patch('boto3.client')
    def test_member_receives_presigned_url(self, mock_boto_client):
        mock_s3 = MagicMock()
        mock_s3.generate_presigned_url.return_value = 'https://s3.example.com/put'
        mock_boto_client.return_value = mock_s3

        self.client.force_authenticate(user=self.member)
        response = self.client.post(
            self.url,
            {
                'fileName': 'card.png',
                'fileType': 'image/png',
            },
            format='json',
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('url', response.data)
        self.assertIn('s3Key', response.data)

    def test_non_member_gets_403(self):
        self.client.force_authenticate(user=self.outsider)
        response = self.client.post(
            self.url,
            {
                'fileName': 'card.png',
                'fileType': 'image/png',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_invalid_mime_type_rejected(self):
        self.client.force_authenticate(user=self.member)
        response = self.client.post(
            self.url,
            {
                'fileName': 'evil.exe',
                'fileType': 'application/x-msdownload',
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
