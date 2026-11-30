"""
Auto-healing Cloudflare Tunnel Manager for PanaEvents MCP.
Runs cloudflared, captures the trycloudflare URL, updates tunnel_url.txt,
and automatically restarts if Cloudflare edge drops or invalidates the tunnel.
"""

import os
import re
import sys
import time
import subprocess
import logging

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [TunnelManager]: %(message)s"
)
logger = logging.getLogger("TunnelManager")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CLOUDFLARED_BIN = os.path.join(BASE_DIR, "cloudflared.exe")
TUNNEL_FILE = os.path.join(BASE_DIR, "tunnel_url.txt")

URL_REGEX = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")
DEAD_PATTERNS = [
    "Unauthorized: Tunnel not found",
    "failed to serve incoming request",
    "connection with edge closed",
    "ERR Register tunnel error from server side"
]


def update_tunnel_file(url: str):
    mcp_url = f"{url.rstrip('/')}/mcp"
    try:
        with open(TUNNEL_FILE, "w", encoding="utf-8") as f:
            f.write(mcp_url + "\n")
        logger.info("Updated %s with: %s", TUNNEL_FILE, mcp_url)
    except Exception as e:
        logger.error("Failed to write %s: %s", TUNNEL_FILE, e)


def run_tunnel_cycle():
    cmd = [
        CLOUDFLARED_BIN,
        "tunnel",
        "--url", "http://127.0.0.1:8080",
        "--http-host-header", "127.0.0.1:8080",
        "--protocol", "http2",
    ]

    logger.info("Starting cloudflared process...")
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        encoding="utf-8",
        errors="replace"
    )

    current_url = None
    unauthorized_count = 0

    try:
        for line in proc.stdout:
            line_str = line.strip()
            if not line_str:
                continue

            # Check for newly assigned URL
            match = URL_REGEX.search(line_str)
            if match and not current_url:
                current_url = match.group(0)
                logger.info(">>> Active Tunnel URL: %s <<<", current_url)
                update_tunnel_file(current_url)

            # Check for death/expiry loop
            if any(p in line_str for p in DEAD_PATTERNS):
                if "Unauthorized: Tunnel not found" in line_str:
                    unauthorized_count += 1
                    logger.warning("Tunnel dead/unauthorized detection (%d/2)", unauthorized_count)
                    if unauthorized_count >= 2:
                        logger.error("Tunnel expired. Terminating to acquire fresh subdomain...")
                        break

            # If cloudflared exited
            if proc.poll() is not None:
                break

    except Exception as e:
        logger.error("Error reading tunnel output: %s", e)

    finally:
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def main():
    if not os.path.exists(CLOUDFLARED_BIN):
        logger.error("cloudflared.exe not found at %s", CLOUDFLARED_BIN)
        sys.exit(1)

    logger.info("PanaEvents MCP Tunnel Watchdog started. Target origin: http://127.0.0.1:8080")
    while True:
        try:
            run_tunnel_cycle()
        except KeyboardInterrupt:
            logger.info("Exiting on KeyboardInterrupt.")
            break
        except Exception as e:
            logger.error("Unexpected error in tunnel cycle: %s", e)
        time.sleep(2)


if __name__ == "__main__":
    main()
