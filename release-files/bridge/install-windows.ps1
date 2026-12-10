# Installs Pyrite on Windows for this user only, from the unzipped trial folder. Install Pyrite.cmd
# runs it; running it again repeats every step safely. It writes only Pyrite's own files and keys:
#   %LOCALAPPDATA%\Pyrite\app                  a copy of the whole package, which everything points at
#   %LOCALAPPDATA%\Pyrite\app\bridge\pyrite-bridge.bat
#   %LOCALAPPDATA%\Pyrite\cwd, config.json and com.pyrite.bridge.json
#   HKCU\Software\Google\Chrome\NativeMessagingHosts\com.pyrite.bridge
#   HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.pyrite.bridge
# When %USERPROFILE%\.local\bin\claude.exe is missing it runs Anthropic's own Claude Code installer,
# which puts it there. It reads, never writes, HKLM: only to find msedge.exe or chrome.exe.
#
#   powershell -ExecutionPolicy Bypass -File install-windows.ps1 [-Model id] [-DryRun] [-LoginWaitSeconds n]
#
# -DryRun (0.3.6) changes nothing: no file, folder, registry key, clipboard or browser window, no download and no
# claude probe. It says what it would do, and what it can check without changing anything: whether the downloads it
# would need answer, whether claude.exe is there, and every path it would write. It ends "dry run: nothing installed".
#
# The Claude login (0.3.6): when claude is not logged in, the installer opens claude's own window for it and waits at
# most -LoginWaitSeconds (600, ten minutes) for that window to close, so a run with no one at the keyboard ends with
# a clear message instead of hanging.
#
# Written for Windows PowerShell 5.1, the one every Windows 10 and 11 has: ASCII only, and none of
# PowerShell 7's operators.
# Pyrite 0.2.21: the default model is Sonnet 5.5, the one the maintainer runs (was Opus 5.5)
param([string]$Model = 'claude-sonnet-5-5', [switch]$DryRun, [int]$LoginWaitSeconds = 600)
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 still offers TLS 1.0 first, which claude.ai refuses.
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'

# Anything unforeseen still ends the way every failure here does, readable in the window.
trap {
  Write-Host ''
  Write-Host ('FAIL ' + $_.Exception.Message)
  Write-Host 'Send a screenshot of this window.'
  exit 1
}

# Must equal EXTENSION_ID in pyrite-bridge.mjs; a unit test keeps the two equal.
$ExtensionId = 'hegfbajilkihmgclmnajpkhckogfplni'
$HostName = 'com.pyrite.bridge'
# 0.3.6: when the plan can't run $Model, the fallback is Claude Code's own default model (a probe with no --model; its
# id read from the probe's answer), never $Model again. Before 0.3.6 it was 'claude-sonnet-5-5', the default $Model
# itself, so the fallback only asked the same model twice.
# Must equal MODEL in pyrite-bridge.mjs: a model the config may name.
$ModelPattern = '^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,63}$'
$ClaudeInstallUrl = 'https://claude.ai/install.ps1'
# Copied from AUTH_TEXT in pyrite-bridge.mjs, the bridge's own "not logged in" test; a unit test keeps
# the two equal. -match ignores case, as the bridge's /i does.
$AuthText = '/login|not logged in|invalid api key|oauth token|oauth session expired|failed to authenticate|login expired'
$Ask = 'reply with the word ok'
# Node.js for Windows, pinned to the exact files verified for this package. Their source is
# vendor/node-win-x64/VERSION; make-trial.sh fails when these differ from it.
$NodeVersion = 'v24.21.0'
$NodeZipName = 'node-v24.21.0-win-x64.zip'
$NodeZipSha256 = '158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541'
$NodeExeSha256 = 'ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32'
$NodeUrl = 'https://nodejs.org/dist/' + $NodeVersion + '/' + $NodeZipName

