"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  MapPin,
  Ticket,
  ShieldCheck,
  Smartphone,
  Building2,
  Banknote,
  Phone,
  Sparkles,
  CheckCircle2,
  Search,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import {
  AnimatedGroup,
  BlurReveal,
  BlurRevealText,
  TiltSpotlightCard,
} from "@/components/ui/motion-kit";
import { LandingNavbar } from "./LandingNavbar";
import { PassSpecimenCard } from "./PassSpecimenCard";
import { GalleryLightbox, type GalleryPhoto } from "./GalleryLightbox";
import { FaqAccordion, type FaqItem } from "./FaqAccordion";
import {
  StepRegisterSvg,
  StepPaySvg,
  StepVerifySvg,
  StepGateScanSvg,
} from "@/components/illustrations/HowItWorksIllustrations";

export interface PublicEventInfo {
  eventTitle: string;
  departmentName: string;
  eventDateFormatted: string | null;
  venue: string | null;
  doorsOpenTime: string | null;
  feeAmount: number;
  registrationOpen: boolean;
  adminContactPhone: string;
}

export interface PublicPaymentTeaser {
  id: string;
  method: "easypaisa" | "bank";
  label: string;
  accountTitle: string;
  accountNumber?: string;
  bankName: string | null;
  iban?: string | null;
}

const PROGRAMS = [
  { code: "BSCS", name: "BS Computer Science (Hons)", semesters: "Sem 1, 3, 5 & 7" },
  { code: "BSAI", name: "BS Artificial Intelligence", semesters: "Sem 1, 3, 5 & 7" },
  { code: "BSSE", name: "BS Software Engineering", semesters: "Sem 1, 3, 5 & 7" },
  { code: "BSCYS", name: "BS Cyber Security", semesters: "Sem 1, 3, 5 & 7" },
];

const GALLERY_PHOTOS: GalleryPhoto[] = [
  {
    id: "courtyard",
    src: "/images/campus/cs-courtyard-welcome.webp",
    alt: "AWKUM Computer Science Department students and faculty gathered in the courtyard",
    title: "CS Courtyard Gathering",
    subtitle: "Computer Science students & faculty together at AWKUM",
  },
  {
    id: "cs-block",
    src: "/images/campus/cs-department-building.webp",
    alt: "AWKUM Computer Science Department red-brick academic building",
    title: "Computer Science Block",
    subtitle: "Iconic red-brick courtyard of the CS Department",
  },
  {
    id: "admin-block",
    src: "/images/campus/awkum-admin-campus.webp",
    alt: "Abdul Wali Khan University Mardan Administration Campus building",
    title: "AWKUM Main Campus",
    subtitle: "Abdul Wali Khan University Mardan · Garden Campus",
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    q: "Do I need my university roll number to register?",
    a: "No. You only need your full name, active mobile number, program (BSCS, BSAI, BSSE, or BSCYS), semester, section, and a clear portrait photo.",
  },
  {
    q: "How simple is paying the entry fee online?",
    a: "Super simple: pick Easypaisa or Bank Transfer on /register, tap to copy the official account number, paste your TRX ID, and upload your receipt screenshot.",
  },
  {
    q: "What if I paid cash to my CR/GR without giving a photo?",
    a: "Your CR or GR records your cash entry directly and shares your Registration ID. Visit /status anytime with your Reg ID and mobile number to upload your portrait photo.",
  },
  {
    q: "When do I receive my QR entry pass?",
    a: "Once your payment is verified by the organizing team and your portrait photo is on file, your 800×1200 cryptographic QR pass becomes ready to download on /status.",
  },
  {
    q: "Can one QR pass be shared or used twice at the gate?",
    a: "No. Every pass carries a unique HMAC-SHA256 cryptographic token checked atomically at the gate. Once scanned for check-in, any second scan triggers a DUPLICATE alert.",
  },
  {
    q: "Who do I contact if I have a payment or registration issue?",
    a: "You can contact the event organizing desk directly at 03341043109 with your Registration ID or payment screenshot.",
  },
];

