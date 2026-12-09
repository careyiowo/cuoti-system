/**
 * EXPORTS:
 * syncNow() -> ISyncResult  双向合并：远端新的覆盖本地，本地新的推上去，墓碑负责删除
 * autoSync()  -> ISyncResult | null  没配云端或没登录时静默跳过，用于开屏自动补数据
 */

import {
  cloudReady,
  currentUser,
  fetchRemoteDeletions,
  fetchRemoteImages,
  fetchRemoteQuestions,
  pushImageRecord,
  pushQuestion,
  removeQuestionRemote,
} from '@/lib/cloud';
import {
  deleteQuestion,
  getImages,
  listAllImages,
  listQuestions,
  putImageRecord,
  saveQuestion,
} from '@/lib/db';
import type { IImageRecord, IQuestion } from '@/lib/types';

export interface ISyncResult {
  pulled: number;
  pushed: number;
  removed: number;
  images: number;
  at: number;
}

const SYNC_AT_KEY = 'cuoti-system:last-sync';

export function lastSyncAt(): number {
  try {
    return Number(localStorage.getItem(SYNC_AT_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function stamp(at: number) {
  try {
    localStorage.setItem(SYNC_AT_KEY, String(at));
  } catch {
    // 忽略
  }
}

export async function syncNow(): Promise<ISyncResult> {
  if (!cloudReady()) throw new Error('还没填 Project URL 和 anon key');
  const user = await currentUser();
  if (!user) throw new Error('还没登录，先在上面用邮箱登录');

  const [localQuestions, remoteQuestions, tombstones] = await Promise.all([
    listQuestions(),
    fetchRemoteQuestions(),
    fetchRemoteDeletions(),
  ]);

  const deadIds = new Set(tombstones);
  const localMap = new Map(localQuestions.map((q) => [q.id, q]));
  const remoteMap = new Map(remoteQuestions.map((q) => [q.id, q]));

  let pulled = 0;
  let pushed = 0;
  let removed = 0;
  const touched: IQuestion[] = [];

  // 1. 先执行删除：本地有但已被别处删掉的，一起删掉
  for (const question of localQuestions) {
    if (deadIds.has(question.id)) {
      await deleteQuestion(question.id);
      localMap.delete(question.id);
      removed += 1;
    }
  }

  // 2. 合并：同 id 比 updatedAt，新的赢
  for (const [id, remote] of remoteMap) {
    if (deadIds.has(id)) continue;
    const local = localMap.get(id);
    if (!local) {
      await saveQuestion(remote);
      localMap.set(id, remote);
      pulled += 1;
      touched.push(remote);
      continue;
    }
    if ((remote.updatedAt ?? 0) > (local.updatedAt ?? 0)) {
      await saveQuestion(remote);
      localMap.set(id, remote);
      pulled += 1;
      touched.push(remote);
    }
  }

  // 3. 本地独有（或更新）的题推上去
  for (const [id, local] of localMap) {
    if (deadIds.has(id)) continue;
    const remote = remoteMap.get(id);
    if (!remote) {
      await pushQuestion(local);
      pushed += 1;
      touched.push(local);
      continue;
    }
    if ((local.updatedAt ?? 0) > (remote.updatedAt ?? 0)) {
      await pushQuestion(local);
      pushed += 1;
      touched.push(local);
    }
  }

  // 4. 图片：只补本地缺的那些，别每次整库重下
  let images = 0;
  const needIds: string[] = [];
  for (const question of touched) {
    if (question.imageIds.length === 0) continue;
    const have = await getImages(question.imageIds);
    const haveSet = new Set(have.map((item) => item.id));
    for (const imageId of question.imageIds) {
      if (!haveSet.has(imageId)) needIds.push(imageId);
    }
  }
  if (needIds.length > 0) {
    const fetched = await fetchRemoteImages([...new Set(needIds)]);
    for (const record of fetched) {
      await putImageRecord(record);
      images += 1;
    }
  }

  // 5. 本地有、远端没有的图（登录前就存下的），顺手补传
  if (pushed > 0) {
    const localImages = await listAllImages();
    const imageMap = new Map<string, IImageRecord>();
    for (const item of localImages) imageMap.set(item.id, item);
    const pushedImageIds = new Set<string>();
    for (const question of touched) {
      for (const imageId of question.imageIds) {
        if (pushedImageIds.has(imageId)) continue;
        const hit = imageMap.get(imageId);
        if (!hit) continue;
        await pushImageRecord(hit);
        pushedImageIds.add(imageId);
      }
    }
  }

  const at = Date.now();
  stamp(at);
  return { pulled, pushed, removed, images, at };
}

/** 开屏自动补数据：没配置或没登录就安静返回 null */
export async function autoSync(): Promise<ISyncResult | null> {
  if (!cloudReady()) return null;
  const user = await currentUser();
  if (!user) return null;
  try {
    return await syncNow();
  } catch {
    return null;
  }
}

export async function purgeRemote(questionId: string): Promise<void> {
  await removeQuestionRemote(questionId);
}