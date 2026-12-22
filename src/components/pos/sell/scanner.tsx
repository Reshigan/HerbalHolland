"use client";
// Camera scanning with the browser's BarcodeDetector (Chrome / Edge / Samsung Internet on Android, ChromeOS and
// macOS; not Firefox, not iOS Safari yet): EAN-13 / EAN-8 / UPC / Code 128 / Code 39 product barcodes and QR codes
// (member cards, event tickets, collection codes, batch certificates). A viewfinder, a torch toggle where the camera
// has one, and a plain "not supported" state that points at the alternatives. Keyboard-wedge scanners (USB or
// Bluetooth "keyboard" scanners) work everywhere without this: the till listens for them on every screen.
// Each till remembers which camera it scans with: a tablet on a stand usually wants the one facing the customer.
// QR codes (member cards on a phone screen, tickets) also go through jsQR, loaded on first use: it reads in every browser,
// and it reads screens BarcodeDetector often misses (glare, small codes, a white-on-dark card).
import { useEffect, useRef, useState } from "react";
import { Flashlight, FlashlightOff, ScanLine, SwitchCamera } from "lucide-react";
import { cn } from "@/lib/cn";
import { Alert, PosButton, Sheet } from "../ui";

type Detected = { rawValue: string; format?: string };
type Detector = { detect: (source: HTMLVideoElement) => Promise<Detected[]> };
type DetectorCtor = (new (opts: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> };

export const WANTED_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];

/** Synchronous check: a camera can be asked for (QR codes always scan through jsQR; barcodes need BarcodeDetector). */
export const cameraScanSupported = () => typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

/** A member's "Invite a friend" QR (the join link), shown at the till in place of their Rewards card. */
export const isInviteLink = (code: string) => /\/club\/join\?(.*&)?ref=/i.test(code);
export const INVITE_LINK_TEXT = "That is an invite code for a friend, not a Rewards card. Ask the member to open their Rewards card and scan the QR on it.";

export type ScanSupport = "checking" | "ok" | "no-camera" | "insecure";

async function support(): Promise<ScanSupport> {
  if (typeof window === "undefined") return "checking";
  if (!window.isSecureContext) return "insecure";
  if (!navigator.mediaDevices?.getUserMedia) return "no-camera";
  return "ok";
}

/** The browser's barcode reader for the formats it has, or null (Firefox, iOS Safari, tablets without Play services). */
async function nativeDetector(): Promise<Detector | null> {
  if (!("BarcodeDetector" in window)) return null;
  try {
    const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
    const formats = Ctor.getSupportedFormats ? (await Ctor.getSupportedFormats()).filter((f) => WANTED_FORMATS.includes(f)) : WANTED_FORMATS;
    return formats.length ? new Ctor({ formats }) : null;
  } catch {
    return null;
  }
}

const NOT_SUPPORTED: Record<Exclude<ScanSupport, "ok" | "checking">, string> = {
  "no-camera": "This device has no camera the browser can use.",
  insecure: "Camera scanning needs a secure (https) connection.",
};

type Facing = "environment" | "user";
const CAMERA_KEY = "hh-camera";
function savedFacing(): Facing {
  try {
    return localStorage.getItem(CAMERA_KEY) === "user" ? "user" : "environment";
  } catch {
    return "environment";
  }
}

