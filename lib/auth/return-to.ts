const returnOrigin = "https://nestrovaai.com";
export const DEFAULT_RETURN_TO = "/real-estate";

// Use one rule for links, email sign-in and the OAuth callback.
export function safeReturnTo(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") ||
      value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) {
    return DEFAULT_RETURN_TO;
  }

  try {
    const url = new URL(value, returnOrigin);
    if (url.origin !== returnOrigin || url.pathname.startsWith("//") ||
        /^\/login(?:\/|$)/.test(url.pathname) ||
        url.pathname.startsWith("/auth/")) return DEFAULT_RETURN_TO;
    return url.pathname + url.search + url.hash;
  } catch {
    return DEFAULT_RETURN_TO;
  }
}

export function signInHref(returnTo?: unknown): string {
  return "/login?" + new URLSearchParams({ next: safeReturnTo(returnTo) });
}
