$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting OpenClaude WebSocket-gRPC Bridge (port 3001, manages openclaude gRPC on 50051)..." -ForegroundColor Cyan
$bridge = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory (Join-Path $root "bridge") -PassThru

Write-Host "Starting ieCodez Frontend (Vite on port 5174)..." -ForegroundColor Cyan
$frontend = Start-Process -FilePath "npm" -ArgumentList "run", "dev", "--", "--port", "5174", "--strictPort" -WorkingDirectory (Join-Path $root "ieCodez-frontend") -PassThru

Write-Host ""
Write-Host "All services started:" -ForegroundColor Green
Write-Host "  Bridge + gRPC : http://127.0.0.1:3001 (PID $($bridge.Id))"
Write-Host "  Frontend      : http://localhost:5174 (PID $($frontend.Id))"
Write-Host ""
Write-Host "Press Enter to stop all services..."
Read-Host | Out-Null

foreach ($proc in @($frontend, $bridge)) {
    if ($proc -and -not $proc.HasExited) {
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    }
}
