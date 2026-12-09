-- 错题本 · Supabase 建表脚本
-- 用法：Supabase 控制台 → 左侧 SQL Editor → New query → 整段粘贴 → Run
-- 只需跑一次。重复跑也安全（都是 if not exists / drop policy if exists）。

-- 1. 题目表：整道题存成 jsonb，字段结构以后改也不用动数据库
create table if not exists public.questions (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. 图片表：base64 原图直接存在库里，前端不用改加载方式
create table if not exists public.images (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data_url text not null,
  created_at bigint not null default 0
);

-- 3. 删除墓碑：删掉的题留个记号，否则另一台设备同步时会把题推回来
create table if not exists public.deletions (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  deleted_at bigint not null default 0
);

-- 4. 打开行级权限：每个人只能读写自己的数据
alter table public.questions enable row level security;
alter table public.images enable row level security;
alter table public.deletions enable row level security;

drop policy if exists "own questions" on public.questions;
create policy "own questions" on public.questions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own images" on public.images;
create policy "own images" on public.images
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own deletions" on public.deletions;
create policy "own deletions" on public.deletions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. 常用索引
create index if not exists questions_user_updated on public.questions (user_id, updated_at desc);
create index if not exists images_user on public.images (user_id);