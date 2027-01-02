"use client";

import { useEffect, useState } from "react";
import { getHealth, isMockMode } from "@/lib/api";
import { hasMockFlag, isMockData } from "@/lib/mock-status";

/** Resolve run-level, backend-health, and frontend mock-mode indicators. */
export function useMockData(run?: unknown): boolean {
  const [healthIsMock, setHealthIsMock] = useState(false);
  const [clientIsMock, setClientIsMock] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setClientIsMock(isMockMode());
    });
    void getHealth()
      .then((health) => {
        if (active) setHealthIsMock(hasMockFlag(health));
      })
      .catch(() => {
        // The run and frontend settings remain available if health is offline.
      });

    return () => {
      active = false;
    };
  }, []);

  return isMockData(run, { mock: healthIsMock }, clientIsMock);
}
