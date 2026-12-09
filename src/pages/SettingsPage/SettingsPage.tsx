import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';
import { Cloud, Download, Loader2, LogIn, LogOut, PlugZap, RefreshCw, Save, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { loadAiSettings, saveAiSettings, type IAiSettings } from '@/lib/settings';
import {
  backupFileName,
  buildBackup,
  downloadJsonText,
  formatBytes,
  importBackupText,
} from '@/lib/backup';
import { countAll } from '@/lib/db';
import {
  loadCloudConfig,
  saveCloudConfig,
  signInWithEmail,
  signOutCloud,
  signUpWithEmail,
  currentUser,
  type ICloudConfig,
  type ICloudUser,
} from '@/lib/cloud';
import { lastSyncAt, syncNow } from '@/lib/sync';

function fmtTime(at: number): string {
  if (!at) return '还没同步过';
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<IAiSettings>(loadAiSettings);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState<'export' | 'exportText' | 'import' | null>(null);
  const [counts, setCounts] = useState({ questions: 0, images: 0, sessions: 0 });
  const fileRef = useRef<HTMLInputElement>(null);

  const [cloudCfg, setCloudCfg] = useState<ICloudConfig>(loadCloudConfig);
  const [cloudUser, setCloudUser] = useState<ICloudUser | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState<'signin' | 'signup' | 'sync' | 'signout' | null>(null);
  const [syncedAt, setSyncedAt] = useState(lastSyncAt);

  useEffect(() => {
    let alive = true;
    countAll().then((value) => {
      if (alive) setCounts(value);
    });
    currentUser().then((user) => {
      if (alive) setCloudUser(user);
    });
    return () => {
      alive = false;
    };
  }, []);

  const patch = (part: Partial<IAiSettings>) => setSettings((prev) => ({ ...prev, ...part }));

  const save = () => {
    saveAiSettings({
      baseUrl: settings.baseUrl.trim(),
      apiKey: settings.apiKey.trim(),
      model: settings.model.trim(),
      solverModel: settings.solverModel.trim(),
    });
    toast.success('已保存识别设置');
  };

  const test = async () => {
    const baseUrl = settings.baseUrl.trim();
    const apiKey = settings.apiKey.trim();
    const model = settings.model.trim();
    if (!baseUrl || !apiKey || !model) {
      toast.error('三项都要填：接口地址、API Key、模型名');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch(baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: '只回复两个字：可以' }],
          max_tokens: 16,
        }),
      });
      if (!res.ok) {
        const detail = await res.text();
        toast.error(`连接失败（${res.status}）：${detail.slice(0, 120)}`);
        return;
      }
      const payload = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[];
      };
      const text = String(payload.choices?.[0]?.message?.content ?? '').trim();
      toast.success(`连接成功，模型回了：${text.slice(0, 20)}`);
    } catch {
      toast.error('请求没发出去：这家接口可能不允许浏览器直连（跨域被拦），也可能网络不通');
    } finally {
      setTesting(false);
    }
  };

  const refreshCounts = () => {
    countAll().then(setCounts);
  };

  const doExport = async (withImages: boolean) => {
    if (counts.questions === 0) {
      toast.error('题库还是空的，没有可导出的内容');
      return;
    }
    setBusy(withImages ? 'export' : 'exportText');
    try {
      const backup = await buildBackup(withImages);
      const text = JSON.stringify(backup);
      const size = new Blob([text]).size;
      downloadJsonText(text, backupFileName());
      toast.success(`已导出 ${backup.questions.length} 道题，约 ${formatBytes(size)}`);
    } catch {
      toast.error('导出失败，可能是图片太多导致内存不够，试试「只导出题目」');
    } finally {
      setBusy(null);
    }
  };

  const onPickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy('import');
    try {
      const text = await file.text();
      const result = await importBackupText(text);
      refreshCounts();
      toast.success(
        `合并完成：新增 ${result.addedQuestions} 道题、${result.addedImages} 张图，跳过 ${result.skippedQuestions} 道已存在的题`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入失败');
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const saveCloud = () => {
    const next = saveCloudConfig({
      url: cloudCfg.url.trim(),
      anonKey: cloudCfg.anonKey.trim(),
    });
    setCloudCfg(next);
    toast.success('已保存云端配置');
  };

  const doSignUp = async () => {
    if (!email.trim() || !password) {
      toast.error('邮箱和密码都要填');
      return;
    }
    setAuthBusy('signup');
    try {
      const msg = await signUpWithEmail(email.trim(), password);
      const user = await currentUser();
      setCloudUser(user);
      toast.success(msg);
      if (user) await doSync(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '注册失败');
    } finally {
      setAuthBusy(null);
    }
  };

  const doSignIn = async () => {
    if (!email.trim() || !password) {
      toast.error('邮箱和密码都要填');
      return;
    }
    setAuthBusy('signin');
    try {
      await signInWithEmail(email.trim(), password);
      const user = await currentUser();
      setCloudUser(user);
      toast.success('登录成功，正在对账');
      await doSync(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '登录失败');
    } finally {
      setAuthBusy(null);
    }
  };

  const doSignOut = async () => {
    setAuthBusy('signout');
    try {
      await signOutCloud();
      setCloudUser(null);
      setPassword('');
      toast.success('已退出，本地题库不受影响');
    } finally {
      setAuthBusy(null);
    }
  };

  const doSync = async (silent = false) => {
    setAuthBusy('sync');
    try {
      const result = await syncNow();
      setSyncedAt(result.at);
      refreshCounts();
      if (!silent) {
        toast.success(
          `同步完成：下行 ${result.pulled} 道、上行 ${result.pushed} 道、删除 ${result.removed} 道、补图 ${result.images} 张`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '同步失败');
    } finally {
      setAuthBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1.5">
        <h1 className="font-serif text-2xl tracking-tight text-foreground">设置</h1>
        <p className="text-[13px] text-muted-foreground">只影响错题识别，不影响已经存好的题</p>
      </header>

      <Card className="space-y-4 rounded-sm p-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] text-foreground">识别用的视觉模型</span>
          <span className="text-[11px] text-muted-foreground">
            {settings.apiKey.trim() ? '已配置，可以识别' : '未配置，只能手动录入'}
          </span>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[12px] text-muted-foreground">接口地址（OpenAI 兼容格式）</Label>
          <Input
            value={settings.baseUrl}
            onChange={(e) => patch({ baseUrl: e.target.value })}
            placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">API Key</Label>
            <Input
              type="password"
              value={settings.apiKey}
              onChange={(e) => patch({ apiKey: e.target.value })}
              placeholder="只存在这台电脑的浏览器里"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">识别模型（要能看图）</Label>
            <Input
              value={settings.model}
              onChange={(e) => patch({ model: e.target.value })}
              placeholder="qwen3.7-plus"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-[12px] text-muted-foreground">解题模型（没拍答案时用）</Label>
            <Input
              value={settings.solverModel}
              onChange={(e) => patch({ solverModel: e.target.value })}
              placeholder="deepseek-v4.1-flash"
            />
            <p className="text-[11px] text-muted-foreground">
              纯文本模型就够，走同一个接口和同一个 Key。不填就回退到上面的识别模型
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button onClick={save}>
            <Save className="size-4" strokeWidth={1.75} />
            保存
          </Button>
          <Button variant="outline" onClick={test} disabled={testing}>
            {testing ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <PlugZap className="size-4" strokeWidth={1.75} />
            )}
            {testing ? '测试中' : '测试连接'}
          </Button>
        </div>
      </Card>

      <Card className="rounded-sm p-5">
        <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">怎么填</div>
        <ul className="mt-2 space-y-1.5 text-[13px] leading-6 text-foreground">
          <li>
            默认模型 qwen3.7-plus：原生视觉模型，能直接看图，百炼免费额度里给了 100 万 tokens，够识别 150 道左右。
          </li>
          <li>
            免费额度用完后，把模型名换成 qwen3.8-flash：输入 0.8 元、输出 2.7 元每百万 tokens，每题不到一分钱，响应也更快。
          </li>
          <li>
            填好后点「测试连接」：返回成功说明地址、Key、模型名三样都通；报 404 多半是模型名写错，去百炼控制台核对可用的模型 ID。
          </li>
          <li>必须选能看图的模型。qwen-mt-lite（翻译）、gui-plus（界面操作）这类认不出题目，即使有免费额度也用不上。</li>
          <li>
            解题模型默认 deepseek-v4.1-flash：不拍答案页时，用它把答案和解析解出来。它不需要看图，但同样有 100 万免费 tokens。
          </li>
          <li>百炼和火山方舟允许浏览器直连；智谱的接口不放行跨域，直连会被拦，要用它得另配后端中转。</li>
          <li>Key 只写在当前浏览器的本地存储里，不会上传到任何地方，但不要在公用电脑上填。</li>
        </ul>
      </Card>

      <Card className="space-y-4 rounded-sm p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] text-foreground">云端同步 · 手机和电脑共用一份题库</span>
          <span className="text-[11px] text-muted-foreground">
            {cloudUser ? `已登录 ${cloudUser.email}` : '未登录，只在本机保存'}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">Project URL</Label>
            <Input
              value={cloudCfg.url}
              onChange={(e) => setCloudCfg((prev) => ({ ...prev, url: e.target.value }))}
              placeholder="https://xxxx.supabase.co"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] text-muted-foreground">anon public key</Label>
            <Input
              type="password"
              value={cloudCfg.anonKey}
              onChange={(e) => setCloudCfg((prev) => ({ ...prev, anonKey: e.target.value }))}
              placeholder="eyJhbGciOi..."
              autoComplete="off"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={saveCloud}>
            <Cloud className="size-4" strokeWidth={1.75} />
            保存云端配置
          </Button>
          {cloudUser ? (
            <>
              <Button onClick={() => void doSync()} disabled={authBusy !== null}>
                {authBusy === 'sync' ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
                ) : (
                  <RefreshCw className="size-4" strokeWidth={1.75} />
                )}
                {authBusy === 'sync' ? '同步中' : '立即同步'}
              </Button>
              <Button variant="outline" onClick={() => void doSignOut()} disabled={authBusy !== null}>
                <LogOut className="size-4" strokeWidth={1.75} />
                退出
              </Button>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                上次同步 {fmtTime(syncedAt)}
              </span>
            </>
          ) : null}
        </div>

        {!cloudUser && (
          <div className="space-y-3 border-t border-border pt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-[12px] text-muted-foreground">邮箱</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="用来登录，不是拿来发广告的"
                  autoComplete="username"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px] text-muted-foreground">密码（至少 6 位）</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="自己设一个，忘了收不回来"
                  autoComplete="current-password"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void doSignIn()} disabled={authBusy !== null}>
                {authBusy === 'signin' ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
                ) : (
                  <LogIn className="size-4" strokeWidth={1.75} />
                )}
                登录
              </Button>
              <Button variant="outline" onClick={() => void doSignUp()} disabled={authBusy !== null}>
                注册新账号
              </Button>
            </div>
            <p className="text-[11px] leading-5 text-muted-foreground">
              第一次用点「注册新账号」，Supabase 会往邮箱发一封确认信，点开里面的链接再回来登录。
            </p>
          </div>
        )}

        <p className="text-[12px] leading-6 text-muted-foreground">
          登录后，题目和图片会存一份在云端。手机拍完电脑打开就有，电脑改完手机也能看到；两边一起改同一道题时，以最后改的那次为准。删除也会同步，不会在另一台设备上复活。断网时照常能做题，联网后再点同步即可。
        </p>
      </Card>

      <Card className="space-y-3.5 rounded-sm p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[13px] text-foreground">数据备份</span>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {counts.questions} 道题 · {counts.images} 张图 · {counts.sessions} 次练习
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => doExport(true)} disabled={busy !== null}>
            {busy === 'export' ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Download className="size-4" strokeWidth={1.75} />
            )}
            导出完整备份
          </Button>
          <Button variant="outline" onClick={() => doExport(false)} disabled={busy !== null}>
            {busy === 'exportText' ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Download className="size-4" strokeWidth={1.75} />
            )}
            只导出题目
          </Button>
          <Button
            variant="outline"
            onClick={() => fileRef.current?.click()}
            disabled={busy !== null}
          >
            {busy === 'import' ? (
              <Loader2 className="size-4 animate-spin" strokeWidth={1.75} />
            ) : (
              <Upload className="size-4" strokeWidth={1.75} />
            )}
            导入备份
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={onPickFile}
          />
        </div>

        <p className="text-[12px] leading-6 text-muted-foreground">
          完整备份把题干、答案、解析、掌握状态和原图一起打成一个 JSON 文件，放在网盘或 U 盘里就是你的题库。换电脑、重装系统、清浏览器数据后导入这个文件即可恢复；同 id 的题不会被覆盖，重复导入也安全。题目多时文件会到几十兆，属正常现象。
        </p>
      </Card>

      <Card className="rounded-sm p-5">
        <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">数据在哪</div>
        <p className="mt-2 text-[13px] leading-6 text-foreground">
          题目、答案和图片先存在当前浏览器的 IndexedDB 里，断网也能用。上面配好云端并登录后，会再同步一份到你的 Supabase 项目，
          手机和电脑就能共用同一份题库。没配云端时，换设备、换浏览器、清浏览器数据都会看不到，请定期导出备份。
        </p>
        <p className="mt-2 text-[12px] leading-6 text-muted-foreground">
          Supabase 免费额度是 500MB 数据库加 1GB 文件空间，一道题连图大约 300KB，够放几千道。超出前它只会暂停访问，不会自动扣费。
        </p>
      </Card>
    </div>
  );
}
