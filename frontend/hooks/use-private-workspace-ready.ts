"use client";
import { useEffect, useState } from "react";

export function usePrivateWorkspaceReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);
  return ready;
}
