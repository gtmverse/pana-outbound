# event-management/backend/common/email_renderer.py
"""
Render React Email templates (frontend/emails) to HTML via Node subprocess.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, Optional

from django.conf import settings

logger = logging.getLogger(__name__)


class EmailRenderError(Exception):
    """Raised when the React Email render bridge fails."""


def _repo_root() -> Path:
    configured = getattr(settings, 'REPO_ROOT', None)
    if configured:
        return Path(configured).resolve()
    return Path(settings.BASE_DIR).resolve().parent


def frontend_dir() -> Path:
    configured = getattr(settings, 'FRONTEND_DIR', None)
    candidates: list[Path] = []
    if configured:
        candidates.append(Path(configured).resolve())
    candidates.append(Path(settings.BASE_DIR) / 'frontend')
    candidates.append(_repo_root() / 'frontend')

    for path in candidates:
        if (path / 'scripts' / 'render-email.ts').is_file():
            return path

    # Preserve previous behaviour for error messages when nothing is found.
    if configured:
        return Path(configured).resolve()
    return _repo_root() / 'frontend'


def _pnpm_executable() -> str:
    return shutil.which('pnpm') or 'pnpm'


def _node_executable() -> str:
    return shutil.which('node') or 'node'


def _render_command(fe_dir: Path, template_id: str, props_json: str) -> list[str]:
    """
    Prefer the esbuild bundle baked in production Docker images (~100ms).
    Fall back to tsx for local development when the bundle is absent.
    """
    bundle = fe_dir / 'scripts' / 'render-email.bundle.cjs'
    if bundle.is_file():
        return [_node_executable(), str(bundle), template_id, props_json]

    script = fe_dir / 'scripts' / 'render-email.ts'
    if not script.is_file():
        raise EmailRenderError(f'Render script not found: {script}')

    # pnpm is optional locally: run the frontend's own tsx when pnpm isn't installed.
    local_tsx = fe_dir / 'node_modules' / '.bin' / 'tsx'
    if not shutil.which('pnpm') and local_tsx.is_file():
        return [str(local_tsx), 'scripts/render-email.ts', template_id, props_json]

    return [
        _pnpm_executable(),
        'exec',
        'tsx',
        'scripts/render-email.ts',
        template_id,
        props_json,
    ]


def render_platform_email(
    template_id: str,
    props: Optional[Dict[str, Any]] = None,
    *,
    subject_override: Optional[str] = None,
) -> Dict[str, str]:
    """
    Render a platform email template to HTML and plain text.

    Returns dict with keys: html, text, subject
    """
    props = props or {}
    fe_dir = frontend_dir()
    props_json = json.dumps(props, default=str)
    cmd = _render_command(fe_dir, template_id, props_json)

    env = os.environ.copy()
    app_domain = getattr(settings, 'APP_DOMAIN', 'http://localhost:3000')
    env['NEXT_PUBLIC_APP_URL'] = app_domain.rstrip('/')
    # Node emits UTF-8 HTML (arrows, curly quotes, etc.). On Windows the default
    # console encoding is cp1252, which raises UnicodeDecodeError in the
    # subprocess reader thread and leaves stdout empty.
    env['PYTHONIOENCODING'] = 'utf-8'
    env['PYTHONUTF8'] = '1'

    try:
        completed = subprocess.run(
            cmd,
            cwd=str(fe_dir),
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            env=env,
            timeout=getattr(settings, 'EMAIL_RENDER_TIMEOUT_SECONDS', 30),
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise EmailRenderError('Email render timed out') from exc
    except OSError as exc:
        raise EmailRenderError(f'Failed to run email render: {exc}') from exc

    stdout = (completed.stdout or '').strip()
    stderr = (completed.stderr or '').strip()

    if completed.returncode != 0:
        err = stderr or stdout or 'unknown error'
        try:
            parsed = json.loads(err)
            err = parsed.get('error', err)
        except json.JSONDecodeError:
            pass
        logger.error('Email render failed (%s): %s', template_id, err)
        raise EmailRenderError(str(err))

    if not stdout:
        detail = stderr or 'empty stdout (subprocess may have failed to decode output on Windows)'
        logger.error('Email render returned no output (%s): %s', template_id, detail)
        raise EmailRenderError(detail)

    try:
        payload = json.loads(stdout)
    except json.JSONDecodeError as exc:
        raise EmailRenderError('Invalid JSON from email render') from exc

    subject = subject_override or payload.get('subject') or ''
    return {
        'html': payload.get('html') or '',
        'text': payload.get('text') or '',
        'subject': subject,
    }
