$ErrorActionPreference = "Continue"
$base = "http://localhost:8080"

function Check($name, $cond, $evidence) {
  if ($cond) { Write-Host "PASS $name $evidence" } else { Write-Host "FAIL $name $evidence" }
}
function PostJson($path, $body) {
  $tmp = [System.IO.Path]::GetTempFileName()
  Set-Content -Path $tmp -Value $body -NoNewline -Encoding ascii
  $raw = curl.exe -s -X POST -H "Content-Type: application/json" --data-binary "@$tmp" "$base$path"
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  return ($raw | ConvertFrom-Json)
}
function GetJson($path) {
  $raw = curl.exe -s "$base$path"
  return ($raw | ConvertFrom-Json)
}
function GetPackets { return @(GetJson "/api/packets") }
function GetMessages { return @((GetJson "/api/messages").messages) }
function GetStatus { return GetJson "/api/status" }

PostJson "/api/settings" '{"udpLossRate":0,"reorderRate":0}' | Out-Null
$st = GetStatus
Check "status-fields" ($null -ne $st.udpLossRate -and $null -ne $st.receivedLossRate -and $null -ne $st.tcpClients -and $null -ne $st.udpClients) "udpLossRate=$($st.udpLossRate) receivedLossRate=$($st.receivedLossRate) tcpClients=$($st.tcpClients) udpClients=$($st.udpClients) mode=$($st.mode)"

$before = (GetPackets).Count
1..10 | ForEach-Object { PostJson "/api/messages" "{`"username`":`"alice`",`"text`":`"tcp check $_`",`"protocol`":`"TCP`"}" | Out-Null }
$all = GetPackets
$newTcp = @($all[$before..($all.Count-1)] | Where-Object { $_.protocol -eq "TCP" })
$deliv = @($newTcp | Where-Object { $_.delivered }).Count
$ordered = $true
for ($i = 1; $i -lt $newTcp.Count; $i++) { if ($newTcp[$i].sequence -le $newTcp[$i-1].sequence) { $ordered = $false } }
$seq0 = if ($newTcp.Count -gt 0) { $newTcp[0].sequence } else { -1 }
$seqN = if ($newTcp.Count -gt 0) { $newTcp[$newTcp.Count-1].sequence } else { -1 }
Check "tcp-reliable" ($newTcp.Count -eq 10 -and $deliv -eq 10 -and $ordered) "newTCP=$($newTcp.Count) delivered=$deliv seq=$seq0..$seqN ordered=$ordered"

PostJson "/api/settings" '{"udpLossRate":100}' | Out-Null
$beforeU = (GetPackets).Count
1..10 | ForEach-Object { PostJson "/api/messages" "{`"username`":`"bob`",`"text`":`"udp lost $_`",`"protocol`":`"UDP`"}" | Out-Null }
$all = GetPackets
$newUdp = @($all[$beforeU..($all.Count-1)] | Where-Object { $_.protocol -eq "UDP" })
$delivU = @($newUdp | Where-Object { $_.delivered }).Count
$lostU = @($newUdp | Where-Object { $_.status -eq "LOST" }).Count
Check "udp-loss-100" ($newUdp.Count -eq 10 -and $delivU -eq 0 -and $lostU -eq 10) "newUDP=$($newUdp.Count) delivered=$delivU lost=$lostU"

PostJson "/api/settings" '{"udpLossRate":0,"reorderRate":100}' | Out-Null
$beforeR = (GetPackets).Count
$reTag = "udp recheck " + (Get-Date -Format "HHmmss")
1..10 | ForEach-Object { PostJson "/api/messages" "{`"username`":`"bob`",`"text`":`"$reTag $_`",`"protocol`":`"UDP`"}" | Out-Null }
Start-Sleep -Milliseconds 500
$all = GetPackets
$newR = @($all[$beforeR..($all.Count-1)] | Where-Object { $_.protocol -eq "UDP" })
$reord = @($newR | Where-Object { $_.status -eq "REORDERED" }).Count
$reMsgs = @(GetMessages | Where-Object { $_.username -eq "bob" -and $_.text -like "$reTag*" }).Count
Check "udp-reorder" ($reord -eq 10 -and $reMsgs -eq 10) "reordered=$reord deliveredMessages=$reMsgs sampled=$($newR.Count)"

PostJson "/api/settings" '{"udpLossRate":42}' | Out-Null
$st3 = GetStatus
Check "settings-sync" ($st3.udpLossRate -eq 42 -and $st3.lossRate -eq 42 -and $st3.rate -eq 42 -and $st3.receivedLossRate -eq 42) "udpLossRate=$($st3.udpLossRate) lossRate=$($st3.lossRate) rate=$($st3.rate) receivedLossRate=$($st3.receivedLossRate)"
PostJson "/api/settings" '{"udpLossRate":0,"reorderRate":20}' | Out-Null

$b = PostJson "/api/burst" '{"username":"alice","protocol":"TCP","count":20}'
Check "burst" ($b.sent -eq 20 -and $b.delivered -eq 20) "sent=$($b.sent) delivered=$($b.delivered) protocol=$($b.protocol)"

$msgs = GetMessages
$a = @($msgs | Where-Object { $_.username -eq "alice" }).Count
$bb = @($msgs | Where-Object { $_.username -eq "bob" }).Count
Check "multi-client" ($a -ge 10 -and $bb -ge 10) "aliceMessages=$a bobMessages=$bb"

$all = GetPackets
$seqs = @($all | ForEach-Object { $_.sequence })
$uniq = @($seqs | Select-Object -Unique).Count
$tss = @($all | ForEach-Object { $_.timestamp })
$uniqTs = @($tss | Select-Object -Unique).Count
Check "packet-records" ($all.Count -ge 40 -and $uniq -ge 30) "records=$($all.Count) distinctSeq=$uniq distinctTimestamps=$uniqTs seqRange=$($seqs[0])..$($seqs[$seqs.Count-1])"

$got = ""
try {
  $client = New-Object System.Net.Sockets.TcpClient
  $client.Connect("127.0.0.1", 5001)
  $stream = $client.GetStream()
  $writer = New-Object System.IO.StreamWriter($stream); $writer.AutoFlush = $true
  $reader = New-Object System.IO.StreamReader($stream)
  $writer.WriteLine("JOIN carol")
  $writer.WriteLine("carol|hello over raw TCP")
  $deadline = (Get-Date).AddSeconds(4)
  while ((Get-Date) -lt $deadline) {
    $task = $reader.ReadLineAsync()
    if (-not $task.Wait(500)) { continue }
    $line = $task.Result
    if ($null -eq $line) { break }
    $got = $line
    if ($line -like "*hello over raw TCP*") { break }
  }
  $writer.WriteLine("/bye"); $client.Close()
  Check "raw-tcp-socket" ($got -like "*hello over raw TCP*") "receivedLine=$got"
} catch {
  Check "raw-tcp-socket" $false "error=$($_.Exception.Message)"
}
Write-Host "DONE"