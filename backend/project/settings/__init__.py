import os

# Determine which settings module to use
if os.environ.get('DJANGO_SETTINGS_MODULE'):
    # Use explicitly set settings module
    pass
elif os.environ.get('ENVIRONMENT') == 'production' or os.environ.get('RAILWAY_ENVIRONMENT'):
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'project.settings.production')
elif os.environ.get('ENVIRONMENT') == 'local':
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'project.settings.local')
else:
    # Default to local for development
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'project.settings.local')

