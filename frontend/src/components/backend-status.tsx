"use client";

import { useEffect, useState } from "react";

import { apiUrl } from "@/lib/config";

type Status = "checking" | "ok" | "unreachable";

async function fetchStatus(signal: AbortSignal): Promise<Status> {
  try {
    const response = await fetch(`${apiUrl}/health`, { signal, cache: "no-store" });
    if (!response.ok) {
      return "unreachable";
    }
    const body: unknown = await response.json();
    const isOk =
      typeof body === "object" && body !== null && "status" in body && body.status === "ok";
    return isOk ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

export function BackendStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const controller = new AbortController();
    fetchStatus(controller.signal).then((result) => {
      if (!controller.signal.aborted) {
        setStatus(result);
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
