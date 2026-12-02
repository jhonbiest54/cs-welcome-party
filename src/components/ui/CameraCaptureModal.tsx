"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, Upload, X } from "lucide-react";
import { Button, Modal } from "@/components/ui";

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  title?: string;
}

export function CameraCaptureModal({
  open,
  onClose,
  onCapture,
  title = "Capture Receipt Photo",
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment"
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setReady(false);
  }, []);

  const startStream = useCallback(
    async (mode: "environment" | "user") => {
      stopStream();
      setCameraError(null);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          "Live camera preview is unavailable here. Use Native Camera / Gallery below."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
          setReady(true);
        }
      } catch {
        setCameraError(
          "Camera permission was blocked or no webcam/camera was detected. Use Native Camera or Gallery below."
        );
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    void startStream(facingMode);
    return () => {
      stopStream();
    };
  }, [open, facingMode, startStream, stopStream]);

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `receipt-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        stopStream();
        onCapture(file);
        onClose();
      },
      "image/jpeg",
      0.92
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={title} size="md">
      <div className="space-y-3">
        {cameraError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-3">
            <p className="font-semibold leading-relaxed">{cameraError}</p>
            <label className="min-h-[42px] inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-xs font-bold text-white cursor-pointer">
              <Upload className="h-4 w-4" />
              Open Device Camera / File Picker
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onCapture(file);
                    onClose();
                  }
                }}
              />
            </label>
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-2xl border border-[#e7dfd4] bg-slate-950 aspect-[4/3]">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-white/80">
                Starting camera...
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              setFacingMode((m) => (m === "environment" ? "user" : "environment"))
            }
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Flip Camera
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              <X className="h-3.5 w-3.5" />
              Cancel
            </Button>
            {!cameraError && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={!ready}
                onClick={handleSnap}
              >
                <Camera className="h-4 w-4" />
                Capture Receipt
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
