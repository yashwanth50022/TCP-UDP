$procs = Get-Process java -ErrorAction SilentlyContinue
foreach ($p in $procs) { "stopping java pid $($p.Id)"; Stop-Process -Id $p.Id -Force }
Start-Sleep -Seconds 2
Start-Process -FilePath "java" -ArgumentList "ChatServer" -WorkingDirectory (Resolve-Path "$PSScriptRoot") -WindowStyle Hidden
Start-Sleep -Seconds 3
curl.exe -s http://localhost:8080/api/status
Write-Host ""
Write-Host "RESTARTED"