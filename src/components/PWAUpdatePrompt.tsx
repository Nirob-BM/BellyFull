import { useEffect, useRef, useState } from "react";
import { registerPWA } from "@/pwa/registerSW";
import {
  nextPhase,
  phaseOnWaiting,
  UPDATE_ATTEMPT_KEY,
  type UpdatePhase,
} from "@/pwa/updateState";
import { Button } from "@/components/ui/button";
import { RefreshCw, TriangleAlert } from "lucide-react";

// Forced update overlay (owner decision 2026-12-26): a waiting service
// worker blocks the whole app/website until the user taps Update. There is
// deliberately no dismiss/close. Accepted trade-off: a user mid-checkout is
// interrupted and unsaved form text can be lost on the update reload.
const PWAUpdatePrompt = () => {
  const [phase, setPhase] = useState<UpdatePhase>("idle");
  const updateFnRef = useRef<((reload?: boolean) => Promise<void>) | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    registerPWA((updateSW) => {
      updateFnRef.current = updateSW;
      const last = Number(sessionStorage.getItem(UPDATE_ATTEMPT_KEY)) || null;
      setPhase((p) => (p === "idle" ? phaseOnWaiting(last, Date.now()) : nextPhase(p, "waiting")));
    });
  }, []);

  useEffect(() => {
    if (phase === "idle") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    buttonRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [phase]);

  if (phase === "idle") return null;

  const handleUpdate = async () => {
    if (!updateFnRef.current) return;
    setPhase((p) => nextPhase(p, "update-click"));
    sessionStorage.setItem(UPDATE_ATTEMPT_KEY, String(Date.now()));
    try {
      await updateFnRef.current(true);
      setPhase("failed");
    } catch {
      setPhase((p) => nextPhase(p, "update-failed"));
    }
  };

  const failed = phase === "failed";

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="pwa-update-title"
      aria-describedby="pwa-update-desc"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[#1a2e1f]/95 backdrop-blur-sm p-4"
      onKeyDown={(e) => {
        if (e.key === "Tab") {
          e.preventDefault();
          buttonRef.current?.focus();
        }
        if (e.key === "Escape") e.preventDefault();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-[#faf6ef] text-[#1a2e1f] shadow-2xl p-6 sm:p-8 text-center">
        <p className="text-xs font-semibold tracking-[0.25em] uppercase text-[#b98a2e]">Belly Full</p>
        <div className="mx-auto mt-4 w-14 h-14 rounded-full bg-[#1a2e1f] flex items-center justify-center">
          {failed ? (
            <TriangleAlert className="h-7 w-7 text-[#d4a843]" />
          ) : (
            <RefreshCw className={`h-7 w-7 text-[#d4a843] ${phase === "updating" ? "animate-spin" : ""}`} />
          )}
        </div>
        <h2 id="pwa-update-title" className="mt-4 text-xl sm:text-2xl font-bold">
          {failed ? "Update holo na / Update failed" : "Notun version esheche"}
        </h2>
        <p id="pwa-update-desc" className="mt-2 text-sm leading-relaxed text-[#1a2e1f]/75">
          {failed ? (
            <>
              Abar try korun. Tao na hole browser-er site data clear kore abar khulun.
              <br />
              Please try again. If it still fails, clear this site's data in your browser and reopen.
            </>
          ) : (
            <>
              Belly Full-er notun version ready. Chaliye jete update korte hobe — ek click-ei hoye jabe.
              <br />
              A new version of Belly Full is ready. Please update to continue — it takes one tap.
            </>
          )}
        </p>
        <Button
          ref={buttonRef}
          onClick={handleUpdate}
          disabled={phase === "updating"}
          className="mt-6 w-full h-12 text-base font-bold bg-[#d4a843] text-[#1a2e1f] hover:bg-[#c49a38] focus-visible:ring-2 focus-visible:ring-[#1a2e1f]"
        >
          {phase === "updating" ? "Updating…" : failed ? "Abar try korun / Try again" : "Update Now / Ekhoni update korun"}
        </Button>
        {failed && (
          <p className="mt-4 text-xs text-[#1a2e1f]/60">
            Last option:{" "}
            <a href="/?sw=off" className="underline font-semibold">
              bellyfull.lovable.app/?sw=off
            </a>{" "}
            khule app bondho kore abar khulun.
          </p>
        )}
      </div>
    </div>
  );
};

export default PWAUpdatePrompt;
