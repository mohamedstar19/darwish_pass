# Run this ONCE, yourself: creates the key that signs Darwish Pass for Google Play.
# It asks for a password (hidden while typing) and keeps it only in your own
# Windows user environment (DPASS_KEY_PASS), never in the project.
$ErrorActionPreference = 'Stop'
$mobile = Split-Path $PSScriptRoot
$key = "$mobile\keys\darwish-pass-play.jks"
if (Test-Path $key) { throw "The key already exists: $key  (never replace it: Play accepts only this key)" }

function Read-Hidden($prompt) {
  $s = Read-Host $prompt -AsSecureString
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
$p1 = Read-Hidden 'New key password (8+ letters/numbers)'
if ($p1 -notmatch '^[A-Za-z0-9_.@-]{8,}$') { throw 'Use at least 8 characters: English letters, numbers and _ . @ - only' }
if ($p1 -cne (Read-Hidden 'Type it again')) { throw 'The two passwords are different. Run the script again.' }

$keytool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
if (-not (Test-Path $keytool)) { throw "keytool not found: $keytool" }
New-Item -ItemType Directory -Force "$mobile\keys" | Out-Null
# keytool reads the password from the environment, so it never shows in the process list.
$env:DPASS_KEY_PASS = $p1
# keytool writes its progress to stderr, which must not count as a failure here.
$ErrorActionPreference = 'Continue'
& $keytool -genkeypair -keystore $key -alias darwish-pass -keyalg RSA -keysize 4096 -validity 10000 `
  -dname 'CN=Darwish Pass, O=Darwish Tech, C=EG' -storepass:env DPASS_KEY_PASS -keypass:env DPASS_KEY_PASS
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0 -or -not (Test-Path $key)) { throw 'keytool failed' }
[Environment]::SetEnvironmentVariable('DPASS_KEY_PASS', $p1, 'User')
Write-Host ''
Write-Host "OK  $key" -ForegroundColor Green
Write-Host 'Now back it up: copy the keys folder somewhere safe, and write the password in your password manager.' -ForegroundColor Yellow
