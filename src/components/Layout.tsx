import { Link, NavLink, Outlet } from 'react-router-dom';
import { Toaster } from 'sonner';
import { BookOpen, CirclePlus, PencilRuler, Settings2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const NAV = [
  { path: '/', label: '题库', full: '题库', icon: BookOpen },
  { path: '/upload', label: '收集', full: '收集错题', icon: CirclePlus },
  { path: '/practice', label: '练习', full: '开始练习', icon: PencilRuler },
  { path: '/settings', label: '设置', full: '设置', icon: Settings2 },
];

export const Layout = () => {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-12 w-full max-w-6xl items-center gap-3 px-4 sm:h-14 sm:gap-7">
          <Link to="/" className="flex shrink-0 items-baseline gap-2">
            <span className="font-serif text-[17px] leading-none tracking-tight text-foreground sm:text-lg">
              错题本
            </span>
            <span className="hidden text-[10px] font-medium uppercase tracking-[0.22em] text-muted-foreground sm:inline">
              KAOYAN
            </span>
          </Link>

          {/* 桌面端：顶部横向导航 */}
          <nav className="hidden min-w-0 flex-1 items-center gap-0.5 overflow-x-auto sm:flex">
            {NAV.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex shrink-0 items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-[13px] transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                <item.icon className="size-3.5" strokeWidth={1.75} />
                <span>{item.full}</span>
              </NavLink>
            ))}
          </nav>

          {/* 手机端导航交给底部标签栏，顶部不重复放东西 */}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-3 pb-[calc(4.75rem+env(safe-area-inset-bottom))] pt-4 sm:px-4 sm:pb-8 sm:pt-8">
        <Outlet />
      </main>

      <footer className="hidden border-t border-border py-5 sm:block">
        <div className="mx-auto max-w-6xl px-4 text-[11px] leading-5 text-muted-foreground">
          数据默认存在本机浏览器；在设置页配置云端并登录后，手机和电脑共用同一份题库
        </div>
      </footer>

      {/* 手机端底部标签栏：图标 + 文字，刘海屏自动留出安全区 */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4">
          {NAV.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] transition-colors active:bg-muted/60',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'absolute top-0 h-[2px] w-7 rounded-full transition-opacity',
                      isActive ? 'bg-primary opacity-100' : 'opacity-0',
                    )}
                  />
                  <item.icon
                    className="size-[19px]"
                    strokeWidth={isActive ? 2.1 : 1.7}
                  />
                  <span className={cn(isActive && 'font-medium')}>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <Toaster position="top-center" />
    </div>
  );
};