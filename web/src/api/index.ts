/** The dashboard's only way to the Worker: one `api` object, the response types and the API error. */
import { authApi } from "./auth";
import { automationApi } from "./automation";
import { historyApi } from "./history";
import { keysApi } from "./keys";
import { runsApi } from "./runs";
import { scheduleApi } from "./schedule";
import { settingsApi } from "./settings";
import { usersApi } from "./users";
import { videosApi } from "./videos";

export type { AuthContext, AuthUser, Role } from "./auth";
export type { Automation, AutomationDay, PlaylistCheck, StepId, TodayPlan, TodayView } from "./automation";
export { ApiError } from "./errors";
export type { HistoryMonth, HistorySummaryDay, HistoryView, KeyCount } from "./history";
export type { KeyFields, KeyList, KeyPatch, Network, StreamKey } from "./keys";
export { say } from "./notices";
export type { Catalog, Run, RunEvent, ServerTypeInfo, SetupSummary, StreamFiles, StreamStatus } from "./runs";
export type { PlaylistSource, ScheduleDay, ScheduleView } from "./schedule";
export type { Integration, IntegrationView, SettingsResponse } from "./settings";
export type { UserAccount, UserPatch } from "./users";
export type { Video, VideoFields } from "./videos";

export const api = {
  ...authApi,
  ...usersApi,
  ...videosApi,
  ...scheduleApi,
  ...settingsApi,
  ...keysApi,
  ...runsApi,
  ...automationApi,
  ...historyApi,
};