# Windows PowerShell 5.1 has no $IsWindows; only pwsh off Windows sets it false.
$OnWindows = ($null -eq $IsWindows) -or $IsWindows
$LocalAppData = $env:LOCALAPPDATA
if (-not $LocalAppData) { $LocalAppData = Join-Path (Join-Path $HOME 'AppData') 'Local' }
$UserProfile = $env:USERPROFILE
if (-not $UserProfile) { $UserProfile = $HOME }

# The unzipped folder: the parent of bridge\.
$Package = Split-Path -Parent $PSScriptRoot
$Pyrite = Join-Path $LocalAppData 'Pyrite'
$App = Join-Path $Pyrite 'app'
$Cwd = Join-Path $Pyrite 'cwd'
$ConfigPath = Join-Path $Pyrite 'config.json'
$ManifestPath = Join-Path $Pyrite ($HostName + '.json')
$AppBridge = Join-Path $App 'bridge'
$BatPath = Join-Path $AppBridge 'pyrite-bridge.bat'
$NodeExe = Join-Path (Join-Path $App 'node') 'node.exe'
$ExtensionDir = Join-Path $App 'extension'
# The native installer's claude.exe. npm's claude.cmd and claude.ps1 need a shell, and the bridge refuses those.
$Claude = Join-Path (Join-Path (Join-Path $UserProfile '.local') 'bin') 'claude.exe'
$ChromeKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\' + $HostName
$EdgeKey = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\' + $HostName

function Stop-Install([string]$Why) {
  Write-Host ''
  Write-Host ('FAIL ' + $Why)
  exit 1
}

# UTF-8 without a byte-order mark: Windows PowerShell's own Set-Content -Encoding UTF8 adds one. A dry run writes
# nothing: it names the file and shows what would go in it.
function Write-PyriteFile([string]$Path, [string]$Text) {
  if ($DryRun) {
    Write-Host ('would write ' + $Path)
    Write-Host $Text
    return
  }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Path) | Out-Null
  [System.IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding $false))
  Write-Host ('write    ' + $Path)
}

# A dry run's check of a download it would need: a HEAD request, which changes nothing.
function Test-Download([string]$Url) {
  try {
    $Req = [System.Net.WebRequest]::Create($Url)
    $Req.Method = 'HEAD'
    $Req.Timeout = 15000
    $Resp = $Req.GetResponse()
    $Code = [int]$Resp.StatusCode
    $Resp.Close()
    return ('reachable (HTTP ' + $Code + ')')
  } catch {
    return ('NOT reachable: ' + $_.Exception.Message)
  }
}

# The login window: claude.exe alone is waited for, not whatever it leaves running, and at most $Seconds (0.3.6: before,
# with no limit, a run with no one at the keyboard waited forever). True when it closed in time.
function Wait-Login($Process, [int]$Seconds) {
  return $Process.WaitForExit([Math]::Max($Seconds, 1) * 1000)
}

# The model a probe's JSON answer ran on (claude -p --output-format json): the modelUsage entry with the most output
# tokens; null when none can be read or its name is not one the bridge's config takes.
function Get-ProbeModel([string]$Json) {
  try {
    $Answer = $Json | ConvertFrom-Json
  } catch {
    return $null
  }
  if ($null -eq $Answer -or $null -eq $Answer.modelUsage) { return $null }
  $Best = $null
  $BestOut = -1
  foreach ($Entry in $Answer.modelUsage.PSObject.Properties) {
    $Out = 0
    if ($null -ne $Entry.Value.outputTokens) { $Out = [double]$Entry.Value.outputTokens }
    if ($Out -gt $BestOut) { $Best = $Entry.Name; $BestOut = $Out }
  }
  if ($null -eq $Best -or $Best -notmatch $ModelPattern) { return $null }
  return $Best
}

