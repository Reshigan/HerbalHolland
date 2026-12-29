"use client";
// Scan a product barcode with the phone's camera (the till's CameraScanner). Product barcodes need the browser's
// BarcodeDetector (Chrome on Android); where it is missing (iPhone, Firefox) the button is left out and staff type the
// number under the barcode instead.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ScanBarcode } from "lucide-react";
import { CameraScanner } from "@/components/pos/sell/scanner";
import { buttonClass } from "@/components/ui/button";

export function Scan() {
  const router = useRouter();
  const [can, setCan] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setCan("BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia), []);
  if (can === null) return <div className="mt-3 h-12" aria-hidden />;
  if (!can) return <p className="mt-3 text-xs text-ink-300">This phone&apos;s browser can&apos;t read barcodes with the camera. Type the number under the barcode instead.</p>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass("outline-dark", "lg", "mt-3 w-full")} data-testid="team-scan">
        <ScanBarcode className="h-5 w-5" aria-hidden /> Scan a barcode
      </button>
      <CameraScanner
        open={open}
        title="Scan a barcode"
        onClose={() => setOpen(false)}
        onResult={(code) => {
          setOpen(false);
          router.push(`/team/lookup?q=${encodeURIComponent(code.trim())}`);
        }}
      />
    </>
  );
}
