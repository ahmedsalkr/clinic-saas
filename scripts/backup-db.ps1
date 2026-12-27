$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:SUPABASE_DB_URL)) {
  throw "Set SUPABASE_DB_URL to the Supabase Postgres connection URL before taking a backup."
}

$pgDump = Get-Command pg_dump -ErrorAction Stop
$backupDirectory = Join-Path $PSScriptRoot "..\backups"
New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null

$timestamp = [DateTime]::UtcNow.ToString("yyyyMMdd-HHmmss-fff")
$backupPath = Join-Path $backupDirectory "supabase-$timestamp.sql"
$temporaryPath = "$backupPath.partial"

try {
  & $pgDump.Source --format=plain --no-owner --no-privileges "--file=$temporaryPath" $env:SUPABASE_DB_URL
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "pg_dump failed with exit code $exitCode."
  }

  Move-Item -LiteralPath $temporaryPath -Destination $backupPath
} catch {
  if (Test-Path -LiteralPath $temporaryPath) {
    Remove-Item -LiteralPath $temporaryPath -Force
  }
  throw
}

Write-Output "Database backup created: $backupPath"
Write-Output "Restore into an empty database with: psql `$env:SUPABASE_DB_URL -v ON_ERROR_STOP=1 -f `"$backupPath`""
