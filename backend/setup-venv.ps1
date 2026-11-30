# Create backend .venv (if missing), install requirements, run migrations.
# Use this when `python manage.py migrate` fails with: No module named 'django'
$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
Set-Location $Root

$VenvPython = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating .venv in backend..."
    py -3 -m venv .venv
    if (-not (Test-Path $VenvPython)) {
        python -m venv .venv
    }
}
if (-not (Test-Path $VenvPython)) {
    throw "Could not create .venv. Install Python 3 and try again."
}

& $VenvPython -m pip install --upgrade pip
& $VenvPython -m pip install -r (Join-Path $Root "requirements.txt")
& $VenvPython (Join-Path $Root "manage.py") migrate @args
Write-Host "Done."
