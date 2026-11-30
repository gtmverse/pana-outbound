# How to Import Postman Collection

## Method 1: Import via Postman UI (Recommended)

1. **Open Postman Desktop App** (or web version)

2. **Click "Import" button** (top left corner)

3. **Choose one of these options:**
   - **Option A**: Click "Upload Files" and select:
     - `postman/collections/event-management-api.postman_collection.json`
     - `postman/environments/local.postman_environment.json`
   - **Option B**: Drag and drop the files directly into Postman

4. **After import**, you should see:
   - Collection: "Event Management API" in the left sidebar
   - Environment: "Local Development" in the environment dropdown (top right)

5. **Select the environment**: Click the environment dropdown (top right) and select "Local Development"

## Method 2: Import via File Menu

1. Open Postman
2. Go to **File → Import**
3. Click **"Upload Files"**
4. Navigate to `postman/collections/event-management-api.postman_collection.json`
5. Click **"Import"**
6. Repeat for the environment file: `postman/environments/local.postman_environment.json`

## Method 3: Using Postman CLI (if installed)

If you have Postman CLI installed:

```bash
cd /event-management
postman collection import postman/collections/event-management-api.postman_collection.json
postman environment import postman/environments/local.postman_environment.json
```

## Troubleshooting

### Collection not showing after import?

1. **Check the left sidebar**: Collections appear in the left sidebar under "Collections"
2. **Refresh Postman**: Try closing and reopening Postman
3. **Check for errors**: Look at the import results - there might be validation errors
4. **Verify JSON**: The JSON file should be valid (we've already validated it)

### Environment not showing?

1. **Check environment dropdown**: Top right corner of Postman
2. **Click the eye icon**: Make sure "Local Development" is selected
3. **Check if imported**: Go to the environments tab (gear icon) to see all environments

### Still not working?

Try this:

1. Open the collection file in a text editor
2. Copy all the content
3. In Postman, click "Import" → "Raw text"
4. Paste the JSON content
5. Click "Import"

## Quick Test

After importing:

1. Select "Local Development" environment
2. Open "Authentication" → "Login"
3. Update the `base_url` variable if needed (default is `http://localhost:8000`)
4. Click "Send" to test
