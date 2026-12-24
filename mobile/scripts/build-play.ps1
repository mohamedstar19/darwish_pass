# Builds the Google Play bundle: mobile\out\play\DarwishPass-play-<version>.aab
# Needs the upload key (make-play-key.ps1, once).
#   -Unsigned   build without the key, only to check that it builds
param([switch]$Unsigned)
$ErrorActionPreference = 'Stop'
$mobile = Split-Path $PSScriptRoot
$gradle = Get-Content "$mobile\android\app\build.gradle" -Raw
$version = [regex]::Match($gradle, 'versionName "([0-9.]+)"').Groups[1].Value
if (-not $version) { throw "No versionName in build.gradle" }

if (-not $env:DPASS_KEY_PASS) { $env:DPASS_KEY_PASS = [Environment]::GetEnvironmentVariable('DPASS_KEY_PASS', 'User') }
$signed = (Test-Path "$mobile\keys\darwish-pass-play.jks") -and $env:DPASS_KEY_PASS -and -not $Unsigned
if (-not $signed -and -not $Unsigned) { throw 'No upload key yet: run make-play-key.ps1 first' }

# npm and Gradle write notes to stderr, which must not count as a failure here.
$ErrorActionPreference = 'Continue'
Push-Location (Split-Path $mobile)
try {
  & npm.cmd run sync -w mobile
  if ($LASTEXITCODE -ne 0) { throw 'web build failed' }
  $tasks = @('bundleRelease'); if ($signed) { $tasks += '-Pplay' }
  & node "$PSScriptRoot\gradle.mjs" @tasks
  if ($LASTEXITCODE -ne 0) { throw 'gradle bundleRelease failed' }
} finally { Pop-Location }
$ErrorActionPreference = 'Stop'

$aab = "$mobile\android\app\build\outputs\bundle\release\app-release.aab"
if (-not $signed) { Write-Host "OK (UNSIGNED, not for upload)  $aab"; return }

# Play refuses debug-signed bundles, so make sure it's really our key.
$cert = & 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe' -printcert -jarfile $aab | Out-String
if ($cert -notmatch 'CN=Darwish Pass') { throw "Wrong signing key in $aab" }
# A folder of its own: site/build.mjs publishes what is in mobile\out.
New-Item -ItemType Directory -Force "$mobile\out\play" | Out-Null
Copy-Item $aab "$mobile\out\play\DarwishPass-play-$version.aab" -Force
Write-Host "OK  mobile\out\play\DarwishPass-play-$version.aab"
