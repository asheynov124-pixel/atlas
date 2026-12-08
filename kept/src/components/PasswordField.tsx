"use client";
import { useState } from "react";

/** Password input with a "Show password" switch; works with the iPhone password manager. */
export function PasswordField({
  value,
  onChange,
  autoComplete,
  label = "Password",
  id = "password",
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: "current-password" | "new-password";
  label?: string;
  id?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm text-muted">
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-card border border-hairline bg-bg px-4 py-3 text-ink"
      />
      <label className="flex items-center gap-2 text-sm text-muted select-none">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="h-4 w-4 accent-[var(--k-accent)]" />
        Show password
      </label>
    </div>
  );
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
