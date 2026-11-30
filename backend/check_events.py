import sqlite3

db_path = 'db.sqlite3'
conn = sqlite3.connect(db_path)
cursor = conn.cursor()

# Check if events table exists and has data
cursor.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='events';")
table_exists = cursor.fetchone()[0]

if table_exists:
    cursor.execute("SELECT COUNT(*) FROM events;")
    count = cursor.fetchone()[0]
    print(f"Events table has {count} records")
    
    if count > 0:
        cursor.execute("SELECT id, name, category, event_type FROM events LIMIT 5;")
        print("\nSample data:")
        for row in cursor.fetchall():
            print(f"  ID: {row[0]}, Name: {row[1]}, Category: {row[2]}, Type: {row[3]}")
else:
    print("Events table does not exist yet")

conn.close()
