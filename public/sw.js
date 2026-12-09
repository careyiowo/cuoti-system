/**
 * 离线缓存。手机上装到桌面之后，断网也能打开题库继续做题。
 * 策略：
 *   - 页面导航（navigate）走网络优先，失败才回缓存，保证更新能及时拿到
 *   - 静态资源（JS/CSS/图标）走缓存优先 + 后台静默更新
 *   - 跨域请求（Supabase、百炼、字体 CDN）一律不拦，避免干扰同步
 */
const CACHE = 'cuoti-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('cuoti-') && k !== CACHE).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(CACHE);
          void cache.put(req, fresh.clone());
          return fresh;
        } catch {
          const cache = await caches.open(CACHE);
          const hit = (await cache.match(req)) || (await cache.match(self.registration.scope));
          return hit || Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) {
        fetch(req)
          .then((res) => {
            if (res && res.ok) void cache.put(req, res.clone());
          })
          .catch(() => {});
        return hit;
      }
      try {
        const res = await fetch(req);
        if (res && res.ok) void cache.put(req, res.clone());
        return res;
      } catch {
        return Response.error();
      }
    })(),
  );
});