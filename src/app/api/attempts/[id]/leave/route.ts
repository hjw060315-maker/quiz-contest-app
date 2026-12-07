import { NextResponse, type NextRequest } from "next/server";
import { recordLeave } from "@/server/attempts";
import { withTx } from "@/server/db";
import { getViewer } from "@/server/session";

/** 화면 이탈 +1 (DESIGN 6.4절). 본문은 받지 않는다. 본인의 미제출 응시가 아니면 403. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 다른 사이트에서 보낸 요청은 받지 않는다
  const origin = req.headers.get("origin");
  let sameSite = true;
  try {
    sameSite = !origin || new URL(origin).host === req.headers.get("host");
  } catch {
    sameSite = false; // "null" 같은 이상한 Origin
  }
  if (!sameSite) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { id } = await params;
  const viewer = await getViewer();
  const leaveCount = await withTx((db) => recordLeave(db, viewer, id));
  if (leaveCount === null) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ leaveCount });
}
