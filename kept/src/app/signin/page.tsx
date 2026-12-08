import { Monogram } from "@/components/Monogram";
import { SignInForm } from "./SignInForm";
import { ownerUserId } from "@/lib/owner";

export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  let hasOwner = true;
  try {
    hasOwner = !!(await ownerUserId());
  } catch {
    // Database not reachable yet (keys not set); show the form anyway.
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6 py-10">
      <div className="flex items-center gap-3">
        <Monogram />
        <h1 className="text-3xl">Kept</h1>
      </div>
      <SignInForm next={next && next.startsWith("/") && !next.startsWith("//") ? next : "/"} />
      {!hasOwner && (
        <p className="text-sm text-muted">
          First time here? <a href="/setup">Create your account</a>.
        </p>
      )}
    </main>
  );
}
