/** A long amount such as "2½ slices" grows to the left, never into the name. */
export function Amount({ children }: { children: string }) {
  return <span className="flex justify-end">{children}</span>;
}
