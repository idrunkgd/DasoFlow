import { NextResponse, type NextRequest } from "next/server";

/** Redirection rapide vers /login si aucun cookie de session (la validation réelle a lieu côté serveur). */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith("/login") || pathname.startsWith("/api/health")) return NextResponse.next();
  if (!req.cookies.get("df_session")) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Authentification requise" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon.svg|.*\\.(?:svg|png|jpg|ico|woff2?)$).*)"] };
