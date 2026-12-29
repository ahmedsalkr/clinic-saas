import { Suspense } from "react";
import DoctorProfileClient from "./DoctorProfileClient";

export const instant = false;

async function DoctorProfileRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DoctorProfileClient doctorId={id} />;
}

export default function DoctorProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-gray-100 p-6">
          <div
            aria-hidden="true"
            className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent"
          />
        </main>
      }
    >
      <DoctorProfileRoute params={params} />
    </Suspense>
  );
}
