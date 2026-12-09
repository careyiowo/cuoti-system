import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from 'react-error-boundary';
import { ErrorFallback } from '@/components/ErrorFallback';
import App from './app';
import 'katex/dist/katex.min.css';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.MIAODA_CLIENT_BASE_PATH || '/'}>
      <ErrorBoundary FallbackComponent={ErrorFallback}>
        <App />
      </ErrorBoundary>
    </BrowserRouter>
  </StrictMode>,
);

// 注册离线缓存：只在正式构建里做，开发时开着缓存会看不到改动。
// 打进 APK 时页面由 WebView 自己从 assets 提供，资源本来就在本地，
// 再挂一层 service worker 反而会让请求走不通，所以跳过。
const insideApk = window.location.hostname === 'appassets.androidplatform.net';
if (import.meta.env.PROD && !insideApk && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    navigator.serviceWorker.register(swUrl).catch(() => {
      // 拿不到 HTTPS 或浏览器不支持时静默失败，不影响正常使用
    });
  });
}
