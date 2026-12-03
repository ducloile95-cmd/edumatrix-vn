import {
  collection,
  doc,
  getDocsFromServer,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { COLLECTIONS } from "@/constants/collections";
import { db } from "@/services/firebase/firestoreClient";
import { listAnnouncementsByStudent } from "@/services/firestore/announcements";

export interface ViewerNotification {
  id: string;
  title: string;
  message: string;
  createdAt?: Timestamp;
  isRead: boolean;
}

const PER_STUDENT_LIMIT = 10;
const TOTAL_LIMIT = 20;
const READ_BATCH_LIMIT = 10;
// O lai goi Spark (50k doc/ngay): moi lan tai ~10 doc/hoc sinh, 15 phut/lan (spec giam luot doc, dot 1).
export const VIEWER_NOTIFICATION_REFRESH_MS = 15 * 60_000;

function readId(uid: string, announcementId: string): string {
  return `${uid}_${announcementId}`;
}

export async function listViewerNotifications(
  uid: string,
  studentIds: string[],
): Promise<ViewerNotification[]> {
  if (!uid || studentIds.length === 0) return [];

  const groups = await Promise.all(
    [...new Set(studentIds)].map((studentId) => listAnnouncementsByStudent(studentId, PER_STUDENT_LIMIT)),
  );

  const unique = [...new Map(groups.flat().map((item) => [item.id, item])).values()]
    .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0))
    .slice(0, TOTAL_LIMIT);
  const readAnnouncementIds = new Set<string>();
  const dismissedAnnouncementIds = new Set<string>();

  for (let offset = 0; offset < unique.length; offset += 30) {
    const announcementIds = unique.slice(offset, offset + 30).map((item) => item.id);
    const snapshot = await getDocsFromServer(
      query(
        collection(db, COLLECTIONS.NOTIFICATION_READS),
        where("uid", "==", uid),
        where("announcementId", "in", announcementIds),
      ),
    );
    snapshot.docs.forEach((item) => {
      const data = item.data() as { announcementId?: string; dismissedAt?: Timestamp };
      if (data.announcementId) readAnnouncementIds.add(data.announcementId);
      if (data.announcementId && data.dismissedAt) dismissedAnnouncementIds.add(data.announcementId);
    });
  }

  return unique.filter((item) => !dismissedAnnouncementIds.has(item.id)).map((item) => ({
    id: item.id,
    title: item.title ?? "Thông báo",
    message: item.message ?? "",
    createdAt: item.createdAt,
    isRead: readAnnouncementIds.has(item.id),
  }));
}

export async function markNotificationsRead(uid: string, announcementIds: string[]): Promise<void> {
  const uniqueIds = [...new Set(announcementIds)].filter(Boolean);
  if (!uid || uniqueIds.length === 0) return;

  for (let offset = 0; offset < uniqueIds.length; offset += READ_BATCH_LIMIT) {
    const batch = writeBatch(db);
    uniqueIds.slice(offset, offset + READ_BATCH_LIMIT).forEach((announcementId) => {
      batch.set(
        doc(db, COLLECTIONS.NOTIFICATION_READS, readId(uid, announcementId)),
        { uid, announcementId, readAt: serverTimestamp() },
        { merge: true },
      );
    });
    await batch.commit();
  }
}

export async function dismissNotifications(uid: string, announcementIds: string[]): Promise<void> {
  const uniqueIds = [...new Set(announcementIds)].filter(Boolean);
  if (!uid || uniqueIds.length === 0) return;

  for (let offset = 0; offset < uniqueIds.length; offset += READ_BATCH_LIMIT) {
    const batch = writeBatch(db);
    uniqueIds.slice(offset, offset + READ_BATCH_LIMIT).forEach((announcementId) => {
      batch.set(
        doc(db, COLLECTIONS.NOTIFICATION_READS, readId(uid, announcementId)),
        { uid, announcementId, readAt: serverTimestamp(), dismissedAt: serverTimestamp() },
        { merge: true },
      );
    });
    await batch.commit();
  }
}
