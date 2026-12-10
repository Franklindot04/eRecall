"use client";

import { useEffect, useState } from "react";

import { checkHealth } from "@/lib/api";

type Status = "checking" | "ok" | "unreachable";

export function BackendStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const controller = new AbortController();
    checkHealth(controller.signal).then((isOk) => {
      if (!controller.signal.aborted) {
        setStatus(isOk ? "ok" : "unreachable");
      }
    });
    return () => controller.abort();
  }, []);

  const label = status === "checking" ? "checking..." : status;

  return (
    <p className="text-sm text-zinc-500" role="status" aria-live="polite">
      Backend: {label}
    </p>
  );
}
