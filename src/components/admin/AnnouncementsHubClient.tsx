"use client";

import { useEffect, useState } from "react";
import { Megaphone, MessageSquarePlus, Rocket } from "lucide-react";
import { AnnouncementsManagerClient } from "@/components/admin/AnnouncementsManagerClient";
import {
  StudentCampaignTab,
  StudentFeedbackInboxTab,
} from "@/components/admin/StudentEngagementClient";
import type { AnnouncementItem } from "@/lib/notifications/service";
import type {
  RegistrationCampaignState,
  StudentAnnouncementItem,
  StudentFeedbackItem,
} from "@/lib/notifications/student-portal";

export function AnnouncementsHubClient({
  initialAnnouncements,
  initialCampaign,
  initialStudentAnnouncements,
  initialFeedback,
}: {
  initialAnnouncements: AnnouncementItem[];
  initialCampaign: RegistrationCampaignState;
  initialStudentAnnouncements: StudentAnnouncementItem[];
  initialFeedback: StudentFeedbackItem[];
}) {
  const [tab, setTab] = useState<"cr_gr" | "campaign" | "feedback">("cr_gr");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "campaign" || t === "feedback" || t === "cr_gr") {
      setTab(t);
    }
  }, []);
  const openFeedbackCount = initialFeedback.filter(
    (f) => f.status === "open"
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab("cr_gr")}
          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            tab === "cr_gr"
              ? "border-orange-600 bg-orange-600 text-white shadow-xs"
              : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
          }`}
        >
          <Megaphone className="w-4 h-4" />
          <span>CR &amp; GR Notices</span>
        </button>

        <button
          type="button"
          onClick={() => setTab("campaign")}
          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            tab === "campaign"
              ? "border-orange-600 bg-orange-600 text-white shadow-xs"
              : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
          }`}
        >
          <Rocket className="w-4 h-4" />
          <span>Student Campaign &amp; Notices</span>
        </button>

        <button
          type="button"
          onClick={() => setTab("feedback")}
          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            tab === "feedback"
              ? "border-orange-600 bg-orange-600 text-white shadow-xs"
              : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
          }`}
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>Student Feedback</span>
          {openFeedbackCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                tab === "feedback"
                  ? "bg-white text-orange-700"
                  : "bg-orange-600 text-white"
              }`}
            >
              {openFeedbackCount}
            </span>
          )}
        </button>
      </div>

      {tab === "cr_gr" && (
        <AnnouncementsManagerClient initialAnnouncements={initialAnnouncements} />
      )}
      {tab === "campaign" && (
        <StudentCampaignTab
          initialCampaign={initialCampaign}
          initialAnnouncements={initialStudentAnnouncements}
        />
      )}
      {tab === "feedback" && (
        <StudentFeedbackInboxTab initialItems={initialFeedback} />
      )}
    </div>
  );
}
