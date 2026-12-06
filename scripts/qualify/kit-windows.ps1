# The device kit's steps on real Windows, in the shell that runs it (Windows PowerShell 5.1 or PowerShell 7):
# ZACNETE.md steps 3 and 4 and every command line of the kit's AGENTS.md, run exactly as the agent in ChatGPT
# Desktop runs them, against a hosted account reached by the system OpenSSH client through an alias and a pinned
# host key (.github/workflows/kit-windows.yml prepares both). Each line prints one PASS or FAIL; the last line is
# `kit-windows: PASS` or `kit-windows: FAIL`. Usage: kit-windows.ps1 <kit directory> <alias> <Lazurio root>.
param([string]$Kit, [string]$Alias, [string]$Root)
$ErrorActionPreference = 'Continue'
$failed = 0
function Result([string]$Step, [bool]$Ok, [string]$Detail) {
  if ($Ok) { Write-Output "PASS $Step $Detail" } else { Write-Output "FAIL $Step $Detail"; $script:failed++ }
}
Write-Output "shell: $($PSVersionTable.PSEdition) $($PSVersionTable.PSVersion)"
Result 'OpenSSH client present' (Test-Path 'C:\Windows\System32\OpenSSH\ssh.exe') ''

# ZACNETE.md step 2, its test.
ssh -n $Alias true
Result 'ssh <alias> true' ($LASTEXITCODE -eq 0) "exit $LASTEXITCODE"

# ZACNETE.md step 3, word for word with the alias and the path filled in.
$line = "ssh -n $Alias `"cd $Root && pwd -P && test -s AGENTS.md && echo OK`""
$out = Invoke-Expression $line
$resolved = ($out | Select-Object -First 1)
Result 'step 3: the Lazurio root' (($LASTEXITCODE -eq 0) -and (($out | Select-Object -Last 1) -eq 'OK')) "exit $LASTEXITCODE root $resolved"

# ZACNETE.md step 4: the local project, AGENTS.md with ALIAS and KOREN replaced, saved as UTF-8 without a BOM.
$local = Join-Path $env:USERPROFILE "Lazurio-$Alias"
New-Item -ItemType Directory -Force -Path $local | Out-Null
Copy-Item (Join-Path $Kit 'ZACNETE.md') $local -Force
$text = [IO.File]::ReadAllText((Join-Path $Kit 'AGENTS.md'), [Text.Encoding]::UTF8)
$text = $text.Replace('ALIAS', $Alias).Replace('KOREN', $resolved)
[IO.File]::WriteAllText((Join-Path $local 'AGENTS.md'), $text, (New-Object Text.UTF8Encoding $false))
$written = [IO.File]::ReadAllText((Join-Path $local 'AGENTS.md'), [Text.Encoding]::UTF8)
Result 'step 4: local AGENTS.md' ((-not $written.Contains('KOREN')) -and $written.Contains("ssh -n $Alias ")) $local

# Every command line of the local AGENTS.md that runs on its own, in the order of the file. The scp example
# with placeholder paths runs below with real ones.
$lines = $written -split "`r?`n" | Where-Object { $_ -match '^ssh -n ' -and $_ -notmatch '/cesta/v/Prostredi' }
foreach ($l in $lines) {
  $out = Invoke-Expression $l 2>&1
  $code = $LASTEXITCODE
  $first = ($out | Select-Object -First 1)
  Result "line: $($l.Substring(0, [Math]::Min(90, $l.Length)))" ($code -eq 0 -and $out) "exit $code first: $first"
}
# The Integrations line stands inside the text, not on its own line.
$integrations = "ssh -n $Alias `". ~/.profile >/dev/null 2>&1; lazurio integrations list --json`""
$out = (Invoke-Expression $integrations) -join "`n"
$json = $false; try { $null = $out | ConvertFrom-Json; $json = $true } catch {}
Result 'line: integrations list --json' (($LASTEXITCODE -eq 0) -and $json) "exit $LASTEXITCODE"

# Files both ways through scp, checked by digest, with a name in Czech.
# Built from code points: Windows PowerShell 5.1 reads a script without a BOM in the ANSI code page.
$name = 'vstup-' + (-join ([char[]](0x11B, 0x161, 0x10D, 0x159, 0x17E, 0xFD, 0xE1, 0xED, 0xE9))) + '.txt'
$src = Join-Path $env:TEMP $name
[IO.File]::WriteAllText($src, "Lazurio kit-windows $([guid]::NewGuid())`n", (New-Object Text.UTF8Encoding $false))
$remoteDir = "$resolved/../kit-windows-test"
ssh -n $Alias "mkdir -p '$remoteDir'"
scp $src "${Alias}:$remoteDir/$name"
$scpUp = $LASTEXITCODE
$remote = ((ssh -n $Alias "sha256sum '$remoteDir/$name'") -split ' ')[0]
$localHash = (Get-FileHash -Algorithm SHA256 $src).Hash.ToLower()
Result 'scp to the Environment, digest equal' (($scpUp -eq 0) -and ($remote -eq $localHash)) "local $localHash remote $remote"
$back = Join-Path $env:TEMP "zpet-$name"
scp "${Alias}:$remoteDir/$name" $back
Result 'scp back, digest equal' (($LASTEXITCODE -eq 0) -and ((Get-FileHash -Algorithm SHA256 $back).Hash.ToLower() -eq $localHash)) ''
ssh -n $Alias "rm -rf '$remoteDir'"

if ($failed -eq 0) { Write-Output 'kit-windows: PASS' } else { Write-Output "kit-windows: FAIL ($failed)"; exit 1 }