# claude -p with one short question, run in Pyrite's own cwd, 90 s at most. Ok is a clean answer;
# Auth is the bridge's not-logged-in text anywhere in what it printed; Last is its last line.
function Invoke-Probe([string[]]$Extra) {
  $Out = [System.IO.Path]::GetTempFileName()
  $Err = [System.IO.Path]::GetTempFileName()
  $Arguments = @('-p') + $Extra + @('--max-turns', '1', ('"' + $Ask + '"'))
  $P = Start-Process -FilePath $Claude -ArgumentList $Arguments -WorkingDirectory $Cwd -NoNewWindow -PassThru -RedirectStandardOutput $Out -RedirectStandardError $Err
  # Windows PowerShell 5.1 loses the exit code unless the handle is taken before the process ends
  $Handle = $P.Handle
  $Done = $P.WaitForExit(90000)
  if (-not $Done) {
    try { $P.Kill() } catch { }
  }
  $Stdout = [string](Get-Content -Raw -LiteralPath $Out)
  $Text = $Stdout + [string](Get-Content -Raw -LiteralPath $Err)
  Remove-Item -LiteralPath $Out, $Err -Force -ErrorAction SilentlyContinue
  $Lines = @($Text -split "`r?`n" | Where-Object { $_.Trim() -ne '' })
  $Last = 'claude printed nothing'
  if ($Lines.Count -gt 0) { $Last = $Lines[$Lines.Count - 1].Trim() }
  if (-not $Done) { $Last = 'claude did not answer within 90 s' }
  $Auth = $Text -match $AuthText
  return @{ Ok = ($Done -and $P.ExitCode -eq 0 -and -not $Auth); Auth = $Auth; Last = $Last; Out = $Stdout }
}

Write-Host 'Pyrite install'
if ($DryRun) { Write-Host 'Dry run: nothing is written, set, downloaded or opened, and claude is not run; the lines below say what would be done' }
Write-Host ''

# The package must be whole: a file opened straight from the zip runs alone, without its folder.
foreach ($Part in @('extension\manifest.json', 'bridge\pyrite-bridge.mjs', 'utils\claude\deep-system-prompt.md')) {
  if (-not (Test-Path -LiteralPath (Join-Path $Package $Part))) { Stop-Install ('This folder is missing ' + $Part + '. Extract the whole zip (right-click it, Extract All), then run Install Pyrite.cmd from the extracted folder.') }
}

