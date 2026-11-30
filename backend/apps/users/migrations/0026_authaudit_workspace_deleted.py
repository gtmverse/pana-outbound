from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0025_user_account_deletion_otp_purpose'),
    ]

    operations = [
        migrations.AlterField(
            model_name='authaudit',
            name='event_type',
            field=models.CharField(
                choices=[
                    ('login', 'Login'),
                    ('logout', 'Logout'),
                    ('login_failed', 'Login Failed'),
                    ('otp_sent', 'OTP Sent'),
                    ('otp_verified', 'OTP Verified'),
                    ('otp_failed', 'OTP Failed'),
                    ('password_reset_requested', 'Password Reset Requested'),
                    ('password_reset_completed', 'Password Reset Completed'),
                    ('invite_sent', 'Invite Sent'),
                    ('invite_accepted', 'Invite Accepted'),
                    ('token_refreshed', 'Token Refreshed'),
                    ('oauth_connected', 'OAuth Connected'),
                    ('oauth_disconnected', 'OAuth Disconnected'),
                    ('account_deletion_initiated', 'Account Deletion Initiated'),
                    ('account_deletion_cancelled', 'Account Deletion Cancelled'),
                    ('account_deleted', 'Account Deleted'),
                    ('workspace_deleted', 'Workspace Deleted'),
                ],
                max_length=50,
            ),
        ),
    ]