export function CameraScanner({ open, title, onResult, onClose }: { open: boolean; title: string; onResult: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [state, setState] = useState<ScanSupport>("checking");
  const [error, setError] = useState<string | null>(null);
  const [torch, setTorch] = useState<null | boolean>(null); // null = the camera has no torch
  const [last, setLast] = useState<string | null>(null);
  const [invite, setInvite] = useState(false);
  const [facing, setFacing] = useState<Facing>(savedFacing);
  const done = useRef(onResult);
  done.current = onResult;

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    setError(null);
    setTorch(null);
    setLast(null);
    setInvite(false);
    (async () => {
      const s = await support();
      if (stopped) return;
      setState(s);
      if (s !== "ok") return;
      try {
        const [detector, jsQR] = await Promise.all([nativeDetector(), import("jsqr").then((m) => m.default)]);
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        // jsQR on a frame scaled to at most 960px wide: big enough for a phone-screen QR, quick enough at 200 ms.
        const readQr = (v: HTMLVideoElement) => {
          if (!ctx || !v.videoWidth) return undefined;
          const k = Math.min(1, 960 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * k);
          canvas.height = Math.round(v.videoHeight * k);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          return jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data || undefined;
        };
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const t = stream.getVideoTracks()[0];
        track.current = t;
        const caps = (t.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (caps.torch) setTorch(false);
        let seen = "";
        let seenAt = 0;
        timer = setInterval(async () => {
          if (!video.current || video.current.readyState < 2 || stopped) return;
          const codes = detector ? await detector.detect(video.current).catch(() => []) : [];
          const hit = codes.find((c) => c.rawValue)?.rawValue ?? readQr(video.current);
          if (!hit) return;
          // The same code held in front of the camera fires once, not every 200 ms.
          if (hit === seen && Date.now() - seenAt < 2500) return;
          seen = hit;
          seenAt = Date.now();
          if (navigator.vibrate) navigator.vibrate(30);
          setInvite(isInviteLink(hit));
          if (isInviteLink(hit)) return; // say so and keep looking for the card
          setLast(hit);
          stopped = true;
          done.current(hit);
        }, 200);
      } catch (e) {
        const name = (e as Error).name;
        setError(name === "NotAllowedError" ? "Camera access was blocked. Allow it for this site in the browser settings, then try again." : name === "NotFoundError" ? "No camera was found on this device." : "Couldn't start the camera on this device.");
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      track.current = null;
    };
  }, [open, facing]);

  const flipCamera = () => {
    const next = facing === "user" ? "environment" : "user";
    setFacing(next);
    try {
      localStorage.setItem(CAMERA_KEY, next);
    } catch {} // private window: this session only
  };

  const toggleTorch = async () => {
    const t = track.current;
    if (!t || torch == null) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={state === "ok" ? "Point the camera at the barcode or QR code" : undefined} size="md">
      {state === "checking" ? (
        <div className="grid aspect-[4/3] w-full place-items-center rounded-2xl bg-black text-ink-400">Starting the camera…</div>
      ) : state !== "ok" ? (
        <div data-testid="scan-unsupported">
          <Alert tone="warn">
            <div className="font-semibold">Camera scanning isn&apos;t available</div>
            <div className="mt-1">{NOT_SUPPORTED[state]}</div>
          </Alert>
          <div className="mt-4 rounded-2xl bg-ink-850 p-4 text-sm leading-relaxed text-ink-300 ring-1 ring-ink-800">
            <div className="flex items-center gap-2 font-semibold text-white">
              <ScanLine className="h-4 w-4 text-brand-400" /> What works everywhere
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>A USB or Bluetooth barcode scanner: scan anywhere on the till. There&apos;s no set-up: it types the code and the till acts on it.</li>
              <li>Type the barcode, SKU, member number or batch code into the search box and press Enter. A typed member number doesn&apos;t count as scanning their QR.</li>
            </ul>
          </div>
        </div>
      ) : error ? (
        <Alert>{error}</Alert>
      ) : (
        <>
          {invite && <div className="mb-3" role="alert"><Alert tone="warn">{INVITE_LINK_TEXT}</Alert></div>}
          <div className="relative overflow-hidden rounded-2xl bg-black" data-testid="viewfinder">
            <video ref={video} className={cn("aspect-[4/3] w-full object-cover", facing === "user" && "-scale-x-100")} muted playsInline />
            {/* Viewfinder: a darkened surround, corner marks and a sweeping line (still when motion is reduced). */}
            <div className="pointer-events-none absolute inset-[14%] rounded-2xl shadow-[0_0_0_999px_rgb(0_0_0/0.45)]">
              {(["top-0 left-0 border-t-4 border-l-4 rounded-tl-2xl", "top-0 right-0 border-t-4 border-r-4 rounded-tr-2xl", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-2xl", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-2xl"] as const).map((c) => (
                <span key={c} className={cn("absolute h-8 w-8 border-brand-500", c)} />
              ))}
              <span className="absolute inset-x-3 top-1/2 h-0.5 bg-brand-500/80 motion-safe:animate-[scan_2.2s_ease-in-out_infinite]" />
            </div>
            <PosButton variant="secondary" className="absolute top-3 right-3" onClick={flipCamera} aria-label={facing === "user" ? "Use the back camera" : "Use the front camera"}>
              <SwitchCamera className="h-5 w-5" />
            </PosButton>
            {torch != null && (
              <PosButton variant={torch ? "primary" : "secondary"} className="absolute bottom-3 right-3" onClick={() => void toggleTorch()} aria-pressed={torch} aria-label={torch ? "Turn the torch off" : "Turn the torch on"}>
                {torch ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />} Torch
              </PosButton>
            )}
            {last && <div className="absolute bottom-3 left-3 rounded-full bg-ink-950/80 px-3 py-1 font-mono text-xs text-white">{last}</div>}
            <style>{`@keyframes scan{0%,100%{transform:translateY(-38%)}50%{transform:translateY(38%)}}`}</style>
          </div>
        </>
      )}
    </Sheet>
  );
}
