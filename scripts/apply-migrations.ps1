$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($env:SUPABASE_DB_URL)) {
  throw "Set SUPABASE_DB_URL to the target Supabase Postgres connection URL."
}

$psql = Get-Command psql -ErrorAction Stop
$migrationDirectory = Join-Path $PSScriptRoot "..\supabase\migrations"
$migrations = @(
  Get-ChildItem -LiteralPath $migrationDirectory -Filter "*.sql" -File |
    Sort-Object -Property Name
)

if ($migrations.Count -eq 0) {
  throw "No SQL migrations found in $migrationDirectory."
}

$confirmation = Read-Host "A backup will be created before migrations are applied. Type APPLY to continue"
if ($confirmation -cne "APPLY") {
  throw "Migration cancelled; no database changes were applied."
}

& (Join-Path $PSScriptRoot "backup-db.ps1")

foreach ($migration in $migrations) {
  Write-Output "Applying migration: $($migration.Name)"
  & $psql.Source "--dbname=$env:SUPABASE_DB_URL" --set=ON_ERROR_STOP=1 "--file=$($migration.FullName)"
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) {
    throw "Migration $($migration.Name) failed with exit code $exitCode. Later migrations were not applied."
  }
}

Write-Output "All migration files applied successfully."
