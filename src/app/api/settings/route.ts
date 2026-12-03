import { NextResponse } from "next/server";
import { getPublicRuntimeSettings } from "@/lib/llm";
import { PERSONAL_EMAIL_DOMAINS } from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    settings: getPublicRuntimeSettings(),
    personalEmailDomains: PERSONAL_EMAIL_DOMAINS,
  });
}
