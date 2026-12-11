import { NextResponse } from "next/server";

export async function GET(request: Request) {
  void new URL(request.url);

  const version =
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ||
    process.env.NEXT_PUBLIC_APP_VERSION ||
    "dev-local";

  const builtAt = process.env.NEXT_PUBLIC_APP_BUILT_AT || "";

  return NextResponse.json(
    {
      ok: true,
      version,
      builtAt,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "CDN-Cache-Control": "no-store",
      },
    }
  );
}
