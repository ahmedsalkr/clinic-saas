# AI Assistant Rules — Medical Clinic SaaS

## ⚠️ DANGER: Data-Affecting Changes

The following files and changes can affect existing clinic or patient data and require explicit user confirmation before modification:

- `supabase/schema.sql`, including any `ALTER TABLE`, `DROP COLUMN`, `DROP TABLE`, data `DELETE` or `UPDATE`, or row-level security (RLS) policy changes.
- `lib/clinic-sync.ts`
- `lib/clinic-services.ts`
- `app/offline-sync.tsx`
- Any file that reads from or writes to `localStorage` or IndexedDB.
- Any change to the shape of the `Patient`, `Doctor`, `Expense`, or `ClinicService` types.

Before making any such change, the AI assistant must:

1. Stop and show the user this warning in Arabic:

   > ⚠️ تحذير: هذا التعديل قد يؤثر على بيانات المستخدمين الحالية. هل أنت متأكد من المتابعة؟ (نعم/لا)

2. Wait for explicit confirmation before proceeding. Do not make the change unless the user clearly confirms.
3. Recommend taking a Supabase database backup or exporting the data as JSON before applying the change.

## Database Migration Rules

Database changes must be delivered as ordered SQL files in `supabase/migrations/`. Keep migrations additive and backward-compatible; do not use the bootstrap `supabase/schema.sql` as a production migration.

- Use `IF NOT EXISTS` for additions where PostgreSQL supports it. For additions without that syntax, use a catalog-checked `DO` block so the migration can be safely re-run.
- Make every migration idempotent. Guard data updates so running a migration again does not repeat or corrupt the change; use `ON CONFLICT DO NOTHING` for applicable inserts.
- The migration runner reapplies all SQL files in filename order each time it runs, so keep every migration safe to re-run.
- Include an explicit data migration when renaming or changing stored values. Preserve `clinic_id` scope in every tenant-data migration and avoid moving data between clinics.
- Never drop a table or column without explicit user confirmation and a verified backup. Other destructive DDL (including replacing constraints, policies, or functions) also requires a backup and careful review.
- Before applying a migration, recommend a Supabase backup and provide this `pg_dump` command. Set `SUPABASE_DB_URL` in the shell first. Keep the connection URL out of source files and never commit it:

  ```powershell
  $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
  New-Item -ItemType Directory -Force backups | Out-Null
  pg_dump $env:SUPABASE_DB_URL --format=plain --no-owner --no-privileges --file="backups\supabase-$stamp.sql"
  ```

- Prefer `npm run db:migrate`, which creates a timestamped backup before applying the ordered migration files. Do not run database migrations as part of `npm run build` or application startup.

### Migration Checklist

- [ ] Take a backup with `pg_dump` or the Supabase Dashboard.
- [ ] Review the migration for destructive changes.
- [ ] Test the migration on a copy of the database (or in a transaction).
- [ ] Apply the migration.
- [ ] Verify data integrity (row counts and `clinic_id` isolation).
- [ ] Keep the old column or table for a grace period, if possible.

## Safe Changes

The following visual or presentational changes do not require confirmation, as long as they do not affect stored data or data handling:

- UI colors, styling, spacing, and text.
- Receipt layout and presentation.
- Version number display.
- Navigation buttons and other presentation-only UI changes.
