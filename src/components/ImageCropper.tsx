import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Crop as CropIcon, ImageIcon, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** 裁剪框用原图像素坐标表示，和屏幕缩放无关 */
interface IRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ICropperProps {
  src: string;
  /** 队列里还剩几张，用来提示用户 */
  pending?: number;
  onCancel: () => void;
  onUseOriginal: () => void;
  onCropped: (dataUrl: string) => void;
}

const HANDLES: { dir: string; className: string }[] = [
  { dir: 'nw', className: '-left-2.5 -top-2.5 cursor-nwse-resize' },
  { dir: 'n', className: 'left-1/2 -top-2.5 -translate-x-1/2 cursor-ns-resize' },
  { dir: 'ne', className: '-right-2.5 -top-2.5 cursor-nesw-resize' },
  { dir: 'e', className: '-right-2.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
  { dir: 'se', className: '-right-2.5 -bottom-2.5 cursor-nwse-resize' },
  { dir: 's', className: 'bottom-[-0.625rem] left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { dir: 'sw', className: '-left-2.5 -bottom-2.5 cursor-nesw-resize' },
  { dir: 'w', className: '-left-2.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
];

const MIN_SIZE = 24;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * 拍照 / 选图之后先截取，只把题目那一块交给识别。
 * 全屏浮层：拖框移动、八个把手调大小，拖动时右上角有放大镜，
 * 手机上手指挡住的地方也能对准。
 */
export default function ImageCropper({
  src,
  pending = 0,
  onCancel,
  onUseOriginal,
  onCropped,
}: ICropperProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);

  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [scale, setScale] = useState(1);
  const [crop, setCrop] = useState<IRect>({ x: 0, y: 0, w: 0, h: 0 });
  const [loupe, setLoupe] = useState<{ x: number; y: number } | null>(null);
  const [working, setWorking] = useState(false);

  const drag = useRef<{
    mode: 'move' | 'resize';
    dir: string;
    startX: number;
    startY: number;
    rect: IRect;
  } | null>(null);

  /** 按容器大小算出显示缩放比，图片完整铺进去 */
  const fit = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || !natural.w || !natural.h) return;
    const padding = 16;
    const availW = stage.clientWidth - padding * 2;
    const availH = stage.clientHeight - padding * 2;
    if (availW <= 0 || availH <= 0) return;
    setScale(Math.min(availW / natural.w, availH / natural.h, 4));
  }, [natural.w, natural.h]);

  useEffect(() => {
    fit();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(stage);
    return () => observer.disconnect();
  }, [fit]);

  const handleLoad = () => {
    const el = imgRef.current;
    if (!el) return;
    setNatural({ w: el.naturalWidth, h: el.naturalHeight });
    setCrop({ x: 0, y: 0, w: el.naturalWidth, h: el.naturalHeight });
  };

  /** 放大镜：把手指附近一小块原图放大画在右上角 */
  const drawLoupe = useCallback(
    (nx: number, ny: number) => {
      const canvas = loupeRef.current;
      const el = imgRef.current;
      if (!canvas || !el || !natural.w) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const size = 110;
      const srcSize = 46;
      canvas.width = size;
      canvas.height = size;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(
        el,
        clamp(nx - srcSize / 2, 0, Math.max(0, natural.w - srcSize)),
        clamp(ny - srcSize / 2, 0, Math.max(0, natural.h - srcSize)),
        srcSize,
        srcSize,
        0,
        0,
        size,
        size,
      );
      // 定位十字
      ctx.strokeStyle = 'rgba(174,62,45,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(size / 2, 0);
      ctx.lineTo(size / 2, size);
      ctx.moveTo(0, size / 2);
      ctx.lineTo(size, size / 2);
      ctx.stroke();
    },
    [natural.w, natural.h],
  );

  const begin = (event: React.PointerEvent, mode: 'move' | 'resize', dir: string) => {
    event.preventDefault();
    event.stopPropagation();
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    drag.current = {
      mode,
      dir,
      startX: event.clientX,
      startY: event.clientY,
      rect: { ...crop },
    };
  };

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const state = drag.current;
      if (!state || !scale) return;
      const dx = (event.clientX - state.startX) / scale;
      const dy = (event.clientY - state.startY) / scale;
      const base = state.rect;

      if (state.mode === 'move') {
        setCrop({
          x: clamp(base.x + dx, 0, Math.max(0, natural.w - base.w)),
          y: clamp(base.y + dy, 0, Math.max(0, natural.h - base.h)),
          w: base.w,
          h: base.h,
        });
      } else {
        let x0 = base.x;
        let y0 = base.y;
        let x1 = base.x + base.w;
        let y1 = base.y + base.h;
        if (state.dir.includes('w')) x0 = clamp(base.x + dx, 0, x1 - MIN_SIZE);
        if (state.dir.includes('e')) x1 = clamp(base.x + base.w + dx, x0 + MIN_SIZE, natural.w);
        if (state.dir.includes('n')) y0 = clamp(base.y + dy, 0, y1 - MIN_SIZE);
        if (state.dir.includes('s')) y1 = clamp(base.y + base.h + dy, y0 + MIN_SIZE, natural.h);
        setCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }

      const stage = stageRef.current;
      if (stage) {
        const box = stage.getBoundingClientRect();
        const nx = clamp((event.clientX - box.left) / scale, 0, natural.w);
        const ny = clamp((event.clientY - box.top) / scale, 0, natural.h);
        setLoupe({ x: event.clientX, y: event.clientY });
        drawLoupe(nx, ny);
      }
    };

    const up = () => {
      drag.current = null;
      setLoupe(null);
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [scale, natural.w, natural.h, drawLoupe]);

  const cropToDataUrl = async (rect: IRect): Promise<string | null> => {
    const el = imgRef.current;
    if (!el) return null;
    const maxEdge = 1600;
    const outScale = Math.min(1, maxEdge / Math.max(rect.w, rect.h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(rect.w * outScale));
    canvas.height = Math.max(1, Math.round(rect.h * outScale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(el, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  };

  const handleConfirm = async () => {
    if (!natural.w || !natural.h) {
      onUseOriginal();
      return;
    }
    // 没动过框就当原图，避免白白重编码一次掉画质
    const untouched =
      crop.x <= 1 && crop.y <= 1 && crop.w >= natural.w - 2 && crop.h >= natural.h - 2;
    if (untouched) {
      onUseOriginal();
      return;
    }
    setWorking(true);
    try {
      const result = await cropToDataUrl(crop);
      if (result) onCropped(result);
      else onUseOriginal();
    } finally {
      setWorking(false);
    }
  };

  const displayW = natural.w * scale;
  const displayH = natural.h * scale;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#1C211E]">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 text-[#F4F4EE]">
        <div className="min-w-0">
          <p className="font-serif text-[15px] leading-tight">截取题目</p>
          <p className="mt-1 text-[11px] leading-4 text-[#F4F4EE]/60">
            拖动边框只留题目那几行，识别更准也更省额度
            {pending > 0 ? `，还有 ${pending} 张待处理` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="grid size-9 shrink-0 place-items-center rounded-sm border border-[#F4F4EE]/25 text-[#F4F4EE]"
          aria-label="放弃这张图片"
        >
          <X className="size-4" />
        </button>
      </div>

      <div ref={stageRef} className="relative min-h-0 flex-1 select-none overflow-hidden">
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div
            className="relative"
            style={{ width: displayW || 1, height: displayH || 1 }}
          >
            <img
              ref={imgRef}
              src={src}
              alt="待截取的题目照片"
              onLoad={handleLoad}
              draggable={false}
              className="block h-full w-full select-none opacity-95"
            />

            {/* 四块遮罩围出裁剪区，中间留亮 */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div
                className="absolute left-0 right-0 top-0 bg-black/55"
                style={{ height: crop.y * scale }}
              />
              <div
                className="absolute bottom-0 left-0 right-0 bg-black/55"
                style={{ height: Math.max(0, (natural.h - crop.y - crop.h) * scale) }}
              />
              <div
                className="absolute left-0 bg-black/55"
                style={{ top: crop.y * scale, height: crop.h * scale, width: crop.x * scale }}
              />
              <div
                className="absolute right-0 bg-black/55"
                style={{
                  top: crop.y * scale,
                  height: crop.h * scale,
                  width: Math.max(0, (natural.w - crop.x - crop.w) * scale),
                }}
              />
            </div>

            {/* 裁剪框本体 */}
            <div
              className="pointer-events-auto absolute touch-none border border-[#F4F4EE]"
              data-crop={`${Math.round(crop.x)},${Math.round(crop.y)},${Math.round(crop.w)},${Math.round(crop.h)}`}
              style={{
                left: crop.x * scale,
                top: crop.y * scale,
                width: crop.w * scale,
                height: crop.h * scale,
              }}
              onPointerDown={(event) => begin(event, 'move', 'move')}
            >
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute left-1/3 top-0 h-full w-px bg-white/25" />
                <div className="absolute left-2/3 top-0 h-full w-px bg-white/25" />
                <div className="absolute top-1/3 left-0 h-px w-full bg-white/25" />
                <div className="absolute top-2/3 left-0 h-px w-full bg-white/25" />
              </div>
              {HANDLES.map((handle) => (
                <div
                  key={handle.dir}
                  onPointerDown={(event) => begin(event, 'resize', handle.dir)}
                  className={`pointer-events-auto absolute size-5 touch-none rounded-full border-2 border-[#AE3E2D] bg-[#F4F4EE] ${handle.className}`}
                />
              ))}
            </div>
          </div>
        </div>

        {loupe && (
          <canvas
            ref={loupeRef}
            className="pointer-events-none absolute right-3 top-3 size-[110px] rounded-sm border border-[#F4F4EE]/60"
          />
        )}
      </div>

      <div className="space-y-3 px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
        <p className="text-center text-[11px] text-[#F4F4EE]/55">
          {natural.w > 0
            ? `截取区域 ${Math.round(crop.w)} × ${Math.round(crop.h)} 像素 / 原图 ${natural.w} × ${natural.h}`
            : '正在读取图片…'}
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-10 flex-1 border-[#F4F4EE]/30 bg-transparent text-[#F4F4EE] hover:bg-[#F4F4EE]/10 hover:text-[#F4F4EE]"
            onClick={onCancel}
          >
            不要这张
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 flex-1 border-[#F4F4EE]/30 bg-transparent text-[#F4F4EE] hover:bg-[#F4F4EE]/10 hover:text-[#F4F4EE]"
            onClick={onUseOriginal}
            disabled={working}
          >
            <ImageIcon className="size-4" strokeWidth={1.75} />
            用整张
          </Button>
          <Button type="button" className="h-10 flex-[1.3]" onClick={handleConfirm} disabled={working}>
            <Check className="size-4" strokeWidth={2} />
            {working ? '处理中' : '确认截取'}
          </Button>
        </div>
        <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#F4F4EE]/40">
          <CropIcon className="size-3" strokeWidth={1.75} />
          只拍题干也够，答案可以让 AI 先解
        </p>
      </div>
    </div>
  );
}