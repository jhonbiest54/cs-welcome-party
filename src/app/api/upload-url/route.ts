import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { detectImageMagicBytes } from "@/lib/validation/upload";

const LIMITS = {
  photo: { bucket: "photos", maxBytes: 3 * 1024 * 1024 },
  receipt: { bucket: "receipts", maxBytes: 5 * 1024 * 1024 },
} as const;

export async function POST(request: NextRequest) {
  try {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr", "admin", "super_admin"],
      requireAdminAal2: false,
    });
    if (!session.ok) {
      return NextResponse.json(
        { error: "Authentication required to upload files." },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    const rl = await enforceRateLimit("uploadUrl", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many uploads. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart upload." },
        { status: 400 }
      );
    }

    const purposeRaw = formData.get("purpose");
    if (purposeRaw !== "photo" && purposeRaw !== "receipt") {
      return NextResponse.json(
        { error: "Upload purpose must be 'photo' or 'receipt'." },
        { status: 400 }
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: "No file was provided." },
        { status: 400 }
      );
    }

    const cfg = LIMITS[purposeRaw];
    if (file.size > cfg.maxBytes) {
      const mb = Math.round(cfg.maxBytes / (1024 * 1024));
      return NextResponse.json(
        { error: `File exceeds the ${mb} MB limit.` },
        { status: 400 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validated = detectImageMagicBytes(bytes);
    if (!validated) {
      return NextResponse.json(
        { error: "Only valid JPG, PNG, or WebP images are allowed." },
        { status: 400 }
      );
    }

    const folderRaw = formData.get("folder");
    const isAdminUser =
      session.profile.role === "admin" ||
      session.profile.role === "super_admin";
    const isSuperAdmin = session.profile.role === "super_admin";
    const folder =
      folderRaw === "expenses" && purposeRaw === "receipt" && isAdminUser
        ? "expenses"
        : folderRaw === "pass-assets" && purposeRaw === "photo" && isSuperAdmin
          ? "pass-assets"
          : "online";

    const objectPath = `${folder}/${crypto.randomUUID()}.${validated.ext}`;
    const admin = createSupabaseAdminClient();
    const { error: uploadError } = await admin.storage
      .from(cfg.bucket)
      .upload(objectPath, bytes, {
        contentType: validated.mime,
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: "Failed to store file securely. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      bucket: cfg.bucket,
      path: objectPath,
      mime: validated.mime,
      bytes: bytes.length,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to process image upload." },
      { status: 500 }
    );
  }
}
