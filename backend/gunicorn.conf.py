"""Gunicorn config for Render / production.

Avoid --preload with persistent Postgres SSL (Supabase): the master can open
sockets that workers inherit after fork, which then fail as
"SSL connection has been closed unexpectedly".
"""


def post_fork(server, worker):
    # Drop any connections the parent may have left behind before serving.
    try:
        from django.db import connections

        for conn in connections.all():
            conn.close()
    except Exception:
        pass
