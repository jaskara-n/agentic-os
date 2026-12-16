import { type NextRequest, NextResponse } from "next/server";

const COOKIE = "aos_token";

/** Length-independent comparison so the token can't be guessed byte by byte from timing. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Access control. On localhost (the default) no token is needed. When the dashboard is reachable
 * from other machines (VPS, Tailscale, Vercel), set AOS_DASHBOARD_TOKEN: open it once as
 * /?token=<value> and a cookie keeps you signed in. Every page and server action is covered.
 */
export function proxy(request: NextRequest) {
  const token = process.env.AOS_DASHBOARD_TOKEN;
  if (!token) return NextResponse.next();

  const given = request.nextUrl.searchParams.get("token");
  if (given !== null && same(given, token)) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("token");
    const res = NextResponse.redirect(url);
    res.cookies.set(COOKIE, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: request.nextUrl.protocol === "https:",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
    return res;
  }
  if (same(request.cookies.get(COOKIE)?.value ?? "", token)) return NextResponse.next();
  return new NextResponse("Sign in: open this dashboard with ?token=<AOS_DASHBOARD_TOKEN>", {
    status: 401,
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest).*)"],
};
