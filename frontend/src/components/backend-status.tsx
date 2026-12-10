"use client";

import { useEffect, useState } from "react";

import { checkHealth } from "@/lib/api";

type Status = "checking" | "ok" | "unreachable";

const dots: Record<Status, string> = {
  checking: "bg-fg-faint",
  ok: "bg-ok",
  unreachable: "bg-bad",
};

const labels: Record<Status, string> = {
  checking: "Backend: checking",
  ok: "Backend: ok",
  unreachable: "Backend: unreachable",
};

/** A small dot for the backend's health. Its text is for screen readers and the tooltip. */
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

  return (
    <p
      role="status"
      aria-live="polite"
      title={labels[status]}
      className="flex h-9 items-center px-2"
    >
      <span aria-hidden="true" className={`block h-2 w-2 rounded-full ${dots[status]}`} />
      <span className="sr-only">{labels[status]}</span>
    </p>
  );
}
