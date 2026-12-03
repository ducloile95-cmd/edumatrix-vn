// @vitest-environment jsdom

import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { QuotaExhaustedNotice } from "@/app/QuotaExhaustedNotice";
import { retryUnlessQuotaExhausted } from "@/app/quotaExhausted";
import { renderWithQueryClient } from "@/test/renderWithQueryClient";

const showToast = vi.hoisted(() => vi.fn());
const onLog = vi.hoisted(() => vi.fn());
vi.mock("firebase/app", () => ({ onLog }));
vi.mock("@/components/feedback/toastContext", () => ({ useToast: () => ({ showToast }) }));

afterEach(() => { cleanup(); showToast.mockClear(); onLog.mockClear(); });

const quotaError = Object.assign(new Error("Quota exceeded."), { code: "resource-exhausted" });

describe("retryUnlessQuotaExhausted", () => {
  test("never retries a quota error", () => {
    expect(retryUnlessQuotaExhausted(0, quotaError)).toBe(false);
  });

  test("retries other errors once, as before", () => {
    const networkError = Object.assign(new Error("offline"), { code: "unavailable" });
    expect(retryUnlessQuotaExhausted(0, networkError)).toBe(true);
    expect(retryUnlessQuotaExhausted(1, networkError)).toBe(false);
  });
});

describe("QuotaExhaustedNotice", () => {
  test("shows one toast for quota errors and ignores other errors", async () => {
    const { queryClient } = renderWithQueryClient(<QuotaExhaustedNotice />);

    await queryClient.fetchQuery({ queryKey: ["other"], queryFn: () => Promise.reject(new Error("boom")) }).catch(() => undefined);
    expect(showToast).not.toHaveBeenCalled();

    await queryClient.fetchQuery({ queryKey: ["a"], queryFn: () => Promise.reject(quotaError) }).catch(() => undefined);
    await queryClient.fetchQuery({ queryKey: ["b"], queryFn: () => Promise.reject(quotaError) }).catch(() => undefined);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast.mock.calls[0][0]).toMatchObject({ tone: "error" });
  });

  test("reports quota errors the SDK only logs, such as a plain getDocs", () => {
    renderWithQueryClient(<QuotaExhaustedNotice />);
    const log = onLog.mock.calls[0][0];

    log({ type: "@firebase/firestore", message: "FirebaseError: [code=unavailable]: offline" });
    log({ type: "@firebase/auth", message: "[code=resource-exhausted]" });
    expect(showToast).not.toHaveBeenCalled();

    log({ type: "@firebase/firestore", message: "Firestore (12.16.0): FirebaseError: [code=resource-exhausted]: Quota exceeded." });
    log({ type: "@firebase/firestore", message: "[code=resource-exhausted]" });
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  test("reports quota errors from mutations", async () => {
    const { queryClient } = renderWithQueryClient(<QuotaExhaustedNotice />);
    await queryClient.getMutationCache().build(queryClient, { mutationFn: () => Promise.reject(quotaError) }).execute(undefined).catch(() => undefined);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
  });
});
