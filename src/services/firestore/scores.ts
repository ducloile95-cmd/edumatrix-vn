import { Timestamp, collection, doc, documentId, getDocsFromServer, limit, orderBy, query, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { db } from "@/services/firebase/firestoreClient"; import { COLLECTIONS } from "@/constants/collections"; import type { AssessmentType, ClassDoc, ScoreDoc } from "@/types/academic";
import { stableDocumentId } from "@/utils/idempotency";
import { listAllQueryDocuments } from "@/services/firestore/pagination";
export interface ScoreEntry { studentId: string; score: number; comment: string; }
function scoreId(input: { classId: string; subjectId: string; assessmentName: string; studentId: string }): string { return stableDocumentId([input.classId, input.subjectId, input.assessmentName, input.studentId]); }
export async function saveClassScores(input: { classId: string; subjectId: string; assessmentName: string; assessmentType: AssessmentType; maxScore: number; entries: ScoreEntry[]; actorUid: string }): Promise<void> {
  if (!input.classId.trim() || !input.subjectId.trim() || !input.assessmentName.trim()) throw new Error("SCORE_METADATA_INVALID");
  if (!Number.isFinite(input.maxScore) || input.maxScore <= 0) throw new Error("MAX_SCORE_INVALID");
  if (input.entries.length === 0) throw new Error("SCORES_EMPTY");
  // NaN lot qua ca hai so sanh va lam totalPercent cua student_summaries thanh NaN vinh vien.
  if (input.entries.some((entry) => !Number.isFinite(entry.score) || entry.score < 0 || entry.score > input.maxScore)) throw new Error("SCORE_INVALID");
  if (new Set(input.entries.map((entry) => entry.studentId)).size !== input.entries.length) throw new Error("STUDENT_DUPLICATED");
  if (input.entries.length > 200) throw new Error("SCORE_BATCH_TOO_LARGE");

  await runTransaction(db, async (transaction) => {
    const classSnap = await transaction.get(doc(db, COLLECTIONS.CLASSES, input.classId));
    if (!classSnap.exists()) throw new Error("CLASS_NOT_FOUND");
    const klass = classSnap.data() as ClassDoc;
    if (!klass.subjectIds.includes(input.subjectId)) throw new Error("SUBJECT_NOT_IN_CLASS");
    if (input.entries.some((entry) => !klass.studentIds.includes(entry.studentId))) throw new Error("STUDENT_NOT_IN_CLASS");
    const rows = await Promise.all(input.entries.map(async (entry) => {
      const scoreRef = doc(db, COLLECTIONS.SCORES, scoreId({ ...input, studentId: entry.studentId }));
      const summaryRef = doc(db, COLLECTIONS.STUDENT_SUMMARIES, entry.studentId);
      const [currentSnap, summarySnap] = await Promise.all([
        transaction.get(scoreRef),
        transaction.get(summaryRef),
      ]);
      return { entry, scoreRef, summaryRef, currentSnap, summarySnap };
    }));

    rows.forEach(({ entry, scoreRef, summaryRef, currentSnap, summarySnap }) => {
      const current = currentSnap.exists() ? currentSnap.data() as ScoreDoc : undefined;
      const summary = summarySnap.exists() ? summarySnap.data() as { scoreCount?: number; averagePercent?: number; totalPercent?: number } : {};
      const oldCount = summary.scoreCount ?? 0;
      const oldTotal = summary.totalPercent ?? ((summary.averagePercent ?? 0) * oldCount);
      const oldPercent = current ? current.score / current.maxScore * 100 : 0;
      const count = current ? oldCount : oldCount + 1;
      const total = oldTotal - oldPercent + entry.score / input.maxScore * 100;

      transaction.set(scoreRef, {
        studentId: entry.studentId,
        classId: input.classId,
        subjectId: input.subjectId,
        assessmentName: input.assessmentName,
        assessmentType: input.assessmentType,
        score: entry.score,
        maxScore: input.maxScore,
        teacherComment: entry.comment,
        source: "manual",
        assignmentId: null,
        submissionId: null,
        published: true,
        createdBy: current?.createdBy ?? input.actorUid,
        createdAt: current?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      transaction.set(summaryRef, {
        studentId: entry.studentId,
        scoreCount: count,
        totalPercent: total,
        averagePercent: count ? total / count : 0,
        latestScore: entry.score,
        latestMaxScore: input.maxScore,
        updatedAt: serverTimestamp(),
      }, { merge: true });
    });
  });
}
export async function listScoresByStudent(studentId:string,pageSize=50):Promise<(ScoreDoc&{id:string})[]>{const snap=await getDocsFromServer(query(collection(db,COLLECTIONS.SCORES),where("studentId","==",studentId),orderBy("createdAt","desc"),limit(pageSize)));return snap.docs.map((item)=>({id:item.id,...(item.data() as ScoreDoc)})).filter((item)=>item.published!==false);}
/** since: chi lay diem tao tu ngay nay (dashboard xep hang theo 90 ngay gan nhat). */
export async function listScoresByClass(classId: string, since?: Date): Promise<(ScoreDoc & { id: string })[]> {
  const documents = await listAllQueryDocuments(
    COLLECTIONS.SCORES,
    [where("classId", "==", classId), ...(since ? [where("createdAt", ">=", Timestamp.fromDate(since))] : [])],
    500,
  );
  return documents
    .map((item) => ({ id: item.id, ...(item.data() as ScoreDoc) }))
    .filter((item) => item.published !== false);
}
export async function listStudentSummariesByIds(studentIds:string[]):Promise<{id:string;scoreCount:number;averagePercent:number;latestScore:number;latestMaxScore:number}[]>{const unique=[...new Set(studentIds)].filter(Boolean);const groups=await Promise.all(unique.reduce<string[][]>((chunks,id,index)=>{if(index%30===0)chunks.push([]);chunks[chunks.length-1].push(id);return chunks;},[]).map(async(chunk)=>{const snap=await getDocsFromServer(query(collection(db,COLLECTIONS.STUDENT_SUMMARIES),where(documentId(),"in",chunk)));return snap.docs.map((item)=>({id:item.id,...(item.data() as {scoreCount:number;averagePercent:number;latestScore:number;latestMaxScore:number})}));}));return groups.flat();}
