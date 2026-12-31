// Return targets contain navigation state only, never capabilities or credentials.
export function returnTarget(value: string | null): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\#\s]/.test(value)
  )
    return "/today";
  const url = new URL(value, "https://taskflow.invalid");
  if (
    url.origin !== "https://taskflow.invalid" ||
    !/^\/(?:today|next|inbox|calendar|folders(?:\/[0-9a-f-]+)?|invite\/[A-Za-z0-9_-]+|history|done|agent|workspace\/settings)$/.test(
      url.pathname,
    ) ||
    [...url.searchParams.keys()].some(
      (key) => !["task", "view", "q", "tab"].includes(key),
    )
  )
    return "/today";
  return url.pathname + url.search;
}

export function loginTarget(path: string): string {
  const target = returnTarget(path);
  return target === "/today"
    ? "/login"
    : `/login?returnTo=${encodeURIComponent(target)}`;
}
