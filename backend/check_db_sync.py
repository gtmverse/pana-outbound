import os
import django
from django.db import connection
from django.apps import apps

def check_sync():
    print("\n=== DATABASE SCHEMA SYNC DIAGNOSTIC ===\n")
    vendor = connection.vendor
    
    for model in apps.get_models():
        table_name = model._meta.db_table
        
        # Check if table exists
        with connection.cursor() as cursor:
            if vendor == 'postgresql':
                cursor.execute(f"SELECT EXISTS (SELECT FROM information_schema.tables WHERE table_name = '{table_name}')")
                exists = cursor.fetchone()[0]
            else:
                cursor.execute(f"SELECT name FROM sqlite_master WHERE type='table' AND name='{table_name}'")
                exists = cursor.fetchone() is not None
        
        if not exists:
            print(f"[MISSING TABLE] {table_name}")
            continue
            
        # Check columns
        model_fields = [f.column for f in model._meta.fields]
        
        with connection.cursor() as cursor:
            if vendor == 'postgresql':
                cursor.execute(f"SELECT column_name FROM information_schema.columns WHERE table_name='{table_name}'")
            else:
                cursor.execute(f"PRAGMA table_info({table_name})")
                
            db_columns = [row[0] if vendor == 'postgresql' else row[1] for row in cursor.fetchall()]
            
        missing_columns = [f for f in model_fields if f not in db_columns]
        
        if missing_columns:
            print(f"[SYNC ISSUE] Table '{table_name}' is missing columns: {', '.join(missing_columns)}")
        else:
            # print(f"[OK] {table_name}")
            pass

    print("\n=== DIAGNOSTIC COMPLETE ===\n")

if __name__ == "__main__":
    check_sync()
