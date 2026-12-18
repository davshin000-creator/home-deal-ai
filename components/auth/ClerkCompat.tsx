"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { signInHref } from "@/lib/auth/return-to";

export function useUser() {
  const [isLoaded, setIsLoaded] = useState(false);
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    let active = true;
    let version = 0;
    let unsubscribe: (() => void) | undefined;
    const update = (current: { id: string; email?: string } | null) => {
      if (!active) return;
      setUser(current ? {
          id: current.id,
          primaryEmailAddress: {
            emailAddress: current.email || "",
          },
          emailAddresses: [{ emailAddress: current.email || "" }],
        } : null);
      setIsLoaded(true);
    };

    try {
      const supabase = createSupabaseBrowserClient();
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        version += 1;
        update(session?.user ?? null);
      });
      unsubscribe = () => subscription.unsubscribe();
      const initialVersion = version;
      void supabase.auth.getUser().then(({ data, error }) => {
        if (version === initialVersion) update(error ? null : data.user);
      }).catch(() => {
        if (version === initialVersion) update(null);
      });
    } catch {
      update(null);
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  return {
    isLoaded,
    isSignedIn: Boolean(user),
    user,
  };
}

export function SignInButton({
  children,
  forceRedirectUrl,
  fallbackRedirectUrl,
  className,
}: {
  children: React.ReactNode;
  [key: string]: any;
}) {
  const pathname = usePathname();
  const destination = forceRedirectUrl ?? fallbackRedirectUrl;
  const [href, setHref] = useState(() => signInHref(destination));
  const currentHref = () => signInHref(destination ??
    (window.location.pathname + window.location.search + window.location.hash));

  useEffect(() => {
    setHref(currentHref());
  }, [pathname, destination]);

  return <a href={href} className={className} onClick={event => {
    // History may have consumed an autostart flag since the last render.
    event.currentTarget.href = currentHref();
  }}>{children}</a>;
}

export function UserButton({ ...props }: { [key: string]: any }) {
  const { isLoaded, isSignedIn } = useUser();
  const signingOutRef = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");

  async function signOut() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    setError("");
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) throw error;
      window.location.href = "/";
    } catch {
      setError("Could not sign out. Please try again.");
      signingOutRef.current = false;
      setSigningOut(false);
    }
  }

  if (!isLoaded) {
    return null;
  }

  if (!isSignedIn) {
    return (
      <SignInButton
        className="inline-flex items-center justify-center whitespace-nowrap rounded-[13px] border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs font-bold text-white/80 transition hover:bg-white/[0.12] hover:text-white"
      >
        Sign In
      </SignInButton>
    );
  }

  return (
    <div className="relative">
    <button
      type="button"
      onClick={signOut}
      disabled={signingOut}
      className="whitespace-nowrap rounded-[13px] border border-white/10 bg-white/[0.07] px-4 py-2.5 text-xs font-bold text-white/70 transition hover:bg-white/[0.12] hover:text-white"
    >
      {signingOut ? "Signing out..." : "Sign Out"}
    </button>
    {error && <p role="alert" className="absolute right-0 mt-2 w-52 rounded-xl border border-white/15 bg-[#142231] p-3 text-xs text-rose-200">{error}</p>}
    </div>
  );
}