export function LandingPage({
  eventInfo,
  paymentAccounts,
}: {
  eventInfo: PublicEventInfo;
  paymentAccounts: PublicPaymentTeaser[];
}) {
  const venueSubtitle =
    eventInfo.venue && eventInfo.eventDateFormatted
      ? `${eventInfo.venue}${eventInfo.doorsOpenTime ? ` · Doors ${eventInfo.doorsOpenTime}` : ""}`
      : "Venue & date to be announced";

  return (
    <MotionProvider>
      <div className="min-h-[100dvh] bg-[#faf8f5] text-slate-900 pb-24 sm:pb-0">
        <LandingNavbar />

        <main>
          {/* HERO SECTION */}
          <section className="relative overflow-hidden bg-pass-grid border-b border-[#e8e0d4]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            >
              <Image
                src="/images/campus/awkum-admin-campus.webp"
                alt=""
                fill
                priority
                sizes="100vw"
                className="object-cover opacity-[0.10]"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-[#faf8f5]/85 via-[#faf8f5]/90 to-[#faf8f5]" />
              <div className="absolute -top-24 left-1/3 h-80 w-96 rounded-full bg-orange-400/15 blur-[110px]" />
            </div>

            <div className="relative z-10 mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-10 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              <div className="lg:col-span-7 space-y-6">
                <BlurReveal delay={0.02}>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-3.5 py-1.5 font-mono-code text-[11px] font-semibold uppercase tracking-wider text-orange-700">
                      <Sparkles className="h-3.5 w-3.5 text-orange-600" />
                      {eventInfo.departmentName}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3dacd] bg-white px-3.5 py-1.5 font-mono-code text-xs font-bold text-slate-800 shadow-xs">
                      <Ticket className="h-3.5 w-3.5 text-orange-600" />
                      Fee: {eventInfo.feeAmount} PKR
                    </span>
                  </div>
                </BlurReveal>

                <BlurRevealText
                  as="h1"
                  text={
                    eventInfo.eventTitle.includes("2026")
                      ? eventInfo.eventTitle
                      : `${eventInfo.eventTitle} 2026`
                  }
                  highlightWord="2026"
                  highlightClassName="text-orange-600"
                  className="text-fluid-hero font-extrabold tracking-tight text-slate-900"
                  delay={0.08}
                />

                <BlurReveal delay={0.14}>
                  <p className="text-fluid-lead text-slate-600 max-w-2xl">
                    Fast, straightforward online registration &amp; payment for
                    AWKUM Computer Science students — celebrating incoming
                    freshers and graduating seniors with verified QR entry
                    passes.
                  </p>
                </BlurReveal>

                {/* Live Venue & Date Status Card */}
                <BlurReveal delay={0.2}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
                    <div className="card-interactive rounded-2xl px-4 py-3.5 flex items-start gap-3">
                      <Calendar className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Date &amp; Time
                        </p>
                        <p className="text-sm font-bold text-slate-900 mt-0.5">
                          {eventInfo.eventDateFormatted ??
                            "Date & venue to be announced"}
                        </p>
                      </div>
                    </div>
                    <div className="card-interactive rounded-2xl px-4 py-3.5 flex items-start gap-3">
                      <MapPin className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Venue
                        </p>
                        <p className="text-sm font-bold text-slate-900 mt-0.5">
                          {eventInfo.venue ?? "To be announced by CS Committee"}
                        </p>
                      </div>
                    </div>
                  </div>
                </BlurReveal>

                {/* Primary Student CTAs */}
                <BlurReveal delay={0.26}>
                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                    <Link
                      href="/register"
                      className="min-h-[50px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-orange-600 hover:bg-orange-500 px-6 py-3 text-base font-bold text-white shadow-lg shadow-orange-600/20 transition-all duration-200 whitespace-nowrap"
                    >
                      {eventInfo.registrationOpen
                        ? "Register & Pay Online"
                        : "Registration Paused"}
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </Link>

                    <Link
                      href="/status"
                      className="min-h-[50px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl border border-[#dfd7cb] hover:border-orange-400 bg-white px-5 py-3 text-sm sm:text-base font-semibold text-slate-800 hover:text-orange-700 transition-colors whitespace-nowrap"
                    >
                      <Search className="h-4 w-4 text-orange-600 shrink-0" />
                      Check Pass Status
                    </Link>
                  </div>
                </BlurReveal>

                <BlurReveal delay={0.3}>
                  <p className="text-xs text-slate-500">
                    Already registered or paid cash to a CR/GR? Track your
                    approval and download your QR pass on{" "}
                    <Link
                      href="/status"
                      className="animated-underline text-orange-600 font-semibold"
                    >
                      /status
                    </Link>
                    .
                  </p>
                </BlurReveal>
              </div>

              <BlurReveal delay={0.16} className="lg:col-span-5">
                <PassSpecimenCard
                  eventTitle={eventInfo.eventTitle}
                  departmentName={eventInfo.departmentName}
                  venueSubtitle={venueSubtitle}
                  feeAmount={eventInfo.feeAmount}
                />
              </BlurReveal>
            </div>
          </section>

          {/* ABOUT & ELIGIBLE PROGRAMS */}
          <section className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-4">
                <span className="font-mono-code text-xs uppercase tracking-widest text-orange-600 font-semibold">
                  Eligible Programs · CS Department
                </span>
                <h2 className="text-fluid-h2 font-extrabold text-slate-900">
                  Built for Every Section of AWKUM Computer Science
                </h2>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  Whether you are joining Semester 1 or celebrating your final
                  year in Semester 7, online registration takes under two
                  minutes on any phone—no roll numbers or confusing forms.
                </p>

                <AnimatedGroup
                  preset="blur-slide"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"
                >
                  {PROGRAMS.map((prog) => (
                    <TiltSpotlightCard key={prog.code} className="p-4 rounded-2xl space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-code text-xs font-bold text-orange-600">
                          {prog.code}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {prog.semesters}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">
                        {prog.name}
                      </p>
                    </TiltSpotlightCard>
                  ))}
                </AnimatedGroup>
              </div>

              {/* Dual Department Visual Showcase */}
              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="card-interactive relative aspect-[4/5] overflow-hidden rounded-3xl">
                  <Image
                    src="/images/campus/cs-courtyard-welcome.webp"
                    alt="AWKUM Computer Science students welcoming batchmates"
                    fill
                    sizes="(max-width: 640px) 100vw, 25vw"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-transparent" />
                  <div className="absolute bottom-3.5 left-4 right-4">
                    <p className="text-xs font-bold text-white">
                      Batch Traditions
                    </p>
                    <p className="text-[11px] text-slate-200">
                      Celebrating new arrivals &amp; graduating seniors
                    </p>
                  </div>
                </div>

                <div className="card-interactive relative aspect-[4/5] overflow-hidden rounded-3xl sm:mt-8">
                  <Image
                    src="/images/campus/cs-department-building.webp"
                    alt="AWKUM Computer Science red-brick department building"
                    fill
                    sizes="(max-width: 640px) 100vw, 25vw"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-transparent" />
                  <div className="absolute bottom-3.5 left-4 right-4">
                    <p className="text-xs font-bold text-white">
                      CS Department Courtyard
                    </p>
                    <p className="text-[11px] text-slate-200">
                      Abdul Wali Khan University Mardan
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4-STEP HOW IT WORKS */}
          <section
            id="how-it-works"
            className="border-y border-[#e8e0d4] bg-[#f4efe8]/70 py-12 sm:py-16"
          >
            <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 space-y-8">
              <div className="max-w-2xl space-y-2">
                <span className="font-mono-code text-xs uppercase tracking-widest text-orange-600 font-semibold">
                  4-Step Process
                </span>
                <h2 className="text-fluid-h2 font-extrabold text-slate-900">
                  From Registration to Gate Check-In
                </h2>
                <p className="text-sm sm:text-base text-slate-600">
                  Every registration receives a unique{" "}
                  <code className="font-mono-code text-orange-700 font-semibold">
                    AWKUM-CS-2026-xxxx
                  </code>{" "}
                  ID.
                </p>
              </div>

              <AnimatedGroup
                preset="blur-slide"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5"
              >
                {[
                  {
                    step: "01",
                    title: "Fill Simple Details",
                    desc: "Enter your name, mobile, program, semester, and upload a quick portrait photo.",
                    Svg: StepRegisterSvg,
                  },
                  {
                    step: "02",
                    title: "Pay Effortlessly",
                    desc: `Tap-to-copy Easypaisa or Bank details for ${eventInfo.feeAmount} PKR, or pay cash via your CR/GR.`,
                    Svg: StepPaySvg,
                  },
                  {
                    step: "03",
                    title: "Admin Verification",
                    desc: "Organizers verify your receipt and lock your cryptographic QR pass.",
                    Svg: StepVerifySvg,
                  },
                  {
                    step: "04",
                    title: "Download & Scan QR",
                    desc: "Download your 800×1200 PNG pass on /status and scan once at the gate.",
                    Svg: StepGateScanSvg,
                  },
                ].map((item) => {
                  const Illustration = item.Svg;
                  return (
                    <TiltSpotlightCard
                      key={item.step}
                      className="h-full flex flex-col justify-between space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono-code text-xs font-bold text-orange-700 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1">
                          STEP {item.step}
                        </span>
                        <Illustration />
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="text-base font-bold text-slate-900">
                          {item.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </TiltSpotlightCard>
                  );
                })}
              </AnimatedGroup>
            </div>
          </section>

          {/* SIMPLE ONLINE PAYMENTS */}
          <section
            id="payments"
            className="scroll-mt-20 mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2">
                <span className="font-mono-code text-xs uppercase tracking-widest text-orange-600 font-semibold">
                  Simple Online Payments
                </span>
                <h2 className="text-fluid-h2 font-extrabold text-slate-900">
                  Pay in Seconds — Zero Friction
                </h2>
                <p className="text-sm text-slate-600 max-w-xl">
                  Simple online transfer via Easypaisa or Bank, or in-person
                  cash directly through your class representative.
                </p>
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2.5 font-mono-code text-sm font-bold text-orange-700 self-start">
                <CheckCircle2 className="h-4 w-4 text-orange-600" />
                Fixed Fee: {eventInfo.feeAmount} PKR
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {paymentAccounts.map((acc) => (
                <TiltSpotlightCard key={acc.id} className="space-y-3">
                  <div className="h-11 w-11 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600">
                    {acc.method === "easypaisa" ? (
                      <Smartphone className="h-5 w-5" />
                    ) : (
                      <Building2 className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <p className="font-mono-code text-xs uppercase tracking-wider text-orange-600 font-semibold">
                      {acc.method === "easypaisa"
                        ? "Mobile Wallet · 11-Digit TRX"
                        : "Bank Transfer · Reference ID"}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                      {acc.label}
                    </h3>
                  </div>
                  <div className="space-y-1 text-xs sm:text-sm text-slate-600">
                    <p>
                      Account Title:{" "}
                      <span className="font-semibold text-slate-900">
                        {acc.accountTitle}
                      </span>
                    </p>
                    {acc.accountNumber && (
                      <p>
                        Account No:{" "}
                        <span className="font-mono-code font-semibold text-slate-900">
                          {acc.accountNumber}
                        </span>
                      </p>
                    )}
                    {acc.iban && (
                      <p className="break-all">
                        IBAN:{" "}
                        <span className="font-mono-code font-semibold text-slate-900">
                          {acc.iban}
                        </span>
                      </p>
                    )}
                  </div>
                  <Link
                    href="/register"
                    className="animated-underline text-xs font-semibold text-orange-600"
                  >
                    Open Online Registration →
                  </Link>
                </TiltSpotlightCard>
              ))}

              <TiltSpotlightCard className="border-orange-200 space-y-3">
                <div className="h-11 w-11 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600">
                  <Banknote className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-mono-code text-xs uppercase tracking-wider text-orange-600 font-semibold">
                    In-Person Cash Option
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                    Class Representative (CR / GR)
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-slate-600">
                  Prefer paying cash? Hand your fee to your verified CR or GR in
                  class and they will issue your{" "}
                  <code className="font-mono-code text-orange-700 font-semibold">
                    AWKUM-CS-2026-xxxx
                  </code>{" "}
                  ID.
                </p>
                <div className="pt-1 flex items-center gap-2 text-xs text-slate-600">
                  <Phone className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                  <span>
                    Help Desk:{" "}
                    <a
                      href={`tel:${eventInfo.adminContactPhone}`}
                      className="font-mono-code text-orange-700 font-semibold hover:underline"
                    >
                      {eventInfo.adminContactPhone}
                    </a>
                  </span>
                </div>
              </TiltSpotlightCard>
            </div>
          </section>

          {/* GALLERY + TOUCH-SWIPEABLE LIGHTBOX */}
          <section
            id="gallery"
            className="border-t border-[#e8e0d4] bg-[#f4efe8]/70 py-12 sm:py-16"
          >
            <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 space-y-8">
              <div className="space-y-2">
                <span className="font-mono-code text-xs uppercase tracking-widest text-orange-600 font-semibold">
                  Campus &amp; Community
                </span>
                <h2 className="text-fluid-h2 font-extrabold text-slate-900">
                  AWKUM Computer Science Gallery
                </h2>
                <p className="text-sm text-slate-600">
                  Tap any photo to open the full-screen swipeable viewer.
                </p>
              </div>

              <GalleryLightbox photos={GALLERY_PHOTOS} />
            </div>
          </section>

          {/* FAQ SECTION */}
          <section
            id="faq"
            className="scroll-mt-20 mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8"
          >
            <div className="space-y-2">
              <span className="font-mono-code text-xs uppercase tracking-widest text-orange-600 font-semibold">
                Questions &amp; Answers
              </span>
              <h2 className="text-fluid-h2 font-extrabold text-slate-900">
                Frequently Asked Questions
              </h2>
            </div>

            <FaqAccordion items={FAQ_ITEMS} />
          </section>
        </main>

        {/* FOOTER (Student-only links — CR/GR portal kept intentionally hidden) */}
        <footer className="border-t border-[#e8e0d4] bg-white py-8">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-orange-600 shrink-0" />
              <span>
                Department of Computer Science, Abdul Wali Khan University Mardan
                · Welcome &amp; Farewell 2026
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <Link href="/register" className="hover:text-orange-600 font-medium">
                Online Registration
              </Link>
              <Link href="/status" className="hover:text-orange-600 font-medium">
                Check Pass Status
              </Link>
              <a href="#faq" className="hover:text-orange-600 font-medium">
                FAQ
              </a>
            </div>
          </div>
        </footer>

        {/* MOBILE STICKY BOTTOM CTA BAR */}
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e8e0d4] bg-white/95 backdrop-blur-xl px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-3 shadow-lg">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              Entry Fee
            </p>
            <p className="font-mono-code text-sm font-bold text-orange-600">
              {eventInfo.feeAmount} PKR
            </p>
          </div>
          <Link
            href="/register"
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-sm font-bold text-white transition-colors whitespace-nowrap"
          >
            Register Now
            <ArrowRight className="h-4 w-4 shrink-0" />
          </Link>
        </div>
      </div>
    </MotionProvider>
  );
}
