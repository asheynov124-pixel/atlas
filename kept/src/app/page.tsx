import { Monogram } from "@/components/Monogram";
import { currentUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Bare-deploy placeholder (BUILD.md §3 step 3). The real Home (search + feed) replaces this once the
 * live capability check is complete.
 */
export default async function Home() {
  let email: string | null = null;
  try {
    email = (await currentUser())?.email ?? null;
  } catch {
    // Keys not configured yet.
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6 py-10">
      <Monogram size={56} />
      <h1 className="text-4xl">Kept</h1>
      <p className="serif text-xl text-muted">Ask anything. Kept will tell you when it changes.</p>
      <div className="rounded-card border border-hairline bg-surface p-5 text-[15px] leading-relaxed">
        {email ? (
          <p>
            You&apos;re signed in as <span className="font-medium">{email}</span>. Kept is being built; search and your feed will appear here.
          </p>
        ) : (
          <p>
            Kept is being built. <a href="/signin">Sign in</a>
          </p>
        )}
      </div>
    </main>
  );
}
