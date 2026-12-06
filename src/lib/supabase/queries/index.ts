// Read queries, split by domain. All reads go through here (see CLAUDE.md).
// Functions use React cache() for per-request deduplication.
export { forActivePool, getActivePoolHint, getPool, getPools, preloadActivePool, ACTIVE_POOL_COOKIE } from "./pools";
export { getMeasurements, getPhotoUrls } from "./measurements";
export { getConsumption } from "./intelligence";
export {
  getApplications,
  getCompanyProducts,
  getDosageRules,
  getProduct,
  getProducts,
  getProductsForPool,
  getVisibleProducts,
} from "./products";
export {
  getAuditLog,
  getBudget,
  getBudgets,
  getCompletedBudgets,
  getContracts,
  getCostSettings,
  getLooseCosts,
  getOpenLots,
  getProductLots,
  getStockMovements,
  getVisitCost,
  getVisitCosts,
  type Budget,
  type BudgetItem,
  type CostSettings,
  type StockMovement,
} from "./erp";
export { getTasks } from "./tasks";
export { getActivePlan, getCarryOverSteps, getPlan, getPlanHistory, getCyaApplications, getCyaInputs, getLastCyaMeasurement } from "./treatment";
export { getEquipment, getEquipmentLogs, type EquipmentLogs } from "./equipment";
export {
  getInvitationPreview,
  getPendingInvitations,
  getPoolAccess,
  getPoolAccessMap,
  getPoolMembers,
  type InvitationPreview,
  type PendingInvitation,
  type PoolMember,
} from "./sharing";
export {
  ACTIVE_ORG_COOKIE,
  getActiveOrg,
  getActiveOrgHint,
  getBusinessOrgs,
  getClient,
  getClients,
  getMyOrganizations,
  getOrgPools,
  getOverdueVisits,
  getPendingTeamInvitations,
  getPersonalOrgId,
  getPoolVisits,
  getProperties,
  getProperty,
  getTeam,
  getTeamInvitationPreview,
  getVisit,
  getVisitApplications,
  getVisits,
  type Client,
  type MyOrganization,
  type OrgPool,
  type PendingTeamInvitation,
  type Property,
  type TeamInvitationPreview,
  type TeamMember,
  type Visit,
  type VisitApplication,
} from "./fieldService";
