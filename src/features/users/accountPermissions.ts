import { USER_ROLES } from "@/constants/roles";
import type { UserRole, UserStatus } from "@/types/user";

/** Khop firestore.rules users delete: chi Admin, khong xoa chinh minh; tai khoan noi bo (Admin/Giao vien) phai da khoa truoc khi xoa. */
export function canHardDeleteAccount(actorRole: UserRole | null | undefined, target: { uid: string; role: UserRole; status: UserStatus }, selfUid: string | undefined): boolean {
  return actorRole === USER_ROLES.ADMIN && target.uid !== selfUid && (target.role === USER_ROLES.VIEWER || target.status === "disabled");
}
