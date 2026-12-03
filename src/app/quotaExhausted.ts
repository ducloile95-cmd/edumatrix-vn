/** Goi Spark het quota ngay: Firestore tu choi moi lenh voi ma "resource-exhausted" cho den khi quota lam moi. */
export function isQuotaExhausted(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "resource-exhausted";
}

/** Thu lai 1 lan nhu truoc, tru khi het quota (thu lai chi lam cham app). */
export function retryUnlessQuotaExhausted(failureCount: number, error: unknown): boolean {
  return !isQuotaExhausted(error) && failureCount < 1;
}
