"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type Interval = "month" | "year";

/**
 * Storefront UI state: the billing interval and the chosen plan. Session-scoped and holds no secrets
 * or personal data, so it's safe to persist in sessionStorage across reloads.
 */
interface StorefrontState {
  interval: Interval;
  selectedPlanId: string | null;
  setInterval: (interval: Interval) => void;
  selectPlan: (planId: string | null) => void;
}

export const useStorefrontStore = create<StorefrontState>()(
  persist(
    (set) => ({
      interval: "month",
      selectedPlanId: null,
      setInterval: (interval) => set({ interval }),
      selectPlan: (selectedPlanId) => set({ selectedPlanId }),
    }),
    {
      name: "daywalker-storefront",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ interval: s.interval, selectedPlanId: s.selectedPlanId }),
    }
  )
);
