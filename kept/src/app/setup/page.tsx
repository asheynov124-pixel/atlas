import { Monogram } from "@/components/Monogram";
import { SetupForm } from "./SetupForm";
import { ownerUserId } from "@/lib/owner";

export const dynamic = "force-dynamic";

/** One-time account creation. Works only while no account exists, and only with Adi's email and the setup code. */
export default async function SetupPage() {
  let hasOwner = false;
  let reachable = true;
  try {
    hasOwner = !!(await ownerUserId());
  } catch {
    reachable = false;
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6 py-10">
      <div className="flex items-center gap-3">
        <Monogram />
        <h1 className="text-3xl">Set up Kept</h1>
      </div>
      {!reachable ? (
        <p className="text-muted">Kept can&apos;t reach its database yet. Try again once setup is finished.</p>
      ) : hasOwner ? (
        <p className="text-muted">
          Your account already exists. <a href="/signin">Sign in</a>.
        </p>
      ) : (
        <>
          <div className="space-y-3 text-[15px] leading-relaxed text-muted">
            <p>Create your Kept password here, on your iPhone. When Safari offers a strong password, accept it so it&apos;s saved to your iPhone&apos;s Passwords.</p>
            <p>Nobody else sees this password, including Claude Code.</p>
          </div>
          <SetupForm />
        </>
      )}
    </main>
  );
}
