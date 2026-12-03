import { describe, expect, test } from "vitest";
import { canHardDeleteAccount } from "@/features/users/accountPermissions";

describe("canHardDeleteAccount", () => {
  test("only an admin may delete, never self; internal accounts must be disabled first", () => {
    expect(canHardDeleteAccount("admin", { uid: "v1", role: "viewer", status: "active" }, "a1")).toBe(true);
    expect(canHardDeleteAccount("admin", { uid: "t1", role: "teacher", status: "disabled" }, "a1")).toBe(true);
    expect(canHardDeleteAccount("admin", { uid: "a2", role: "admin", status: "disabled" }, "a1")).toBe(true);
    expect(canHardDeleteAccount("admin", { uid: "t1", role: "teacher", status: "active" }, "a1")).toBe(false);
    expect(canHardDeleteAccount("admin", { uid: "a2", role: "admin", status: "active" }, "a1")).toBe(false);
    expect(canHardDeleteAccount("admin", { uid: "a1", role: "teacher", status: "disabled" }, "a1")).toBe(false);
    expect(canHardDeleteAccount("teacher", { uid: "v1", role: "viewer", status: "active" }, "t1")).toBe(false);
    expect(canHardDeleteAccount(undefined, { uid: "v1", role: "viewer", status: "active" }, undefined)).toBe(false);
  });
});
