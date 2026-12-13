"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  Eye,
  ImagePlus,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  User,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button, Card, Input, useToast } from "@/components/ui";
import {
  PASS_THEME_PALETTES,
  type PassDesignConfig,
  type PassThemePreset,
} from "@/lib/pass/design";

const PRESET_LIST = Object.values(PASS_THEME_PALETTES);

export function PassDesignerCard({
  initialDesign,
  initialStaleCount,
}: {
  initialDesign: PassDesignConfig;
  initialStaleCount: number;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [design, setDesign] = useState<PassDesignConfig>(initialDesign);
  const [sampleStudent, setSampleStudent] = useState({
    fullName: "Zaid Ali Khan",
    regId: "CS-2026-0001",
    program: "BSCS",
    semester: 7,
    section: "A",
  });
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [staleCount, setStaleCount] = useState(initialStaleCount);
  const [regenerating, setRegenerating] = useState(false);

  const bgInputRef = useRef<HTMLInputElement | null>(null);

  async function generatePreview(
    nextDesign: PassDesignConfig = design,
    nextStudent = sampleStudent
  ) {
    setLoadingPreview(true);
    try {
      const res = await fetch("/api/admin/pass-design", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...nextDesign,
          sampleStudent: nextStudent,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        pushToast(json.error ?? "Failed to render pass preview.", "error");
        return;
      }
      setPreviewUrl(json.previewDataUrl ?? null);
    } catch {
      pushToast("Could not load pass preview.", "error");
    } finally {
      setLoadingPreview(false);
    }
  }

  useEffect(() => {
    void generatePreview(initialDesign);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function uploadPassAsset(file: File) {
    setUploadingBg(true);
    try {
      const fd = new FormData();
      fd.append("purpose", "photo");
      fd.append("folder", "pass-assets");
      fd.append("file", file);

      const res = await fetch("/api/upload-url", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.path) {
        pushToast(json.error ?? "Image upload failed.", "error");
        return;
      }

      const updated: PassDesignConfig = {
        ...design,
        backgroundImagePath: json.path,
      };
      setDesign(updated);
      pushToast("Background watermark uploaded!", "success");
      void generatePreview(updated);
    } catch {
      pushToast("Network error while uploading image.", "error");
    } finally {
      setUploadingBg(false);
    }
  }

  function handleDownloadPreviewPng() {
    if (!previewUrl) return;
    const safeName =
      sampleStudent.fullName.trim().replace(/[^a-zA-Z0-9_-]+/g, "_") || "Student";
    const safeReg =
      sampleStudent.regId.trim().replace(/[^a-zA-Z0-9_-]+/g, "_") || "PASS";
    const link = document.createElement("a");
    link.href = previewUrl;
    link.download = `${safeName}-${safeReg}-${design.themePreset}-HD.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function handleSaveDesign() {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/pass-design", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(design),
      });
      const json = await res.json();
      if (!res.ok) {
        pushToast(json.error ?? "Could not save pass design.", "error");
        return;
      }
      setDesign(json.config);
      setStaleCount(json.stalePassesCount ?? 0);
      pushToast(
        `VIP Pass design saved (v${json.cardVersion})!`,
        "success"
      );
      router.refresh();
    } catch {
      pushToast("Network error saving pass design.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerateAll() {
    setRegenerating(true);
    let totalDone = 0;
    try {
      let remaining = staleCount || 1;
      let guard = 0;
      while (remaining > 0 && guard < 40) {
        guard++;
        const res = await fetch("/api/admin/regenerate-cards", {
          method: "POST",
        });
        const json = await res.json();
        if (!res.ok) {
          pushToast(json.error ?? "Pass regeneration interrupted.", "error");
          break;
        }
        totalDone += json.regeneratedCount ?? 0;
        remaining = json.remainingStaleCount ?? 0;
        setStaleCount(remaining);
        if ((json.regeneratedCount ?? 0) === 0) break;
      }
      pushToast(
        `Updated ${totalDone} approved student pass${totalDone === 1 ? "" : "es"} with the new VIP design!`,
        "success"
      );
      router.refresh();
    } catch {
      pushToast("Network error during pass regeneration.", "error");
    } finally {
      setRegenerating(false);
    }
  }

  const activePalette = PASS_THEME_PALETTES[design.themePreset];

  return (
    <Card className="p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#FF6B00]" />
            VIP Pass Card Designer & Live Editor
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Customize theme colors, rounded university crests, background watermark position/zoom, and VIP labels. Existing QR verification stays 100% intact.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={loadingPreview}
            onClick={() => generatePreview(design)}
          >
            <Eye className="h-3.5 w-3.5" />
            Refresh Preview
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!previewUrl || loadingPreview}
            onClick={handleDownloadPreviewPng}
          >
            <Download className="h-3.5 w-3.5 text-[#FF6B00]" />
            Download HD PNG
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={saving}
            onClick={handleSaveDesign}
          >
            <Save className="h-3.5 w-3.5" />
            Save VIP Design
          </Button>
        </div>
      </div>

      {staleCount > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-950">
            <span className="font-bold">
              {staleCount} approved student pass{staleCount === 1 ? "" : "es"}
            </span>{" "}
            still use an older design version. Click to apply your saved VIP design
            to all approved students.
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={regenerating}
            className="shrink-0"
            onClick={handleRegenerateAll}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Apply to All ({staleCount})
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Controls */}
        <div className="lg:col-span-7 space-y-5">
          {/* Theme Presets */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
              <Palette className="h-3.5 w-3.5 text-[#FF6B00]" />
              VIP Theme Preset
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PRESET_LIST.map((preset) => {
                const selected = design.themePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const next: PassDesignConfig = {
                        ...design,
                        themePreset: preset.id as PassThemePreset,
                        customBgPrimary: null,
                        customBgSecondary: null,
                        customAccent: null,
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className={`text-left rounded-xl border p-3 transition-all flex items-center gap-3 ${
                      selected
                        ? "border-[#FF6B00] bg-orange-50/60 ring-2 ring-[#FF6B00]/20"
                        : "border-[#ede4d8] bg-white hover:border-slate-300"
                    }`}
                  >
                    <span
                      className="h-9 w-9 rounded-lg border shrink-0 shadow-inner"
                      style={{
                        background: `linear-gradient(135deg, ${preset.bgStart}, ${preset.bgEnd})`,
                        borderColor: preset.accent,
                        boxShadow: `inset 0 0 0 2px ${preset.accent}`,
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                        {preset.name}
                        {selected && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#FF6B00] shrink-0" />
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {preset.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Color Overrides */}
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#ede4d8] bg-[#faf7f2] p-3">
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Accent / Foil
              </span>
              <input
                type="color"
                value={design.customAccent ?? activePalette.accent}
                onChange={(e) =>
                  setDesign((d) => ({ ...d, customAccent: e.target.value }))
                }
                className="h-8 w-full rounded border border-slate-300 cursor-pointer bg-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Top Gradient
              </span>
              <input
                type="color"
                value={design.customBgPrimary ?? activePalette.bgStart}
                onChange={(e) =>
                  setDesign((d) => ({ ...d, customBgPrimary: e.target.value }))
                }
                className="h-8 w-full rounded border border-slate-300 cursor-pointer bg-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 block">
                Bottom Gradient
              </span>
              <input
                type="color"
                value={design.customBgSecondary ?? activePalette.bgEnd}
                onChange={(e) =>
                  setDesign((d) => ({ ...d, customBgSecondary: e.target.value }))
                }
                className="h-8 w-full rounded border border-slate-300 cursor-pointer bg-white"
              />
            </label>
          </div>

          {/* VIP Text Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Top VIP Badge Label"
              value={design.badgeText}
              maxLength={32}
              onChange={(e) =>
                setDesign((d) => ({ ...d, badgeText: e.target.value }))
              }
              placeholder="VIP ENTRY PASS"
            />
            <Input
              label="Batch / Session Tag"
              value={design.batchLabel}
              maxLength={48}
              onChange={(e) =>
                setDesign((d) => ({ ...d, batchLabel: e.target.value }))
              }
              placeholder="SESSION 2026 · AWKUM CS"
            />
            <Input
              label="Gate / Zone Info"
              value={design.gateLabel}
              maxLength={48}
              onChange={(e) =>
                setDesign((d) => ({ ...d, gateLabel: e.target.value }))
              }
              placeholder="MAIN AUDITORIUM · GATE A"
            />
            <Input
              label="Footer Official Note"
              value={design.footerNote}
              maxLength={64}
              onChange={(e) =>
                setDesign((d) => ({ ...d, footerNote: e.target.value }))
              }
              placeholder="OFFICIAL CS DEPT PASS · NON-TRANSFERABLE"
            />
          </div>

          {/* Sample Student Details for Live Testing */}
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-[#FF6B00]" />
                Test Preview Student Details
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={loadingPreview}
                onClick={() => generatePreview(design, sampleStudent)}
              >
                <Eye className="h-3.5 w-3.5" />
                Apply Name
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Input
                label="Student Full Name"
                value={sampleStudent.fullName}
                maxLength={60}
                onChange={(e) =>
                  setSampleStudent((s) => ({ ...s, fullName: e.target.value }))
                }
                placeholder="e.g. Muhammad Abdullah Khan"
              />
              <Input
                label="Registration ID"
                value={sampleStudent.regId}
                maxLength={30}
                onChange={(e) =>
                  setSampleStudent((s) => ({ ...s, regId: e.target.value }))
                }
                placeholder="CS-2026-0001"
              />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <Input
                label="Program"
                value={sampleStudent.program}
                maxLength={24}
                onChange={(e) =>
                  setSampleStudent((s) => ({ ...s, program: e.target.value }))
                }
                placeholder="BSCS"
              />
              <Input
                label="Semester"
                type="number"
                min={1}
                max={12}
                value={String(sampleStudent.semester)}
                onChange={(e) =>
                  setSampleStudent((s) => ({
                    ...s,
                    semester: Math.min(12, Math.max(1, Number(e.target.value) || 1)),
                  }))
                }
                placeholder="7"
              />
              <Input
                label="Section"
                value={sampleStudent.section}
                maxLength={8}
                onChange={(e) =>
                  setSampleStudent((s) => ({ ...s, section: e.target.value }))
                }
                placeholder="A"
              />
            </div>
          </div>

          {/* Crest & VIP Frame Toggles */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={design.showCrestLogo}
                onChange={(e) => {
                  const next = { ...design, showCrestLogo: e.target.checked };
                  setDesign(next);
                  void generatePreview(next);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#FF6B00] focus:ring-[#FF6B00]"
              />
              Show AWKUM University Crest &amp; CS Department Logo Badges on Card
            </label>

            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={design.useVipFrameStyle ?? false}
                onChange={(e) => {
                  const next = { ...design, useVipFrameStyle: e.target.checked };
                  setDesign(next);
                  void generatePreview(next);
                }}
                className="h-4 w-4 rounded border-slate-300 text-[#FF6B00] focus:ring-[#FF6B00]"
              />
              Apply VIP Security Frame, Guilloche Waves &amp; Circuit Pattern (Works on All Color &amp; White Presets)
            </label>

            <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] p-3 space-y-2">
              <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.semesterColorMode ?? false}
                  onChange={(e) => {
                    const next = { ...design, semesterColorMode: e.target.checked };
                    setDesign(next);
                    void generatePreview(next);
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-[#FF6B00] focus:ring-[#FF6B00]"
                />
                Auto Color-Code Passes by Semester
              </label>
              <div className="flex flex-wrap items-center gap-2.5 pl-6 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-yellow-500 inline-block" />
                  Sem 1: Yellow
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-600 inline-block" />
                  Sem 3: Blue
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-blue-900 inline-block" />
                  Sem 5: Navy Blue
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600 inline-block" />
                  Sem 7: Red
                </span>
              </div>
            </div>
          </div>

          {/* Background Watermark Upload & Position/Zoom Controls */}
          <div className="rounded-xl border border-[#ede4d8] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-800">
                Background Watermark Image &amp; Positioning
              </p>
              <div className="flex items-center gap-2">
                {design.backgroundImagePath && (
                  <button
                    type="button"
                    onClick={() => {
                      const next: PassDesignConfig = {
                        ...design,
                        backgroundOffsetX: 0,
                        backgroundOffsetY: 0,
                        backgroundScale: 1,
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="text-[11px] font-semibold text-slate-600 hover:text-orange-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Pos
                  </button>
                )}
                {design.backgroundImagePath && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...design, backgroundImagePath: null };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                )}
              </div>
            </div>
            <input
              ref={bgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void uploadPassAsset(f);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={uploadingBg}
              className="w-full"
              onClick={() => bgInputRef.current?.click()}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {design.backgroundImagePath ? "Replace Watermark" : "Upload Watermark"}
            </Button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-600 flex justify-between">
                  <span>Watermark Opacity</span>
                  <span className="font-mono font-bold">
                    {Math.round(design.backgroundOpacity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={3}
                  max={35}
                  value={Math.round(design.backgroundOpacity * 100)}
                  onChange={(e) =>
                    setDesign((d) => ({
                      ...d,
                      backgroundOpacity: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full accent-[#FF6B00]"
                />
              </label>

              <div className="space-y-1">
                <span className="text-[11px] text-slate-600 flex justify-between items-center">
                  <span>Zoom In / Out</span>
                  <span className="font-mono font-bold">
                    {Math.round((design.backgroundScale ?? 1) * 100)}%
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out watermark"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundScale: Math.max(
                          0.4,
                          Math.round(((design.backgroundScale ?? 1) - 0.1) * 100) / 100
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={40}
                    max={250}
                    value={Math.round((design.backgroundScale ?? 1) * 100)}
                    onChange={(e) =>
                      setDesign((d) => ({
                        ...d,
                        backgroundScale: Number(e.target.value) / 100,
                      }))
                    }
                    className="w-full accent-[#FF6B00]"
                  />
                  <button
                    type="button"
                    aria-label="Zoom in watermark"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundScale: Math.min(
                          2.5,
                          Math.round(((design.backgroundScale ?? 1) + 0.1) * 100) / 100
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-slate-600 flex justify-between items-center">
                  <span>Left / Right (X)</span>
                  <span className="font-mono font-bold">
                    {design.backgroundOffsetX ?? 0}px
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Move watermark left"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundOffsetX: Math.max(
                          -400,
                          (design.backgroundOffsetX ?? 0) - 20
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={-400}
                    max={400}
                    step={5}
                    value={design.backgroundOffsetX ?? 0}
                    onChange={(e) =>
                      setDesign((d) => ({
                        ...d,
                        backgroundOffsetX: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#FF6B00]"
                  />
                  <button
                    type="button"
                    aria-label="Move watermark right"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundOffsetX: Math.min(
                          400,
                          (design.backgroundOffsetX ?? 0) + 20
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-slate-600 flex justify-between items-center">
                  <span>Up / Down (Y)</span>
                  <span className="font-mono font-bold">
                    {design.backgroundOffsetY ?? 0}px
                  </span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Move watermark up"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundOffsetY: Math.max(
                          -500,
                          (design.backgroundOffsetY ?? 0) - 20
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={-500}
                    max={500}
                    step={5}
                    value={design.backgroundOffsetY ?? 0}
                    onChange={(e) =>
                      setDesign((d) => ({
                        ...d,
                        backgroundOffsetY: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-[#FF6B00]"
                  />
                  <button
                    type="button"
                    aria-label="Move watermark down"
                    onClick={() => {
                      const next = {
                        ...design,
                        backgroundOffsetY: Math.min(
                          500,
                          (design.backgroundOffsetY ?? 0) + 20
                        ),
                      };
                      setDesign(next);
                      void generatePreview(next);
                    }}
                    className="h-7 w-7 rounded-lg border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 inline-flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Live PNG Preview */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <div className="w-full max-w-[320px] rounded-2xl border border-[#ede4d8] bg-[#faf7f2] p-3 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-1">
              <span>LIVE PASS PREVIEW (1600×2400 HD)</span>
              {loadingPreview && <span className="text-[#FF6B00]">Rendering...</span>}
            </div>
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="VIP Pass Card Preview"
                className="w-full rounded-xl shadow-lg border border-slate-200/60"
              />
            ) : (
              <div className="aspect-[2/3] w-full rounded-xl bg-slate-900/10 flex items-center justify-center text-xs text-slate-500">
                Rendering VIP Pass preview...
              </div>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!previewUrl || loadingPreview}
              onClick={handleDownloadPreviewPng}
              className="w-full"
            >
              <Download className="h-3.5 w-3.5 text-[#FF6B00]" />
              Download Sample Pass (HD PNG)
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
