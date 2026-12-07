'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useHydrated } from '@/lib/use-hydrated';

// 박스 재고의 입력 시트. 휴대폰에서는 아래에서 올라오는 시트, PC에서는 가운데 창이다. 목록 위에 끼어들지 않고 따로 열려서 엄지로 닿는 아래쪽에 버튼을 둔다.
// 제목줄과 아래 고정 줄(footer)은 안 움직이고 가운데(children)만 스크롤된다. ESC·바깥 눌러 닫기, 열려 있는 동안 뒤 화면 스크롤을 막고 닫으면 포커스를 되돌린다.
export function Sheet({ title, onClose, children, footer, label }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; label?: string }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const hydrated = useHydrated(); // 서버 렌더에는 document가 없다(알림의 발주하기로 들어오면 시트가 처음부터 열려 있다). 브라우저에서만 그린다.

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [onClose]);

  if (!hydrated) return null;
  return createPortal(
    <div className="ss-backdrop" onClick={onClose}>
      <div className="ss-sheet" role="dialog" aria-modal="true" aria-label={label ?? title} onClick={(e) => e.stopPropagation()}>
        <div className="ss-head">
          <h2>{title}</h2>
          <button ref={closeRef} type="button" className="ss-close" onClick={onClose} aria-label="닫기">
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="ss-body">{children}</div>
        {footer && <div className="ss-foot">{footer}</div>}
        <style>{`
          .ss-backdrop { position: fixed; inset: 0; z-index: 80; background: rgba(15, 23, 42, 0.45); display: flex; align-items: flex-end; justify-content: center; }
          .ss-sheet { width: 100%; max-height: 92dvh; background: #fff; border-radius: 20px 20px 0 0; display: flex; flex-direction: column; box-shadow: 0 -8px 30px rgba(15, 23, 42, 0.2); }
          .ss-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.7rem 0.6rem 0.5rem 1rem; }
          .ss-head h2 { margin: 0; font-size: var(--fs-lg); font-weight: 900; }
          .ss-close { width: 44px; height: 44px; border-radius: 999px; border: 0; background: transparent; color: #475569; display: grid; place-items: center; cursor: pointer; }
          .ss-close:active { background: #f1f5f9; }
          .ss-body { padding: 0 1rem 0.8rem; overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 0.7rem; min-height: 0; }
          .ss-foot { padding: 0.7rem 1rem calc(0.8rem + env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.5rem; background: #fff; }
          @media (min-width: 769px) {
            .ss-backdrop { align-items: center; }
            .ss-sheet { max-width: 34rem; max-height: 86dvh; border-radius: 16px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.3); }
          }
        `}</style>
      </div>
    </div>,
    document.body,
  );
}
