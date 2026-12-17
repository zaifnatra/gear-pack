import { syncAuthUser } from "@/lib/services/users";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getAppOrigin, safeRedirectPath } from "@/lib/urls";
import { RegistrationSchema } from "@/lib/auth-schemas";

export async function GET(request: Request) {
  const appOrigin = getAppOrigin(new URL(request.url).origin);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  // if "next" is in param, use it as the redirect URL
  const next = safeRedirectPath(searchParams.get("next"));
  const errorDestination = new URL("/login", appOrigin);
  errorDestination.searchParams.set("error", "auth");
  errorDestination.searchParams.set("next", next);
  if (next === "/dashboard/trips/import")
    errorDestination.searchParams.set("demo", "trip");

  if (!code) {
    return NextResponse.redirect(errorDestination);
  }

  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        global: {
          fetch: (input: RequestInfo | URL, init?: RequestInit) =>
            fetch(input, {
              ...init,
              signal: AbortSignal.any([
                AbortSignal.timeout(10_000),
                ...(init?.signal ? [init.signal] : []),
              ]),
            }),
        },
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options),
              );
            } catch {
              // The `setAll` method was called from a Server Component.
              // This can be ignored if you have middleware refreshing
              // user sessions.
            }
          },
        },
      },
    );
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data?.session?.user) {
      return NextResponse.redirect(errorDestination);
    }

    const user = data.session.user;
    const chosenUsername = RegistrationSchema.shape.username.safeParse(
      user.user_metadata?.username,
    );

    // Sync with Prisma: creates the User row on first OAuth login
    let profileReady = false;
    try {
      const result = await syncAuthUser({
        userId: user.id,
        email: user.email,
        fullName: user.user_metadata?.full_name,
        avatarUrl: user.user_metadata?.avatar_url,
        accessToken: data.session.access_token,
        username: chosenUsername.success ? chosenUsername.data : undefined,
      });
      profileReady = result.success;
    } catch {
      /* A thrown provisioning failure requires the same session cleanup. */
    }

    if (!profileReady) {
      console.error(JSON.stringify({ event: "oauth_profile_sync_failed" }));
      // Keep a failed profile provision out of the signed-in dashboard and
      // clear only this callback's local session so retry remains possible.
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        /* Retry still retains its destination. */
      }
      return NextResponse.redirect(errorDestination);
    }

    return NextResponse.redirect(`${appOrigin}${next}`);
  } catch {
    console.error("Could not complete sign-in callback");
    return NextResponse.redirect(errorDestination);
  }
}
