import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import {
  detectImageMagicBytes,
  normalizePakPhone,
} from "@/lib/validation/upload";

const MAX_PHOTO_BYTES = 3 * 1024 * 1024; // 3 MB

const applySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(3, "Full name must be at least 3 characters")
      .max(80, "Full name is too long"),
    email: z.string().trim().email("Enter a valid email address").max(160),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128),
    phone: z.string().trim().min(10, "Enter a valid Pakistani mobile number"),
    role: z.enum(["cr", "gr"]),
    program: z.enum(["bscs", "bsai", "bsse", "bscys"]),
    semester: z.coerce.number().int().refine((v) => [1, 3, 5, 7].includes(v), {
      message: "Semester must be 1, 3, 5, or 7",
    }),
    section: z.enum(["A", "B", "C"]),
  })
  .superRefine((val, ctx) => {
    if ((val.semester === 5 || val.semester === 7) && val.section === "C") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["section"],
        message: "Semesters 5 and 7 only have Sections A and B",
      });
    }
  });

export async function POST(request: NextRequest) {
  try {
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    const rl = await enforceRateLimit("register", `cr-apply:${ipHash}`);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Too many application attempts from your network. Please wait 15 minutes and try again.",
        },
        { status: 429 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart form submission." },
        { status: 400 }
      );
    }

    const parsed = applySchema.safeParse({
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      password: formData.get("password"),
      phone: formData.get("phone"),
      role: formData.get("role"),
      program: formData.get("program"),
      semester: formData.get("semester"),
      section: formData.get("section"),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid application data." },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePakPhone(parsed.data.phone);
    if (!normalizedPhone) {
      return NextResponse.json(
        {
          error:
            "Enter a valid Pakistani mobile number (e.g. 03001234567).",
        },
        { status: 400 }
      );
    }

    const photoFile = formData.get("photo");
    if (!(photoFile instanceof File) || photoFile.size === 0) {
      return NextResponse.json(
        {
          error:
            "A portrait photo is required so we can verify your identity and generate your party pass once approved.",
        },
        { status: 400 }
      );
    }

    if (photoFile.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { error: "Portrait photo must be 3 MB or smaller." },
        { status: 400 }
      );
    }

    const photoBytes = new Uint8Array(await photoFile.arrayBuffer());
    const validatedImage = detectImageMagicBytes(photoBytes);
    if (!validatedImage) {
      return NextResponse.json(
        { error: "Portrait photo must be a valid JPG, PNG, or WebP image." },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.toLowerCase();
    const admin = createSupabaseAdminClient();

    // Check existing profile by email or phone before creating auth user
    const { data: existingEmail } = await admin
      .from("staff_profiles")
      .select("user_id")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (existingEmail) {
      return NextResponse.json(
        {
          error:
            "An account with this email already exists. Please sign in to view your waiting list or approval status.",
        },
        { status: 409 }
      );
    }

    const { data: existingPhone } = await admin
      .from("staff_profiles")
      .select("user_id")
      .eq("phone", normalizedPhone)
      .neq("onboarding_status", "rejected")
      .maybeSingle();

    if (existingPhone) {
      return NextResponse.json(
        {
          error:
            "An application with this mobile number is already registered. Sign in with your email to check status.",
        },
        { status: 409 }
      );
    }

    // Upload portrait photo to private `photos` bucket under staff/<uuid>.<ext>
    const photoPath = `staff/${crypto.randomUUID()}.${validatedImage.ext}`;
    const { error: uploadError } = await admin.storage
      .from("photos")
      .upload(photoPath, photoBytes, {
        contentType: validatedImage.mime,
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: "Failed to store portrait photo securely. Please try again." },
        { status: 500 }
      );
    }

    // Create auth user via service_role (bypasses built-in email confirmation rate limits)
    const { data: createdUser, error: authCreateError } =
      await admin.auth.admin.createUser({
        email: normalizedEmail,
        password: parsed.data.password,
        email_confirm: true,
      });

    if (authCreateError || !createdUser.user) {
      await admin.storage.from("photos").remove([photoPath]);
      const msg = authCreateError?.message?.toLowerCase().includes("already")
        ? "This email is already registered. Sign in on the CR/GR tab to view your status."
        : "Unable to create CR/GR account. Please try again.";
      return NextResponse.json(
        { error: msg },
        { status: authCreateError?.message?.toLowerCase().includes("already") ? 409 : 500 }
      );
    }

    const newUserId = createdUser.user.id;

    // Insert staff_profiles with active=false and onboarding_status='pending_approval'
    const { error: profileInsertError } = await admin.from("staff_profiles").insert({
      user_id: newUserId,
      email: normalizedEmail,
      full_name: parsed.data.fullName,
      role: parsed.data.role,
      assigned_program: parsed.data.program,
      assigned_semester: parsed.data.semester,
      assigned_section: parsed.data.section,
      phone: normalizedPhone,
      photo_path: photoPath,
      onboarding_status: "pending_approval",
      active: false,
    });

    if (profileInsertError) {
      await admin.auth.admin.deleteUser(newUserId);
      await admin.storage.from("photos").remove([photoPath]);
      return NextResponse.json(
        { error: "Could not save your CR/GR application. Please try again." },
        { status: 500 }
      );
    }

    // Sign the applicant in so they immediately land on their live /cr/status Waitlist screen
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: parsed.data.password,
    });

    return NextResponse.json({
      ok: true,
      next: "/cr/status",
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error submitting CR/GR application." },
      { status: 500 }
    );
  }
}
