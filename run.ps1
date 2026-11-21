# ==============================================================================
# RecallBridge AI - One-Click Development Launch Script
# ==============================================================================
# Starts both the FastAPI Python Backend and the Next.js Web Frontend.
# Usage:
#   .\run.ps1
# ==============================================================================

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "             Starting RecallBridge AI...                 " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

$RootPath = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. Check Python virtual environment
$VenvPython = Join-Path $RootPath "apps\api\.venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "[!] Python venv not found at apps\api\.venv. Please create it first." -ForegroundColor Yellow
    exit 1
}

# 2. Check Node modules
$WebModules = Join-Path $RootPath "apps\web\node_modules"
if (-not (Test-Path $WebModules)) {
    Write-Host "[*] Installing frontend dependencies..." -ForegroundColor Yellow
    npm install
}

Write-Host "[+] Launching FastAPI API on http://127.0.0.1:8000" -ForegroundColor Cyan
Write-Host "[+] Launching Next.js Web on http://localhost:3000" -ForegroundColor Cyan
Write-Host ""
Write-Host "Press Ctrl + C anytime in this window to stop both servers." -ForegroundColor Gray
Write-Host ""

npm run dev
