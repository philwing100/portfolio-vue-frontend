# One-time Android SDK setup on D: for building the Android app (T-023), without Android Studio.
#   powershell -ExecutionPolicy Bypass -File scripts\setup-android-sdk.ps1
# Installs the command-line tools and platform-tools (adb) into D:\Dev\tools\android-sdk (the first Gradle
# build downloads the platform and build-tools the Android Gradle plugin wants), keeps Gradle's cache on D:, and sets ANDROID_HOME / GRADLE_USER_HOME for
# your user. You must accept the SDK licenses when sdkmanager asks. JDK 21 is already installed (JAVA_HOME).
$ErrorActionPreference = 'Stop'
$sdk = 'D:\Dev\tools\android-sdk'
$downloads = 'D:\Dev\tools\downloads'
$gradleHome = 'D:\Dev\.gradle'
New-Item -ItemType Directory -Force $sdk, $downloads, $gradleHome | Out-Null

# Latest command-line tools for Windows, from Google's SDK repository index.
$repo = [xml](Invoke-WebRequest -UseBasicParsing 'https://dl.google.com/android/repository/repository2-3.xml').Content
$pkg = $repo.SelectNodes('//remotePackage') | Where-Object { $_.path -eq 'cmdline-tools;latest' } | Select-Object -First 1
$file = ($pkg.archives.archive | Where-Object { $_.'host-os' -eq 'windows' }).complete.url
$zip = Join-Path $downloads $file
if (-not (Test-Path $zip)) {
  Write-Host "Downloading $file"
  Invoke-WebRequest -UseBasicParsing "https://dl.google.com/android/repository/$file" -OutFile $zip
}
$latest = Join-Path $sdk 'cmdline-tools\latest'
if (-not (Test-Path "$latest\bin\sdkmanager.bat")) {
  $tmp = Join-Path $sdk 'cmdline-tools\_unzip'
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  Expand-Archive $zip $tmp
  New-Item -ItemType Directory -Force (Split-Path $latest) | Out-Null
  Move-Item (Join-Path $tmp 'cmdline-tools') $latest
  Remove-Item -Recurse -Force $tmp
}

$env:ANDROID_HOME = $sdk
$env:GRADLE_USER_HOME = $gradleHome
$sdkmanager = "$latest\bin\sdkmanager.bat"
& $sdkmanager --sdk_root=$sdk --licenses
& $sdkmanager --sdk_root=$sdk 'platform-tools'

[Environment]::SetEnvironmentVariable('ANDROID_HOME', $sdk, 'User')
[Environment]::SetEnvironmentVariable('GRADLE_USER_HOME', $gradleHome, 'User')
Write-Host ''
Write-Host "Android SDK ready in $sdk (ANDROID_HOME and GRADLE_USER_HOME set for your user; open a new terminal)."
Write-Host "adb: $sdk\platform-tools\adb.exe"
