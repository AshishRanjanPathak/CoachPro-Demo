export function buildUpdatedQueryUrl(
  pathname: string,
  currentSearch: URLSearchParams | Readonly<URLSearchParams>,
  updates: Record<string, string | null | undefined>
): string {
  const next = new URLSearchParams(currentSearch.toString());
  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === undefined || value === "") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
  }
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
