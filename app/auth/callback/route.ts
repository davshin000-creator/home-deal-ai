import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { safeReturnTo } from "@/lib/auth/return-to";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);

  const code = requestUrl.searchParams.get("code");
  const safeNext = safeReturnTo(requestUrl.searchParams.get("next"));

  // V9E19E: "next start" also runs in production mode.
  // Allow only the explicit local test origins.
  const isLocalPreview =
    requestUrl.protocol === "http:" &&
    requestUrl.port === "3100" &&
    (requestUrl.hostname === "localhost" ||
      requestUrl.hostname === "127.0.0.1");

  const canonicalOrigin = isLocalPreview
    ? requestUrl.origin
    : "https://nestrovaai.com";

  const redirectResponse = NextResponse.redirect(
    new URL(safeNext, canonicalOrigin)
  );

  const failed = (error: string) => {
    const loginUrl = new URL("/login", canonicalOrigin);
    loginUrl.searchParams.set("error", error);
    loginUrl.searchParams.set("next", safeNext);
    const response = NextResponse.redirect(loginUrl);
    for (const cookie of redirectResponse.cookies.getAll()) response.cookies.set(cookie);
    return response;
  };

  if (!code) return failed("missing_oauth_code");

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error("oauth_callback_env_error", {
      hasSupabaseUrl: Boolean(supabaseUrl),
      hasSupabaseAnonKey: Boolean(supabaseAnonKey),
    });

    return failed("auth_configuration_error");
  }

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          const cookieHeader = request.headers.get("cookie");

          if (!cookieHeader) {
            return [];
          }

          return cookieHeader
            .split(";")
            .map((cookie) => {
              const separatorIndex = cookie.indexOf("=");

              if (separatorIndex === -1) {
                return {
                  name: cookie.trim(),
                  value: "",
                };
              }

              const rawValue = cookie.slice(separatorIndex + 1).trim();
              let value = rawValue;
              try { value = decodeURIComponent(rawValue); } catch { /* Keep an unrelated malformed cookie from breaking sign-in. */ }
              return {
                name: cookie.slice(0, separatorIndex).trim(),
                value,
              };
            });
        },

        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            redirectResponse.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
    console.error("oauth_callback_exchange_error", {
      name: error.name,
      message: error.message,
      status: error.status,
    });

      return failed("oauth_callback_failed");
    }

    if (!data.session || !data.user) {
    console.error("oauth_callback_session_missing", {
      hasSession: Boolean(data.session),
      hasUser: Boolean(data.user),
    });

      return failed("session_creation_failed");
    }
    return redirectResponse;
  } catch {
    return failed("oauth_callback_failed");
  }
}
