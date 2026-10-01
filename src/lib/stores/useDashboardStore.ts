import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export interface UserAnalyticsSummary {
  totalCalls: number;
  successfulCalls: number;
  rateLimitedCalls: number;
  errorCalls: number;
  activeTokensCount: number;
  totalTokensCount: number;
  entitledServicesCount: number;
  successRatePercentage: number;
}

export interface LimitComparison {
  effectiveLimitPerMinute: number;
  effectiveLimitPerHour: number;
  averageRequestsPerMinute: number;
  totalRequests: number;
  rateLimitedRequests: number;
  utilizationPercentage: number;
  headroomPercentage: number;
  throttleRatePercentage: number;
  isThrottled: boolean;
}

export interface ServiceBreakdownItem {
  serviceId: string;
  serviceName: string;
  serviceSlug: string;
  rateLimitPerMinute: number;
  rateLimitPerHour: number;
  maxTokensAllowed: number;
  activeTokensCount: number;
  totalCalls: number;
  successfulCalls: number;
  rateLimitedCalls: number;
  errorCalls: number;
  averageRpm: number;
  peakRpm: number;
  limitUtilizationPercent: number;
}

export interface TopOriginItem {
  origin: string;
  totalCalls: number;
  successfulCalls: number;
  rateLimitedCalls: number;
  errorCalls: number;
  percentage: number;
  isWhitelisted: boolean;
  lastActive: string | null;
}

export interface TokenLeaderboardItem {
  id: string;
  name: string;
  keyPrefix: string;
  serviceId: string;
  serviceName: string;
  serviceSlug: string;
  status: string;
  allowedOrigins: string[];
  totalCalls: number;
  rateLimitedCalls: number;
  errorCalls: number;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface TimeSeriesPoint {
  label: string;
  timestamp: number;
  total: number;
  success: number;
  rateLimited: number;
  error: number;
}

export interface UserAnalyticsData {
  period: string;
  selectedServiceId: string;
  user: {
    id?: string;
    email?: string;
    name?: string | null;
    tier?: {
      id?: string;
      name?: string;
      price?: number;
      rateLimitPerMinute?: number;
      rateLimitPerHour?: number;
    } | null;
  };
  summary: UserAnalyticsSummary;
  limitComparison: LimitComparison;
  serviceBreakdown: ServiceBreakdownItem[];
  topOrigins: TopOriginItem[];
  tokenLeaderboard: TokenLeaderboardItem[];
  timeSeries: TimeSeriesPoint[];
}

interface DashboardState {
  // Service & Period Filters
  selectedServiceId: string;
  selectedPeriod: "24h" | "7d" | "30d" | "all";
  isTransitioning: boolean;
  analyticsData: UserAnalyticsData | null;
  
  // Entitled Services Pagination & Search (User Dashboard)
  entitledSearch: string;
  entitledPage: number;
  entitledPageSize: number;

  // Actions
  setSelectedServiceId: (id: string) => void;
  setSelectedPeriod: (period: "24h" | "7d" | "30d" | "all") => void;
  setIsTransitioning: (val: boolean) => void;
  setAnalyticsData: (data: UserAnalyticsData | null) => void;
  setEntitledSearch: (query: string) => void;
  setEntitledPage: (page: number) => void;
  setEntitledPageSize: (size: number) => void;
  resetDashboardState: () => void;
}

export const useDashboardStore = create<DashboardState>()(
  persist(
    (set) => ({
      selectedServiceId: "",
      selectedPeriod: "7d",
      isTransitioning: false,
      analyticsData: null,

      entitledSearch: "",
      entitledPage: 1,
      entitledPageSize: 6,

      setSelectedServiceId: (id) =>
        set({
          selectedServiceId: id,
          isTransitioning: true,
        }),

      setSelectedPeriod: (period) =>
        set({
          selectedPeriod: period,
          isTransitioning: true,
        }),

      setIsTransitioning: (val) => set({ isTransitioning: val }),

      setAnalyticsData: (data) =>
        set({
          analyticsData: data,
          isTransitioning: false,
        }),

      setEntitledSearch: (query) =>
        set({
          entitledSearch: query,
          entitledPage: 1,
        }),

      setEntitledPage: (page) => set({ entitledPage: page }),

      setEntitledPageSize: (size) =>
        set({
          entitledPageSize: size,
          entitledPage: 1,
        }),

      resetDashboardState: () =>
        set({
          selectedServiceId: "",
          selectedPeriod: "7d",
          isTransitioning: false,
          analyticsData: null,
          entitledSearch: "",
          entitledPage: 1,
          entitledPageSize: 6,
        }),
    }),
    {
      name: "daywalker-dashboard-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        selectedServiceId: state.selectedServiceId,
        selectedPeriod: state.selectedPeriod,
        entitledPageSize: state.entitledPageSize,
      }),
    }
  )
);
