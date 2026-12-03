import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { normalizePakPhone } from "@/lib/validation/upload";
import { detectAccountDuplicate } from "@/lib/validation/staff-duplicates";
import { getCrApplicationsOpen } from "@/lib/settings/app-toggles";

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

    const normalizedEmail = parsed.data.email.toLowerCase();
    const admin = createSupabaseAdminClient();

    const crAppsOpen = await getCrApplicationsOpen();
    if (!crAppsOpen) {
      return NextResponse.json(
        {
          error:
            "CR/GR applications are closed by the administrator. Please contact the administrator for manual account creation.",
        },
        { status: 403 }
      );
    }

    // Strict duplicate prevention across email, phone, person+role & class section (Zaid Ali CR exception applies)
    const [{ data: existingProfiles }, { data: existingAllowlist }] =
      await Promise.all([
        admin
          .from("staff_profiles")
          .select(
            "user_id, email, full_name, role, phone, assigned_program, assigned_semester, assigned_section, onboarding_status"
          ),
        admin
          .from("staff_allowlist")
          .select(
            "id, email, full_name, role, assigned_program, assigned_semester, assigned_section, active"
          ),
      ]);

    const duplicateError = detectAccountDuplicate(
      {
        email: normalizedEmail,
        fullName: parsed.data.fullName,
        role: parsed.data.role,
        phone: normalizedPhone,
        assignedProgram: parsed.data.program,
        assignedSemester: parsed.data.semester,
        assignedSection: parsed.data.section,
      },
      existingProfiles ?? [],
      existingAllowlist ?? []
    );

    if (duplicateError) {
      return NextResponse.json({ error: duplicateError }, { status: 409 });
    }

    // Create auth user via service_role (bypasses built-in email confirmation rate limits)
    const { data: createdUser, error: authCreateError } =
      await admin.auth.admin.createUser({
        email: normalizedEmail,
        password: parsed.data.password,
        email_confirm: true,
      });

    if (authCreateError || !createdUser.user) {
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
      photo_path: null,
      onboarding_status: "pending_approval",
      active: false,
    });

    if (profileInsertError) {
      await admin.auth.admin.deleteUser(newUserId);
      return NextResponse.json(
        { error: "Could not save your CR/GR application. Please try again." },
        { status: 500 }
      );
    }

    // Sign the applicant in so they immediately land on their live /cr/status Waitlist screen
    await admin.from("audit_log").insert({
      staff_id: newUserId,
      action: "CR_APPLICATION_SUBMITTED",
      target_id: newUserId,
      meta: {
        fullName: parsed.data.fullName,
        email: normalizedEmail,
        program: parsed.data.program,
        semester: parsed.data.semester,
        section: parsed.data.section,
      },
    });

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
