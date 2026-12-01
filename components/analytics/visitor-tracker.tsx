"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { trackAndFetchVisitorStats } from "@/lib/visitors-store";

export function VisitorTracker() {
  const pathname = usePathname();

  useEffect(() => {
    void trackAndFetchVisitorStats(pathname);
  }, [pathname]);

  return null;
}
