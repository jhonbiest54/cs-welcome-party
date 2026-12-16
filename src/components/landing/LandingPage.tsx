"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  MapPin,
  Ticket,
  Smartphone,
  Building2,
  Banknote,
  Phone,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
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
import { CsLogoFrame } from "@/components/brand/CsLogo";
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
  method: "easypaisa" | "jazzcash" | "bank";
  label: string;
  accountTitle: string;
  accountNumber?: string;
  bankName: string | null;
  iban?: string | null;
}

export interface PublicOnlineNotice {
  enabled: boolean;
  preferJazzcash: boolean;
  title: string;
  message: string;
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
    q: "Do I need my university roll number or photo to register?",
    a: "No. Your Class Representative (CR or GR) only needs your Full Name, active Mobile Number, CNIC (and optional Email). Program, semester, and section are assigned from your CR/GR's class.",
  },
  {
    q: "How do I register and pay the entry fee?",
    a: "All student registrations are processed through your Class Representative (CR). Submit your entry fee to your CR, who records your entry in the CR portal and settles it with Admin.",
  },
  {
    q: "What happens after I pay my CR?",
    a: "Your CR submits your entry and hands over the class collection to Admin. Once approved, visit /status or get your verified QR pass directly from your CR.",
  },
  {
    q: "When do I receive my QR entry pass?",
    a: "Once your CR or GR settlement is verified by the organizing team and passes are released by Admin, your 1600×2400 HD cryptographic QR pass becomes ready to download on /status or via your CR/GR.",
  },
  {
    q: "Can one QR pass be shared or used twice at the gate?",
    a: "No. Every pass carries a unique HMAC-SHA256 cryptographic token checked atomically at the gate. Once scanned for check-in, any second scan triggers a DUPLICATE alert.",
  },
  {
    q: "Who do I contact if I have a payment or registration issue?",
    a: "Please reach out to your Class Representative (CR) first, or contact the event organizing desk at 03341043109 with your Registration ID.",
  },
];

