@echo off
title PanaEvents MCP Server & Tunnel for ChatGPT
cd /d "%~dp0"
echo ========================================================
echo   PanaEvents MCP Server ^& Tunnel Watchdog
echo ========================================================
echo.
echo Starting Auto-Healing Tunnel Manager in background...
start "MCP Cloudflare Tunnel" /min .venv\Scripts\python.exe tunnel_manager.py
echo.
echo Starting FastMCP Server on http://0.0.0.0:8080 ...
echo Press CTRL+C to stop the server.
echo.
.venv\Scripts\python.exe server.py --transport streamable-http --port 8080
pause
