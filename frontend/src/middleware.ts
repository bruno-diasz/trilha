import { NextRequest, NextResponse } from "next/server";

// This frontend has no Next.js Server Actions (all API calls go to FastAPI).
// Drop Next-Action probes early so bot scans don't reach the action handler or spam logs.
export function middleware(request: NextRequest) {
  if (request.headers.has("next-action")) {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
