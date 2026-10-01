import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

interface SettingsState {
  publishableKey: string;
  secretKey: string;
  webhookSecret: string;
  currency: string;
  testMode: boolean;
  isLoading: boolean;
  isSaving: boolean;
  saveSuccess: boolean;
  errorMessage: string | null;

  setPublishableKey: (val: string) => void;
  setSecretKey: (val: string) => void;
  setWebhookSecret: (val: string) => void;
  setCurrency: (val: string) => void;
  setTestMode: (val: boolean) => void;
  setIsLoading: (val: boolean) => void;
  setIsSaving: (val: boolean) => void;
  setSaveSuccess: (val: boolean) => void;
  setErrorMessage: (msg: string | null) => void;
  setAllSettings: (settings: {
    publishableKey?: string;
    secretKey?: string;
    webhookSecret?: string;
    currency?: string;
    testMode?: boolean;
  }) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      publishableKey: "",
      secretKey: "",
      webhookSecret: "",
      currency: "usd",
      testMode: true,
      isLoading: false,
      isSaving: false,
      saveSuccess: false,
      errorMessage: null,

      setPublishableKey: (val) => set({ publishableKey: val }),
      setSecretKey: (val) => set({ secretKey: val }),
      setWebhookSecret: (val) => set({ webhookSecret: val }),
      setCurrency: (val) => set({ currency: val }),
      setTestMode: (val) => set({ testMode: val }),
      setIsLoading: (val) => set({ isLoading: val }),
      setIsSaving: (val) => set({ isSaving: val }),
      setSaveSuccess: (val) => set({ saveSuccess: val }),
      setErrorMessage: (msg) => set({ errorMessage: msg }),
      setAllSettings: (settings) =>
        set((state) => ({
          publishableKey: settings.publishableKey ?? state.publishableKey,
          secretKey: settings.secretKey ?? state.secretKey,
          webhookSecret: settings.webhookSecret ?? state.webhookSecret,
          currency: settings.currency ?? state.currency,
          testMode: settings.testMode ?? state.testMode,
        })),
    }),
    {
      name: "daywalker-settings-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        currency: state.currency,
        testMode: state.testMode,
      }),
    }
  )
);
