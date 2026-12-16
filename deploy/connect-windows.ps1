# 本机内部测试。仅使用 Windows OpenSSH，不保存口令。
[CmdletBinding()]
param(
  [string]$Target,
  [int]$SshPort = 0,
  [ValidateSet("ask","setup","normal")][string]$Mode = "ask"
)
$ErrorActionPreference = 'Stop'
$sshPath = (Get-Command -Name 'ssh.exe' -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
if (-not $Target) { $Target = Read-Host '服务器登录名和地址（格式 user@host）' }
if ($Target -notmatch '^[A-Za-z0-9_][A-Za-z0-9._-]{0,62}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}$') { throw '请填写 SSH 用户名@服务器 IPv4 地址或主机名。' }
if ($SshPort -eq 0) {
  $servicePort = Read-Host 'SSH 端口（直接回车使用 22）'
  if ($servicePort) { $SshPort = [int]$servicePort } else { $SshPort = 22 }
}
if ($SshPort -lt 1 -or $SshPort -gt 65535) { throw 'SSH 端口无效。' }
if ($Mode -eq 'ask') {
  $option = Read-Host '首次设置请输入 1，日常登录直接回车'
  if ($option -eq '1') { $Mode = 'setup' } else { $Mode = 'normal' }
}
foreach ($port in @(8787,8790)) {
  $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
  try { $probe.ExclusiveAddressUse = $true; $probe.Start() }
  catch { throw "本机端口 $port 不可使用。请先正常退出占用相同端口的服务，工具不会强制停止进程。" }
  finally { $probe.Stop() }
}
Write-Host '请核实 SSH 主机指纹。密码由 ssh.exe 在本机终端交互读取，不会显示字符。'
Write-Host '成功连接后保持此窗口，不要把激活链接或邀请发给他人。'
Write-Host '柏策  http://127.0.0.1:8787/ledger/'
Write-Host '柏应  http://127.0.0.1:8790/admin/'
$options = @('-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=30','-o','ServerAliveCountMax=3','-o','ConnectTimeout=15','-p',"$SshPort",'-L','127.0.0.1:8787:127.0.0.1:8787','-L','127.0.0.1:8790:127.0.0.1:8790')
if ($Mode -eq 'setup') {
  $cmd = 'if [ $(id -u) = 0 ]; then /opt/biin/private-entry connect; else sudo /opt/biin/private-entry connect; fi'
  & $sshPath @options -t $Target $cmd
} else {
  Write-Host '登录后 SSH 将保持连接，可在浏览器中打开以上地址。结束时按 Ctrl+C。'
  & $sshPath @options -N $Target
}
if ($LASTEXITCODE -ne 0) { throw "SSH 已退出，状态码 $LASTEXITCODE。请核对主机地址、登录名、端口和访问权限。" }
