import { handleProfile } from "@/lib/coach/head-coach-profile-route";

export const maxDuration = 60;
export function GET(req: Request) { return handleProfile(req, false, "limits"); }
export function POST(req: Request) { return handleProfile(req, true, "limits"); }
