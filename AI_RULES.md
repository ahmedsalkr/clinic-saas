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

## Safe Changes

The following visual or presentational changes do not require confirmation, as long as they do not affect stored data or data handling:

- UI colors, styling, spacing, and text.
- Receipt layout and presentation.
- Version number display.
- Navigation buttons and other presentation-only UI changes.
