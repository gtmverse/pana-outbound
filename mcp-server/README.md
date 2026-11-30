`# Event Management MCP Server

A local [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that connects **Claude Desktop** to your existing Event Management platform via its Django REST APIs.

## Architecture

```
┌─────────────────┐       stdio        ┌─────────────────────────┐       HTTP        ┌─────────────────────────┐
│ Claude Desktop  │ <────────────────> │    Local MCP Server     │ <───────────────> │  Existing Django API    │
│  (Desktop App)  │    JSON-RPC 2.0    │ (mcp-server/server.py)  │   Bearer PAT/JWT  │ (http://127.0.0.1:8000) │
└─────────────────┘                    └─────────────────────────┘                   └───────────┬─────────────┘
                                                                                                 │
                                                                                     ┌───────────┴─────────────┐
                                                                                     │ Business Logic & Postgre│
                                                                                     └─────────────────────────┘
```

The MCP server acts as an authorized, read-only bridge. It does **not** connect directly to the database; it accesses data exclusively through verified Django REST endpoints, maintaining workspace isolation and permissions.

---

## Deliverables in this Package

- `server.py`: Core MCP server using FastMCP and `httpx`.
- `requirements.txt`: Python dependencies (`mcp`, `httpx`, `python-dotenv`, `pydantic`, `pytest`, `pytest-asyncio`).
- `.env.example`: Template for environment configuration.
- `.gitignore`: Prevents secrets, virtual environments, and caches from being committed.
- `tests/test_server.py`: Comprehensive test suite with mocked HTTP interactions.
- `README.md`: Setup, configuration, and operational guide.
- `IMPLEMENTATION_REPORT.md`: Detailed inspection and verification findings.

---

## 1. Installation

The MCP server is completely isolated in the `mcp-server` directory.

### Step 1: Create Dedicated Virtual Environment
In PowerShell:
```powershell
cd E:\event-management\event-management-1\mcp-server
python -m venv .venv
```

### Step 2: Activate and Install Dependencies
```powershell
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

---

## 2. Environment Configuration

Copy the example environment file:
```powershell
Copy-Item .env.example .env
```

Edit `mcp-server/.env`:
```ini
# Backend URL of the running Django application
BACKEND_BASE_URL=http://127.0.0.1:8000

# Authentication Token: Workspace Personal Access Token (pat_...) or JWT Bearer token
# Generate a token in the UI: Workspace Settings > Developers > Personal Access Tokens
WORKSPACE_ACCESS_TOKEN=pat_your_actual_token_here

# Default Workspace UUID (optional - if left blank, automatically discovered from user profile)
WORKSPACE_ID=

# Server name identifier
MCP_SERVER_NAME=event-management-mcp

# Request timeout in seconds
REQUEST_TIMEOUT_SECONDS=15.0

# Maximum items returned in list responses to bound LLM context
MAX_RESPONSE_ITEMS=50
```

### Multi-Tenant Cloud Deployment (Railway / Docker)

When deployed to Railway or the cloud for multiple team members or clients:
- **Do not hardcode `WORKSPACE_ACCESS_TOKEN` in Railway.**
- The server dynamically extracts each user's token and workspace from:
  1. **URL parameter:** `https://.../mcp?token=pat_...`
  2. **URL path:** `https://.../mcp/pat_...`
  3. **Authorization Header:** `Authorization: Bearer pat_...`
- The server queries `GET api/v1/users/users/` using that specific token and automatically binds to that user's active workspace.
- Each user copies their unique Connector URL from the UI (`Settings > Integrations > MCP`), pastes it into Claude or ChatGPT with **No authentication**, and connects directly to their own workspace without any cross-talk or server re-deployments.
1. Log in to the application at `http://localhost:3000` (or your running frontend).
2. Go to **Workspace Settings** → **Developers** → **Personal Access Tokens**.
3. Create a new token and copy the generated `pat_...` string.
4. Paste it into `WORKSPACE_ACCESS_TOKEN`.
*(Standard JWT tokens generated during login are also accepted by the Django REST API).*

---

## 3. Claude Desktop Setup

To connect this MCP server to Claude Desktop on Windows:

### Step 1: Locate Configuration File
The Claude Desktop configuration is located at:
* **Standard / Direct Installer:**
  ```text
  %APPDATA%\Claude\claude_desktop_config.json
  (C:\Users\<YourUsername>\AppData\Roaming\Claude\claude_desktop_config.json)
  ```
* **Microsoft Store / MSIX Package:**
  ```text
  %LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json
  ```

### Step 2: Merge the Configuration
Open or create `claude_desktop_config.json` and merge the `event-management` entry under `mcpServers`. **Do not delete other existing servers**:

```json
{
  "mcpServers": {
    "event-management": {
      "command": "E:\\event-management\\event-management-1\\mcp-server\\.venv\\Scripts\\python.exe",
      "args": [
        "E:\\event-management\\event-management-1\\mcp-server\\server.py"
      ],
      "env": {
        "BACKEND_BASE_URL": "http://127.0.0.1:8000",
        "WORKSPACE_ACCESS_TOKEN": "pat_replace_with_your_actual_token",
        "WORKSPACE_ID": ""
      }
    }
  }
}
```

> **Note on Windows Paths:** Ensure backslashes are escaped (`\\`) in the JSON configuration.

### Step 3: Restart Claude Desktop
Completely close and restart Claude Desktop. You will see the hammer/tools icon in Claude Desktop showing the available event management tools.

---

## 3.1 Claude Web Setup (Custom Connector)

To connect Claude Web to your workspace:
1. In Claude, open **Plugins** from the left sidebar (or go to **Settings**).
2. Click the **Add** dropdown in the top right and select **Add custom connector**.
3. In the modal:
   - **Name:** `Pana Outbound`
   - **MCP server URL:** Paste your personal connector URL from **Settings > Integrations > MCP** (e.g. `https://mcp-server-production-685a7146.up.railway.app/mcp-yisPJusJV_H0rDzfckYPENSXVRp_LjYh?token=pat_...`).
4. Click **Continue**. Claude will verify the connector and load all available tools.

---

## 3.2 ChatGPT Setup (Streamable HTTP)

The MCP server supports **Streamable HTTP** transport natively for ChatGPT:

### Step 1: Start the MCP Server for ChatGPT
Run the server in HTTP mode using the launcher or terminal:
* **Option A (One-click):** Double-click `mcp-server/start_chatgpt_mcp.bat`.
* **Option B (Terminal):**
  ```powershell
  cd E:\event-management\event-management-1\mcp-server
  .\.venv\Scripts\python.exe server.py --transport streamable-http --port 8080
  ```
The server will start listening at: `http://localhost:8080/mcp`.

### Step 2: Connect ChatGPT to PanaEvents MCP
1. In ChatGPT, open **Plugins** from the left sidebar (or go to **Settings** > **Integrations** > **Plugins** and click **Browse directory**).
2. Click the **Add** dropdown in the top right and select **Add custom MCP server**.
3. Configure the server:
   - **Name:** `Pana Outbound MCP`
   - **Connection:** Select **Server URL**
   - **URL:** Enter `http://localhost:8080/mcp` (or your personal connector URL with token from Settings > Integrations > MCP)
   - **Authentication:** Select **No authentication** (if token is embedded in the URL) or **Bearer**
4. Click **Save** / **Add**. ChatGPT will complete the handshake and list all PanaEvents tools!

---

## 4. Available Read-Only Tools

The server implements 17 verified, strictly read-only tools:

| Tool Name | Description | Key Parameters |
|-----------|-------------|----------------|
| `get_workspace_info` | Returns authenticated user profile, active workspace, and memberships | *None* |
| `get_workspace_settings` | Returns workspace settings, default currency, and configuration | `workspace_id` (optional) |
| `list_events` | Lists and searches events with metrics (leads, demos, expenses) | `search`, `segment` (active/completed/all), `participation`, `page`, `page_size` |
| `get_event` | Retrieves comprehensive event details | `event_id` (required), `workspace_id` (optional) |
| `list_leads` | Lists and filters leads with qualification scores | `search`, `event_id`, `status`, `score_range`, `source`, `page`, `page_size` |
| `get_lead` | Retrieves comprehensive lead profile and history | `lead_id` (required), `workspace_id` (optional) |
| `create_lead` | Creates or recaptures a lead in the workspace with automatic scoring | `first_name` (required), `last_name`, `email`, `phone`, `company`, `job_title`, `event_id`, `status`, `notes`, `source` |
| `list_expenses` | Lists expenses and invoices with search and filters | `search`, `event_id`, `page`, `page_size`, `workspace_id` (optional) |
| `get_budget_summary` | Returns financial summary (budget, spent, committed, remaining) | `budget_id` (optional), `workspace_id` (optional) |
| `get_expense_roi` | Returns Return on Investment (ROI) and expense breakdown | `event_id` (optional), `workspace_id` (optional) |
| `list_tasks` | Lists tasks scoped to an event or lead | `event_id` OR `lead_id` (required), `status`, `priority`, `search` |
| `get_task` | Retrieves details of a specific task under an event | `event_id` (required), `task_id` (required), `workspace_id` (optional) |
| `get_my_tasks` | Returns current user's personal open tasks on assigned leads | `bucket` (current/upcoming/pending), `page`, `page_size`, `workspace_id` (optional) |
| `get_dashboard_kpis` | Returns executive KPIs (contacts, leads, demos, revenue influenced) | `start`, `end`, `event_id`, `workspace_id` (optional) |
| `get_dashboard_charts` | Returns chart engagement timeseries and expense category breakdown | `start`, `end`, `event_id`, `workspace_id` (optional) |
| `get_dashboard_summary` | Returns composite dashboard bootstrap payload (KPIs + charts, 60s cache) | `start`, `end`, `event_id`, `workspace_id` (optional) |
| `list_email_sequences` | Lists automated email drip sequences | `workspace_id` (optional) |
| `list_email_campaigns` | Lists broadcast email campaigns *(requires Business/Enterprise plan)* | `workspace_id` (optional) |

*Workspace Isolation: Every workspace-scoped request enforces the authorized workspace of the configured token. If `workspace_id` is passed, it is strictly validated against the token's authorized workspace to prevent arbitrary cross-workspace queries.*

---

## 5. Testing

Unit tests are included in `mcp-server/tests/test_server.py`. They use mocked HTTP responses to verify tool execution, read-only enforcement, error handling, parameter parsing, workspace isolation, plan restriction handling, and response bounding without needing a live network connection or database access.

Run tests using the isolated virtual environment:
```powershell
cd E:\event-management\event-management-1
.\mcp-server\.venv\Scripts\python.exe -m pytest .\mcp-server\tests\test_server.py -v
```

Expected output:
```
39 passed in ~3.2s
```

---

## 6. Security & Isolation

1. **Zero Database Access**: The MCP server never communicates directly with PostgreSQL or Redis. All data passes through Django REST serializers and permission classes.
2. **Permission Preservation**: Django's `WorkspaceMemberMixin` and `WorkspaceModulePermissionMixin` verify permissions for each request.
3. **Stdio Safety**: All diagnostic and error logging is routed to `sys.stderr`. `stdout` is exclusively reserved for JSON-RPC 2.0 messages.
4. **Context Bounding**: All list endpoints cap response sizes (`MAX_RESPONSE_ITEMS`) to protect the LLM context window from being overwhelmed.
5. **No Dangerous Tools**: No unrestricted HTTP proxies, raw SQL runners, shell executors, or write/destructive tools are exposed.

---

## 7. Troubleshooting

### Problem: Claude Desktop displays "Server disconnected" or tools don't appear
- **Check Backend**: Ensure the Django backend is running at `http://127.0.0.1:8000`. Test via PowerShell:
  ```powershell
  Invoke-WebRequest -Uri "http://127.0.0.1:8000/health/" -UseBasicParsing
  ```
- **Check Paths in claude_desktop_config.json**: Ensure absolute paths use double backslashes (`\\`) and point to the Python executable in `mcp-server\.venv\Scripts\python.exe`.
- **Inspect Claude Logs**: Check Claude Desktop logs at `%APPDATA%\Claude\logs\mcp-server-event-management.log`.

### Problem: API returns 401 Unauthorized
- Verify that `WORKSPACE_ACCESS_TOKEN` is set in `mcp-server/.env` (or in `claude_desktop_config.json`).
- Ensure the token starts with `pat_` (or is a valid JWT) and has not expired or been deleted.

### Problem: API returns 403 Forbidden
- Ensure the user/token creator has an active membership in the workspace.
- For email campaigns, verify that the workspace is on a Business or Enterprise tier.
