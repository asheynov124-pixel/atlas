/** The "K" monogram in accent (§12). */
export function Monogram({ size = 44 }: { size?: number }) {
  return (
    <div
      aria-hidden
      className="flex items-center justify-center rounded-card border border-hairline bg-surface text-accent serif"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.62), lineHeight: 1 }}
    >
      K
    </div>
  );
}