function Test-NodeExe([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
  return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $NodeExeSha256
}

function Stop-Download([string]$Why) {
  Stop-Install ('Could not download Node.js: ' + $Why + '. Check the internet connection and run Install Pyrite.cmd again.')
}

# a. The app copy, so the download can be deleted. A node folder (the backup package has one) is
# left alone when the app already holds the pinned node.exe, since a running bridge holds it open.
$AppTarget = $App
$FromApp = [System.IO.Path]::GetFullPath($Package).TrimEnd('\', '/') -eq [System.IO.Path]::GetFullPath($AppTarget).TrimEnd('\', '/')
if ($FromApp) {
  Write-Host ('app      ' + $App + ' (running from it)')
} elseif ($DryRun) {
  Write-Host ('would copy ' + $Package + ' -> ' + $App)
} else {
  Write-Host ('copy     ' + $Package + ' -> ' + $App)
  New-Item -ItemType Directory -Force -Path $AppTarget | Out-Null
  $OldExtension = Join-Path $AppTarget 'extension'
  if (Test-Path -LiteralPath $OldExtension) { Remove-Item -LiteralPath $OldExtension -Recurse -Force }
  foreach ($Item in Get-ChildItem -LiteralPath $Package -Force) {
    if ($Item.Name -eq 'node') {
      if (Test-NodeExe (Join-Path (Join-Path $AppTarget 'node') 'node.exe')) { continue }
    }
    Copy-Item -LiteralPath $Item.FullName -Destination $AppTarget -Recurse -Force
  }
}
if ($DryRun) {
  Write-Host ('would create ' + $Cwd)
} else {
  Write-Host ('create   ' + $Cwd)
  New-Item -ItemType Directory -Force -Path $Cwd | Out-Null
}

# Node.js: the pinned node.exe in the app (bundled, or from an earlier run), else the pinned zip
# from nodejs.org. WebClient, not Invoke-WebRequest, whose 5.1 progress bar slows a big download.
$NodeTarget = $NodeExe
$PackageNode = Join-Path (Join-Path $Package 'node') 'node.exe'
if (Test-NodeExe $NodeTarget) {
  Write-Host ('node     ' + $NodeExe)
} elseif ($DryRun -and (Test-NodeExe $PackageNode)) {
  Write-Host ('node     the package''s own ' + $PackageNode + ' would be copied with the app')
} elseif ($DryRun) {
  Write-Host ('would download ' + $NodeUrl + ' and check its SHA-256, then node.exe''s: ' + (Test-Download $NodeUrl))
} else {
  Write-Host ('Downloading Node.js ' + $NodeVersion + ' (about 37 MB)')
  $NodeDir = Split-Path -Parent $NodeTarget
  $NodeZip = Join-Path ([System.IO.Path]::GetTempPath()) ('pyrite-' + [System.Guid]::NewGuid().ToString('N') + '.zip')
  try {
    (New-Object System.Net.WebClient).DownloadFile($NodeUrl, $NodeZip)
  } catch {
    Remove-Item -LiteralPath $NodeZip -Force -ErrorAction SilentlyContinue
    Stop-Download $_.Exception.Message
  }
  if ((Get-FileHash -LiteralPath $NodeZip -Algorithm SHA256).Hash -ne $NodeZipSha256) {
    Remove-Item -LiteralPath $NodeZip -Force
    Stop-Download 'the download is not the expected file'
  }
  try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    New-Item -ItemType Directory -Force -Path $NodeDir | Out-Null
    $Zip = [System.IO.Compression.ZipFile]::OpenRead($NodeZip)
    try {
      foreach ($Name in @('node.exe', 'LICENSE')) {
        $Entry = $Zip.GetEntry('node-' + $NodeVersion + '-win-x64/' + $Name)
        if ($null -eq $Entry) { throw ($Name + ' is not in the zip') }
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($Entry, (Join-Path $NodeDir $Name), $true)
      }
    } finally {
      $Zip.Dispose()
    }
  } catch {
    Remove-Item -LiteralPath $NodeZip -Force -ErrorAction SilentlyContinue
    Stop-Download $_.Exception.Message
  }
  Remove-Item -LiteralPath $NodeZip -Force
  if (-not (Test-NodeExe $NodeTarget)) { Stop-Download 'node.exe is not the expected file' }
  # the same VERSION make-trial.sh ships: version, zip, the zip's SHA-256, node.exe's
  [System.IO.File]::WriteAllText((Join-Path $NodeDir 'VERSION'), ($NodeVersion + "`n" + $NodeZipName + "`n" + $NodeZipSha256 + "`n" + $NodeExeSha256 + "`n"), (New-Object System.Text.UTF8Encoding $false))
  Write-Host ('node     ' + $NodeExe)
}

# b. The Claude CLI.
if (Test-Path -LiteralPath $Claude -PathType Leaf) {
  Write-Host ('claude   ' + $Claude + ($(if ($DryRun) { ' (found)' } else { '' })))
} elseif ($DryRun) {
  Write-Host ('claude   not at ' + $Claude + '; would run Anthropic''s installer: irm ' + $ClaudeInstallUrl + ' | iex: ' + (Test-Download $ClaudeInstallUrl))
} else {
  Write-Host 'Installing Claude Code''s command line (Anthropic''s installer)'
  # its own PowerShell, so an exit inside Anthropic's script cannot end this one
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm https://claude.ai/install.ps1 | iex"
  $InstallerExit = $LASTEXITCODE
  if (-not (Test-Path -LiteralPath $Claude -PathType Leaf)) { Stop-Install ('Claude Code did not install (the installer exited with ' + $InstallerExit + '). Send a screenshot of this window.') }
  Write-Host ('claude   ' + $Claude)
}

# c. The login, then d. the model.
if ($DryRun) {
  Write-Host ('would probe: claude.exe -p --max-turns 1 "' + $Ask + '" in ' + $Cwd + ', and open claude to log in (waiting at most ' + $LoginWaitSeconds + ' s) if it is not')
  Write-Host ('would probe: claude.exe -p --model ' + $Model + ' --max-turns 1, then with no --model (Claude Code''s own default) if that fails')
} else {
  Write-Host 'Checking the Claude login'
  $Probe = Invoke-Probe @()
  if ($Probe.Auth) {
    Write-Host ('Log in to Claude in the window that opens, then close that window (Pyrite waits ' + [Math]::Round($LoginWaitSeconds / 60) + ' min at most)')
    $Login = Start-Process -FilePath $Claude -WorkingDirectory $Cwd -PassThru
    if (-not (Wait-Login $Login $LoginWaitSeconds)) {
      Stop-Install ('The Claude login window was still open after ' + [Math]::Round($LoginWaitSeconds / 60) + ' min. Finish logging in there and close it, then run Install Pyrite.cmd again.')
    }
    $Probe = Invoke-Probe @()
    if ($Probe.Auth) { Stop-Install 'Log in to Claude, then run Install Pyrite.cmd again.' }
  }
  Write-Host ('Checking the model ' + $Model)
  $Probe = Invoke-Probe @('--model', $Model)
  if ($Probe.Auth) { Stop-Install 'Log in to Claude, then run Install Pyrite.cmd again.' }
  if (-not $Probe.Ok) {
    # Claude Code's own default: no --model, and the answer names the model it ran on
    $Second = Invoke-Probe @('--output-format', 'json')
    if ($Second.Auth) { Stop-Install 'Log in to Claude, then run Install Pyrite.cmd again.' }
    $Default = $null
    if ($Second.Ok) { $Default = Get-ProbeModel $Second.Out }
    if ($null -eq $Default) {
      Write-Host ''
      Write-Host ('FAIL ' + $Model + ': ' + $Probe.Last)
      if ($Second.Ok) { Write-Host 'FAIL Claude Code answered with no --model, but the model it ran on could not be read' } else { Write-Host ('FAIL with no --model: ' + $Second.Last) }
      Write-Host 'Send a screenshot of this window.'
      exit 1
    }
    if ($Default -eq $Model) {
      Write-Host ('The first check of ' + $Model + ' failed (' + $Probe.Last + '); Claude Code''s own default is that same model and answered, so Pyrite will use it.')
    } else {
      Write-Host ('Your plan can''t run ' + $Model + '. Pyrite will use ' + $Default + ', Claude Code''s own default.')
    }
    $Model = $Default
  }
}

# e. The registration. The deep check runs the model at its own effort (DEEP_EFFORT in
# pyrite-bridge.mjs), so the config names no effort.
$Config = [ordered]@{ node = $NodeExe; claude = $Claude; cwd = $Cwd; model = $Model }
$Manifest = [ordered]@{
  name = $HostName
  description = 'Pyrite bridge'
  path = $BatPath
  type = 'stdio'
  allowed_origins = @('chrome-extension://' + $ExtensionId + '/')
}
# The bundled node.exe beside the bridge, both found from this .bat's own folder at run time
# (%~dp0 ends in a backslash), so a user folder named in any alphabet needs no code page here.
$Bat = '@echo off' + "`r`n" + '"%~dp0..\node\node.exe" "%~dp0pyrite-bridge.mjs" %*' + "`r`n"
Write-PyriteFile $ConfigPath (($Config | ConvertTo-Json) + "`n")
Write-PyriteFile $BatPath $Bat
Write-PyriteFile $ManifestPath (($Manifest | ConvertTo-Json) + "`n")
foreach ($RegKey in @($ChromeKey, $EdgeKey)) {
  Write-Host ($(if ($DryRun) { 'would set ' } else { 'registry ' }) + $RegKey + ' (default) = ' + $ManifestPath)
  if (-not $DryRun) {
    New-Item -Path $RegKey -Force | Out-Null
    Set-Item -Path $RegKey -Value $ManifestPath
  }
}
# The installer's own read-back of what it just wrote, in PowerShell, which reads any alphabet. A
# failed check here or in the self-test is kept, and said after the hand-off, which runs either way.
$SelfTestFailed = $false
if (-not $DryRun) {
  foreach ($Pair in @(@('Chrome', $ChromeKey), @('Edge', $EdgeKey))) {
    $Wrote = (Get-Item $Pair[1]).GetValue('') -eq $ManifestPath
    if ($Wrote) { Write-Host ('PASS ' + $Pair[0] + ' registration: ' + $ManifestPath) } else {
      Write-Host ('FAIL ' + $Pair[0] + ' registration: not read back')
      $SelfTestFailed = $true
    }
  }
}

# f. The self-test, with the bundled node, as the browser will run the bridge.
Write-Host ''
if ($DryRun) {
  Write-Host ('would run: "' + $NodeExe + '" "' + (Join-Path $AppBridge 'pyrite-bridge.mjs') + '" --selftest')
} else {
  Write-Host 'Self-test (this can take up to 3 minutes)'
  & $NodeExe (Join-Path $AppBridge 'pyrite-bridge.mjs') --selftest
  # kept, not acted on yet: the hand-off below runs either way
  if ($LASTEXITCODE -ne 0) { $SelfTestFailed = $true }
}

# g. The hand-off: the folder to load in the clipboard, and the browser on its extensions page.
# 0.2.13: Edge first (Pyrite is an Edge extension, and the bundled CLAUDE.md and READ-ME say Edge),
# Chrome only when Edge is not found. Both are registered above either way.
Write-Host ''
function Find-AppPath([string]$Exe) {
  foreach ($Hive in @('HKLM:', 'HKCU:')) {
    $AppPath = $Hive + '\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\' + $Exe
    if (Test-Path -LiteralPath $AppPath) {
      $Found = [string](Get-Item -LiteralPath $AppPath).GetValue('')
      $Found = $Found.Trim('"')
      if ($Found -and (Test-Path -LiteralPath $Found -PathType Leaf)) { return $Found }
    }
  }
  return $null
}
$Browser = 'Edge'
$BrowserPage = 'edge://extensions'
$BrowserExe = $null
if ($OnWindows) {
  $BrowserExe = Find-AppPath 'msedge.exe'
  if ($null -eq $BrowserExe) {
    $Chrome = Find-AppPath 'chrome.exe'
    if ($null -ne $Chrome) { $BrowserExe = $Chrome; $Browser = 'Chrome'; $BrowserPage = 'chrome://extensions' }
  }
}
# 0.3.6: a dry run sets no clipboard and opens no browser, and never says "installed"
if ($DryRun) {
  Write-Host ('would put in the clipboard: ' + $ExtensionDir)
  if ($null -ne $BrowserExe) { Write-Host ('would open ' + $Browser + ' (' + $BrowserExe + ') on ' + $BrowserPage) } else { Write-Host 'would ask you to open Edge on edge://extensions (no Edge or Chrome found)' }
  Write-Host ''
  Write-Host 'dry run: nothing installed'
  exit 0
}
if ($OnWindows) { Set-Clipboard -Value $ExtensionDir }
Write-Host ('The folder to load (in your clipboard): ' + $ExtensionDir)
if ($null -ne $BrowserExe) {
  Start-Process -FilePath $BrowserExe -ArgumentList $BrowserPage
} else {
  Write-Host 'Open Edge and go to edge://extensions (in Chrome: chrome://extensions)'
}
Write-Host ''
Write-Host 'Pyrite helper installed.'
Write-Host ('Next, in ' + $Browser + '''s extensions page: turn on Developer mode, click Load unpacked, click the Folder box at the bottom, press Ctrl+V, press Enter, then click Select Folder.')
if ($SelfTestFailed) {
  Write-Host ''
  Write-Host ('Some checks failed. Take a screenshot of this window and send it back, then carry on in ' + $Browser + '.')
  exit 1
}