export function LandingPage({
  eventInfo,
  paymentAccounts,
  onlinePaymentNotice,
}: {
  eventInfo: PublicEventInfo;
  paymentAccounts: PublicPaymentTeaser[];
  onlinePaymentNotice?: PublicOnlineNotice;
}) {
  const [showStickyBar, setShowStickyBar] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setShowStickyBar(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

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
                    {!eventInfo.registrationOpen && (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 font-mono-code text-[11px] font-bold uppercase text-rose-700">
                        Registration Closed
                      </span>
                    )}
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
                    Streamlined registration &amp; fee verification for AWKUM
                    Computer Science students via your Class Representative (CR
                    or GR) — celebrating incoming freshers and graduating seniors
                    with verified QR entry passes.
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

                {/* Primary CTAs */}
                <BlurReveal delay={0.26}>
                  <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 pt-1">
                    <Link
                      href="/login"
                      className="min-h-[50px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-orange-600 hover:bg-orange-500 px-7 py-3 text-base font-bold text-white shadow-lg shadow-orange-600/20 transition-all duration-150 active:scale-[0.97] whitespace-nowrap"
                    >
                      Portal Login
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </Link>
                  </div>
                </BlurReveal>

                <BlurReveal delay={0.3}>
                  <p className="text-xs text-slate-500">
                    Students register through their class CR with Name, Mobile
                    &amp; CNIC. Approved QR passes are distributed by your CR.
                  </p>
                </BlurReveal>
              </div>

              <BlurReveal delay={0.16} className="lg:col-span-5">
                <PassSpecimenCard
                  eventTitle={eventInfo.eventTitle}
                  departmentName={eventInfo.departmentName}
                  venueSubtitle={venueSubtitle}
                  dateLabel={eventInfo.eventDateFormatted ?? "22 Dec 2026 · 10:00 AM"}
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
                  year in Semester 7, registration through your class CR or GR
                  takes under two minutes—only your Full Name, Mobile Number, and
                  CNIC are needed.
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
                  <code className="font-mono-code text-orange-700 font-semibold whitespace-nowrap">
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
                    title: "CR / GR Records Details",
                    desc: "Your Class Representative (CR or GR) enters your Full Name, Mobile Number, and CNIC.",
                    Svg: StepRegisterSvg,
                  },
                  {
                    step: "02",
                    title: "Pay Effortlessly",
                    desc: `Submit your fee (${eventInfo.feeAmount} PKR) through your Class Representative (CR).`,
                    Svg: StepPaySvg,
                  },
                  {
                    step: "03",
                    title: "Admin Verification",
                    desc: "Organizers verify your CR settlement and lock your cryptographic QR pass.",
                    Svg: StepVerifySvg,
                  },
                  {
                    step: "04",
                    title: "Download & Scan QR",
                    desc: "Download your 1600×2400 HD PNG pass on /status (once released) and scan once at the gate.",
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
                  Simple online transfer via JazzCash, Easypaisa, or Bank, or in-person
                  cash directly through your class representative.
                </p>
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-2.5 font-mono-code text-sm font-bold text-orange-700 self-start">
                <CheckCircle2 className="h-4 w-4 text-orange-600" />
                Fixed Fee: {eventInfo.feeAmount} PKR
              </div>
            </div>

            {onlinePaymentNotice?.enabled && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3.5 flex items-start gap-3 text-xs sm:text-sm text-amber-950 shadow-xs">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold text-amber-950">
                    {onlinePaymentNotice.title}
                  </p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    {onlinePaymentNotice.message}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {paymentAccounts.map((acc) => (
                <TiltSpotlightCard key={acc.id} className="space-y-3">
                  <div className="h-11 w-11 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600">
                    {acc.method === "easypaisa" || acc.method === "jazzcash" ? (
                      <Smartphone className="h-5 w-5" />
                    ) : (
                      <Building2 className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <p className="font-mono-code text-xs uppercase tracking-wider text-orange-600 font-semibold">
                      {acc.method === "jazzcash"
                        ? "Mobile Wallet · JazzCash TID"
                        : acc.method === "easypaisa"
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
                    href="/status"
                    className="animated-underline text-xs font-semibold text-orange-600"
                  >
                    Check Registration Status →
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
                    Class Representative (CR)
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-slate-600">
                  Hand your fee and details (Name, Mobile &amp; CNIC) to your
                  verified Class Representative (CR) to get your verified entry
                  pass.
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
              <CsLogoFrame size="xs" />
              <span>
                Department of Computer Science, Abdul Wali Khan University Mardan
                · Welcome &amp; Farewell 2026
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <Link href="/login" className="hover:text-orange-600 font-medium">
                Portal Login
              </Link>
              <a href="#faq" className="hover:text-orange-600 font-medium">
                FAQ
              </a>
            </div>
          </div>
        </footer>

        {/* MOBILE STICKY BOTTOM CTA BAR (appears after scrolling past hero CTA) */}
        <div
          className={`sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e8e0d4] bg-white/95 backdrop-blur-xl px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center justify-between gap-3 shadow-lg transition-all duration-200 ${
            showStickyBar
              ? "translate-y-0 opacity-100"
              : "translate-y-full opacity-0 pointer-events-none"
          }`}
        >
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              Entry Fee
            </p>
            <p className="font-mono-code text-sm font-bold text-orange-600">
              {eventInfo.feeAmount} PKR
            </p>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <Link
              href="/status"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white px-3 text-xs font-bold text-slate-800 transition-all active:scale-[0.97] whitespace-nowrap"
            >
              Check Status
            </Link>
            <Link
              href="/login"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] hover:bg-[#f97316] px-3 text-xs font-bold text-white transition-all active:scale-[0.97] whitespace-nowrap"
            >
              Portal Login
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Link>
          </div>
        </div>
      </div>
    </MotionProvider>
  );
}
