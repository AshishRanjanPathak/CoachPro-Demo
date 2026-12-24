const STRIPPED_SENSITIVE_PARAMS = new Set(["email", "password", "otp"]);

export function buildUpdatedQueryUrl(
  pathname: string,
  currentSearch: URLSearchParams | Readonly<URLSearchParams>,
  updates: Record<string, string | null | undefined>
): string {
  const next = new URLSearchParams(currentSearch.toString());
  for (const key of Array.from(next.keys())) {
    if (STRIPPED_SENSITIVE_PARAMS.has(key.toLowerCase())) {
      next.delete(key);
    }
  }
  for (const [key, value] of Object.entries(updates)) {
    if (STRIPPED_SENSITIVE_PARAMS.has(key.toLowerCase())) {
      next.delete(key);
    } else if (value === null || value === undefined || value === "") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
  }
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}
