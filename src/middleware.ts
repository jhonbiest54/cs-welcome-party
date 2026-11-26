import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

type StaffRole = "super_admin" | "admin" | "cr" | "gr" | "scanner";
type CrOnboardingStatus =
  | "pending_approval"
  | "fee_required"
  | "fee_submitted"
  | "active"
  | "rejected";

interface StaffProfileRow {
  role: StaffRole;
  active: boolean;
  email: string;
  onboarding_status: CrOnboardingStatus;
}

const PROTECTED_PREFIXES = ["/admin", "/cr", "/scanner", "/auth/mfa"];

function isProtectedPath(pathname: string) {
  // Public CR/GR entry pages (unauthenticated applicants sign in or apply here)
  if (
    pathname === "/cr/apply" ||
    pathname.startsWith("/cr/apply/") ||
    pathname === "/cr/login" ||
    pathname.startsWith("/cr/login/")
  ) {
    return false;
  }
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

async function fetchStaffProfile(
  supabaseUrl: string,
  serviceRoleKey: string,
  userId: string
): Promise<StaffProfileRow | null> {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/staff_profiles?user_id=eq.${encodeURIComponent(
      userId
    )}&select=role,active,email,onboarding_status&limit=1`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as StaffProfileRow[];
  return rows[0] ?? null;
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: Array<{
          name: string;
          value: string;
          options: CookieOptions;
        }>
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request: { headers: request.headers },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const pathname = request.nextUrl.pathname;

  // Refresh session safely via getUser() (never trust getSession or user_metadata)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!isProtectedPath(pathname)) {
    return response;
  }

  if (!user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const profile = await fetchStaffProfile(supabaseUrl, serviceRoleKey, user.id);

  if (!profile) {
    return NextResponse.redirect(
      new URL("/unauthorized?reason=no_profile", request.url)
    );
  }

  if (pathname.startsWith("/admin")) {
    if (!profile.active) {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=inactive", request.url)
      );
    }
    if (profile.role !== "admin" && profile.role !== "super_admin") {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=forbidden", request.url)
      );
    }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== "aal2") {
      return NextResponse.redirect(new URL("/auth/mfa", request.url));
    }
  } else if (pathname.startsWith("/cr")) {
    if (profile.role !== "cr" && profile.role !== "gr") {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=forbidden", request.url)
      );
    }

    // If previously active and then deactivated by admin, revoke immediately
    if (profile.onboarding_status === "active" && !profile.active) {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=inactive", request.url)
      );
    }

    const isCrStatusRoute =
      pathname === "/cr/status" || pathname.startsWith("/cr/status/");

    if (profile.onboarding_status !== "active" || !profile.active) {
      if (!isCrStatusRoute) {
        return NextResponse.redirect(new URL("/cr/status", request.url));
      }
    } else if (isCrStatusRoute) {
      return NextResponse.redirect(new URL("/cr", request.url));
    }
  } else if (pathname.startsWith("/scanner")) {
    if (!profile.active) {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=inactive", request.url)
      );
    }
    if (profile.role !== "scanner") {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=forbidden", request.url)
      );
    }
  } else if (pathname.startsWith("/auth/mfa")) {
    if (!profile.active) {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=inactive", request.url)
      );
    }
    if (profile.role !== "admin" && profile.role !== "super_admin") {
      return NextResponse.redirect(
        new URL("/unauthorized?reason=forbidden", request.url)
      );
    }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === "aal2") {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)",
  ],
};
