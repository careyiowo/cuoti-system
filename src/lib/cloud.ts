/**
 * EXPORTS:
 * ICloudConfig{url,anonKey}
 * loadCloudConfig(), saveCloudConfig(part)
 * cloudReady() -> boolean
 * signUpWithEmail(email, pw), signInWithEmail(email, pw), signOutCloud()
 * currentUser() -> {id,email} | null
 * pushQuestion(q), pushImageRecord(r), removeQuestionRemote(id)
 * fetchRemoteQuestions(), fetchRemoteImages(ids), fetchRemoteDeletions()
 * lastCloudError()
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { IImageRecord, IQuestion } from '@/lib/types';

const NS = 'cuoti-system';
const KEY = 'cloud';

export interface ICloudConfig {
  url: string;
  anonKey: string;
}

const EMPTY: ICloudConfig = { url: '', anonKey: '' };

export function loadCloudConfig(): ICloudConfig {
  try {
    const raw = localStorage.getItem(`${NS}:${KEY}`);
    if (!raw) return { ...EMPTY };
    const parsed = JSON.parse(raw) as Partial<ICloudConfig>;
    return { url: parsed.url?.trim() || '', anonKey: parsed.anonKey?.trim() || '' };
  } catch {
    return { ...EMPTY };
  }
}

export function saveCloudConfig(patch: Partial<ICloudConfig>): ICloudConfig {
  const next = { ...loadCloudConfig(), ...patch };
  try {
    localStorage.setItem(`${NS}:${KEY}`, JSON.stringify(next));
  } catch {
    // 隐私模式下静默降级
  }
  client = null;
  clientKey = '';
  return next;
}

export function cloudReady(): boolean {
  const cfg = loadCloudConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

let client: SupabaseClient | null = null;
let clientKey = '';
let lastError = '';

export function lastCloudError(): string {
  return lastError;
}

function getClient(): SupabaseClient | null {
  const cfg = loadCloudConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  const stamp = `${cfg.url}|${cfg.anonKey}`;
  if (!client || clientKey !== stamp) {
    client = createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    clientKey = stamp;
  }
  return client;
}

export interface ICloudUser {
  id: string;
  email: string;
}

// 交卷时会连续写很多题，每次都问一遍“我是谁”太浪费，缓存五分钟
let userCache: { user: ICloudUser | null; at: number } | null = null;

export async function currentUser(): Promise<ICloudUser | null> {
  const supabase = getClient();
  if (!supabase) return null;
  if (userCache && Date.now() - userCache.at < 5 * 60 * 1000) return userCache.user;
  const { data, error } = await supabase.auth.getUser();
  const user = !error && data.user
    ? { id: data.user.id, email: data.user.email ?? '' }
    : null;
  userCache = { user, at: Date.now() };
  return user;
}

export async function signUpWithEmail(email: string, password: string): Promise<string> {
  const supabase = getClient();
  if (!supabase) throw new Error('先填 Project URL 和 anon key');
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw new Error(error.message);
  userCache = null;
  if (!data.session) {
    return '注册成功，去邮箱点一下确认链接，然后回来点「登录」';
  }
  return '注册并登录成功';
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const supabase = getClient();
  if (!supabase) throw new Error('先填 Project URL 和 anon key');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
  userCache = null;
}

export async function signOutCloud(): Promise<void> {
  const supabase = getClient();
  if (!supabase) return;
  await supabase.auth.signOut();
  userCache = null;
}

/** 题目上行。payload 里带着 updatedAt，冲突时按它比新旧 */
export async function pushQuestion(q: IQuestion): Promise<void> {
  const supabase = getClient();
  if (!supabase) return;
  const user = await currentUser();
  if (!user) return;
  const { error } = await supabase.from('questions').upsert({
    id: q.id,
    user_id: user.id,
    payload: q,
    updated_at: new Date(q.updatedAt || Date.now()).toISOString(),
  });
  if (error) lastError = error.message;
}

export async function pushImageRecord(record: IImageRecord): Promise<void> {
  const supabase = getClient();
  if (!supabase) return;
  const user = await currentUser();
  if (!user) return;
  const { error } = await supabase.from('images').upsert({
    id: record.id,
    user_id: user.id,
    data_url: record.dataUrl,
    created_at: record.createdAt,
  });
  if (error) lastError = error.message;
}

/**
 * 删除要留墓碑，否则另一台设备下次同步会把删掉的题推回来。
 * 先写墓碑，再删数据行；任何一步成功都能保证下次同步不会再复活。
 */
export async function removeQuestionRemote(questionId: string): Promise<void> {
  const supabase = getClient();
  if (!supabase) return;
  const user = await currentUser();
  if (!user) return;
  await supabase.from('deletions').upsert({
    id: questionId,
    user_id: user.id,
    deleted_at: Date.now(),
  });
  const { error } = await supabase.from('questions').delete().eq('id', questionId);
  if (error) lastError = error.message;
}

export async function fetchRemoteQuestions(): Promise<IQuestion[]> {
  const supabase = getClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from('questions').select('id,payload');
  if (error) {
    lastError = error.message;
    throw new Error(error.message);
  }
  const rows = (data ?? []) as { id: string; payload: IQuestion }[];
  return rows.map((row) => row.payload).filter((item): item is IQuestion => Boolean(item?.id));
}

export async function fetchRemoteDeletions(): Promise<string[]> {
  const supabase = getClient();
  if (!supabase) return [];
  const { data, error } = await supabase.from('deletions').select('id');
  if (error) {
    lastError = error.message;
    return [];
  }
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

/** 只拉本地缺的图，避免每次同步都把整个图库重下一遍 */
export async function fetchRemoteImages(ids: string[]): Promise<IImageRecord[]> {
  const supabase = getClient();
  if (!supabase || ids.length === 0) return [];
  const out: IImageRecord[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const { data, error } = await supabase
      .from('images')
      .select('id,data_url,created_at')
      .in('id', chunk);
    if (error) {
      lastError = error.message;
      continue;
    }
    for (const row of (data ?? []) as { id: string; data_url: string; created_at: number }[]) {
      out.push({ id: row.id, dataUrl: row.data_url, createdAt: row.created_at });
    }
  }
  return out;
}