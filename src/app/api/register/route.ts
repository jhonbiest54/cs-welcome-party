import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "Direct public registration is disabled. Please submit your details through your class CR or GR.",
    },
    { status: 403 }
  );
}
