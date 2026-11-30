from django.core.management.base import BaseCommand
from django.db import connection


class Command(BaseCommand):
    help = 'Reset database - deletes ALL data (SQLite)'

    def add_arguments(self, parser):
        parser.add_argument(
            '--confirm',
            action='store_true',
            help='Confirm deletion without prompt',
        )

    def handle(self, *args, **options):
        confirm = options['confirm']

        if not confirm:
            self.stdout.write(
                self.style.WARNING(
                    '\n[WARNING] This will delete ALL data from the database!\n'
                )
            )
            response = input('Are you sure you want to continue? (yes/no): ')
            if response.lower() != 'yes':
                self.stdout.write(self.style.ERROR('Operation cancelled.'))
                return

        try:
            with connection.cursor() as cursor:
                # Get all tables
                cursor.execute("""
                    SELECT name FROM sqlite_master 
                    WHERE type='table' 
                    AND name NOT LIKE 'sqlite_%'
                    AND name NOT LIKE 'django_migrations';
                """)
                tables = cursor.fetchall()

                if not tables:
                    self.stdout.write(self.style.WARNING('No tables found to clear.'))
                    return

                # Disable foreign key constraints
                cursor.execute('PRAGMA foreign_keys = OFF;')

                # Delete from all tables
                deleted_counts = {}
                for (table_name,) in tables:
                    try:
                        cursor.execute(f'SELECT COUNT(*) FROM {table_name}')
                        count = cursor.fetchone()[0]
                        if count > 0:
                            cursor.execute(f'DELETE FROM {table_name}')
                            deleted_counts[table_name] = count
                            self.stdout.write(
                                self.style.SUCCESS(f'[OK] Cleared {count} records from {table_name}')
                            )
                    except Exception as e:
                        self.stdout.write(
                            self.style.WARNING(f'[SKIP] Could not clear {table_name}: {str(e)}')
                        )

                # Re-enable foreign key constraints
                cursor.execute('PRAGMA foreign_keys = ON;')

            total = sum(deleted_counts.values())
            self.stdout.write(
                self.style.SUCCESS(
                    f'\n[SUCCESS] Database reset complete! Total records deleted: {total}\n'
                )
            )
            self.stdout.write(
                self.style.SUCCESS(
                    'Tables cleared: ' + ', '.join(deleted_counts.keys())
                )
            )

        except Exception as e:
            self.stdout.write(
                self.style.ERROR(f'\n[ERROR] Error resetting database: {str(e)}\n')
            )
            raise