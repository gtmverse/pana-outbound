from django.core.management.base import BaseCommand
from django.db import transaction
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.onboarding.models import OnboardingSession


class Command(BaseCommand):
    help = 'Create workspaces for users who completed onboarding but have no workspace'

    def handle(self, *args, **options):
        """
        Find users who:
        1. Have completed onboarding
        2. Have a company name in their onboarding session
        3. Don't have any workspace membership
        
        Then create a workspace for them.
        """
        self.stdout.write('Checking for users without workspaces...')
        
        # Get all users who completed onboarding
        completed_sessions = OnboardingSession.objects.filter(
            is_completed=True,
            company_name__isnull=False
        ).select_related('user')
        
        fixed_count = 0
        skipped_count = 0
        
        for session in completed_sessions:
            user = session.user
            
            # Check if user already has a workspace
            existing_membership = WorkspaceMembership.objects.filter(
                user=user,
                is_active=True
            ).first()
            
            if existing_membership:
                self.stdout.write(
                    self.style.WARNING(
                        f'User {user.email} already has workspace "{existing_membership.workspace.name}"'
                    )
                )
                skipped_count += 1
                continue
            
            # Create workspace for user
            try:
                with transaction.atomic():
                    # Prepare metadata with company information
                    metadata = {}
                    if session.company_description:
                        metadata['description'] = session.company_description
                    if session.company_industry:
                        metadata['industry'] = session.company_industry
                    if session.company_website:
                        metadata['website'] = session.company_website
                    if session.company_logo:
                        metadata['logo'] = session.company_logo
                    
                    workspace = Workspace.objects.create(
                        name=session.company_name,
                        owner=user,
                        metadata=metadata
                    )
                    
                    # Add user as admin
                    WorkspaceMembership.objects.create(
                        user=user,
                        workspace=workspace,
                        role='admin',
                        is_active=True
                    )
                    
                    self.stdout.write(
                        self.style.SUCCESS(
                            f'✓ Created workspace "{workspace.name}" for user {user.email}'
                        )
                    )
                    fixed_count += 1
                    
            except Exception as e:
                self.stdout.write(
                    self.style.ERROR(
                        f'✗ Failed to create workspace for {user.email}: {str(e)}'
                    )
                )
        
        # Also check users without onboarding sessions
        users_without_workspace = User.objects.filter(
            is_active=True
        ).exclude(
            id__in=WorkspaceMembership.objects.values_list('user_id', flat=True)
        )
        
        for user in users_without_workspace:
            # Try to get company info from metadata or use email domain
            company_name = user.metadata.get('company') if user.metadata else None
            if not company_name:
                company_name = f"{user.name}'s Workspace"
            
            try:
                with transaction.atomic():
                    workspace = Workspace.objects.create(
                        name=company_name,
                        owner=user,
                        metadata={}
                    )
                    
                    # Add user as admin
                    WorkspaceMembership.objects.create(
                        user=user,
                        workspace=workspace,
                        role='admin',
                        is_active=True
                    )
                    
                    self.stdout.write(
                        self.style.SUCCESS(
                            f'✓ Created default workspace "{workspace.name}" for user {user.email}'
                        )
                    )
                    fixed_count += 1
                    
            except Exception as e:
                self.stdout.write(
                    self.style.ERROR(
                        f'✗ Failed to create workspace for {user.email}: {str(e)}'
                    )
                )
        
        self.stdout.write('\n' + '='*50)
        self.stdout.write(self.style.SUCCESS(f'Fixed: {fixed_count} users'))
        self.stdout.write(self.style.WARNING(f'Skipped: {skipped_count} users (already have workspace)'))
        self.stdout.write('='*50)

