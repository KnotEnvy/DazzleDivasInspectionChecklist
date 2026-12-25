/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as auth from "../auth.js";
import type * as crons from "../crons.js";
import type * as dazzleTools from "../dazzleTools.js";
import type * as devTools from "../devTools.js";
import type * as finance from "../finance.js";
import type * as http from "../http.js";
import type * as inspections from "../inspections.js";
import type * as invoices from "../invoices.js";
import type * as jobs from "../jobs.js";
import type * as lib_adminNotifications from "../lib/adminNotifications.js";
import type * as lib_billing from "../lib/billing.js";
import type * as lib_checklistTemplates from "../lib/checklistTemplates.js";
import type * as lib_dazzleAccess from "../lib/dazzleAccess.js";
import type * as lib_finance from "../lib/finance.js";
import type * as lib_inspectionMetrics from "../lib/inspectionMetrics.js";
import type * as lib_inspectionReporting from "../lib/inspectionReporting.js";
import type * as lib_invoices from "../lib/invoices.js";
import type * as lib_jobDeletion from "../lib/jobDeletion.js";
import type * as lib_jobLifecycle from "../lib/jobLifecycle.js";
import type * as lib_jobStatusChange from "../lib/jobStatusChange.js";
import type * as lib_mcpGatewayAuth from "../lib/mcpGatewayAuth.js";
import type * as lib_onboardingEmail from "../lib/onboardingEmail.js";
import type * as lib_opsCopilotLoop from "../lib/opsCopilotLoop.js";
import type * as lib_opsCopilotProviders from "../lib/opsCopilotProviders.js";
import type * as lib_permissions from "../lib/permissions.js";
import type * as lib_photoRetention from "../lib/photoRetention.js";
import type * as lib_privateEmailImap from "../lib/privateEmailImap.js";
import type * as lib_proofReportShare from "../lib/proofReportShare.js";
import type * as lib_propertySummaries from "../lib/propertySummaries.js";
import type * as lib_resendService from "../lib/resendService.js";
import type * as lib_validators from "../lib/validators.js";
import type * as notifications from "../notifications.js";
import type * as opsCopilot from "../opsCopilot.js";
import type * as opsCopilotQueries from "../opsCopilotQueries.js";
import type * as photoOrphanCleanup from "../photoOrphanCleanup.js";
import type * as photoRetention from "../photoRetention.js";
import type * as photoRetentionAdmin from "../photoRetentionAdmin.js";
import type * as photoRetentionBatches from "../photoRetentionBatches.js";
import type * as photos from "../photos.js";
import type * as privateEmailSync from "../privateEmailSync.js";
import type * as proofReports from "../proofReports.js";
import type * as properties from "../properties.js";
import type * as propertyAssignments from "../propertyAssignments.js";
import type * as roomInspections from "../roomInspections.js";
import type * as scheduling from "../scheduling.js";
import type * as servicePlans from "../servicePlans.js";
import type * as taskResults from "../taskResults.js";
import type * as templates from "../templates.js";
import type * as users from "../users.js";
import type * as workOrderUpdates from "../workOrderUpdates.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  auth: typeof auth;
  crons: typeof crons;
  dazzleTools: typeof dazzleTools;
  devTools: typeof devTools;
  finance: typeof finance;
  http: typeof http;
  inspections: typeof inspections;
  invoices: typeof invoices;
  jobs: typeof jobs;
  "lib/adminNotifications": typeof lib_adminNotifications;
  "lib/billing": typeof lib_billing;
  "lib/checklistTemplates": typeof lib_checklistTemplates;
  "lib/dazzleAccess": typeof lib_dazzleAccess;
  "lib/finance": typeof lib_finance;
  "lib/inspectionMetrics": typeof lib_inspectionMetrics;
  "lib/inspectionReporting": typeof lib_inspectionReporting;
  "lib/invoices": typeof lib_invoices;
  "lib/jobDeletion": typeof lib_jobDeletion;
  "lib/jobLifecycle": typeof lib_jobLifecycle;
  "lib/jobStatusChange": typeof lib_jobStatusChange;
  "lib/mcpGatewayAuth": typeof lib_mcpGatewayAuth;
  "lib/onboardingEmail": typeof lib_onboardingEmail;
  "lib/opsCopilotLoop": typeof lib_opsCopilotLoop;
  "lib/opsCopilotProviders": typeof lib_opsCopilotProviders;
  "lib/permissions": typeof lib_permissions;
  "lib/photoRetention": typeof lib_photoRetention;
  "lib/privateEmailImap": typeof lib_privateEmailImap;
  "lib/proofReportShare": typeof lib_proofReportShare;
  "lib/propertySummaries": typeof lib_propertySummaries;
  "lib/resendService": typeof lib_resendService;
  "lib/validators": typeof lib_validators;
  notifications: typeof notifications;
  opsCopilot: typeof opsCopilot;
  opsCopilotQueries: typeof opsCopilotQueries;
  photoOrphanCleanup: typeof photoOrphanCleanup;
  photoRetention: typeof photoRetention;
  photoRetentionAdmin: typeof photoRetentionAdmin;
  photoRetentionBatches: typeof photoRetentionBatches;
  photos: typeof photos;
  privateEmailSync: typeof privateEmailSync;
  proofReports: typeof proofReports;
  properties: typeof properties;
  propertyAssignments: typeof propertyAssignments;
  roomInspections: typeof roomInspections;
  scheduling: typeof scheduling;
  servicePlans: typeof servicePlans;
  taskResults: typeof taskResults;
  templates: typeof templates;
  users: typeof users;
  workOrderUpdates: typeof workOrderUpdates;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
