import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cx, relDay, toDateKey, addDays } from '../util';
import { useStore } from '../store';
import { projectVars } from '../theme';
import type { Priority, Project } from '../api';

export function Dialog({ title, onClose, children, width = 460 }: { title: ReactNode; onClose: () => void; children: ReactNode; width?: number }) {
  useEsc(onClose);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="dialog" style={{ width }} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="dialog-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Sheet({ onClose, children, width = 520 }: { onClose: () => void; children: ReactNode; width?: number }) {
  useEsc(onClose);
  return (
    <div className="overlay sheet-overlay" onMouseDown={onClose}>
      <aside className="sheet" style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </aside>
    </div>
  );
}

export function useEsc(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) ref.current();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, size }: { value: T; options: Array<{ value: T; label: ReactNode }>; onChange: (v: T) => void; size?: 'sm' }) {
  return (
    <div className={cx('segmented', size)}>
      {options.map((o) => (
        <button key={o.value} type="button" className={cx(o.value === value && 'on')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function DateField({ value, onChange, kind }: { value: string | null; onChange: (v: string | null) => void; kind: 'planned' | 'deadline' }) {
  const today = toDateKey();
  const quick = kind === 'planned' ? [today, addDays(today, 1)] : [addDays(today, 1), addDays(today, 7)];
  return (
    <div className="datefield">
      <input type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />
      {quick.map((d) => (
        <button key={d} type="button" className={cx('chip', value === d && 'on')} onClick={() => onChange(d)}>
          {d === addDays(today, 7) ? '+1 week' : relDay(d)}
        </button>
      ))}
      {value && (
        <button type="button" className="chip ghost" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
    </div>
  );
}

export const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];

export function PriorityIcon({ p, size = 14 }: { p: Priority; size?: number }) {
  // Pixel signal bars
  const bars = { none: 0, low: 1, medium: 2, high: 3, urgent: 4 }[p];
  if (p === 'urgent')
    return (
      <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" className="prio urgent" aria-label="Urgent">
        <rect x="0" y="0" width="8" height="8" rx="1.5" fill="currentColor" />
        <rect x="3.5" y="1.5" width="1" height="3.5" fill="var(--surface)" />
        <rect x="3.5" y="5.8" width="1" height="1" fill="var(--surface)" />
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" className={cx('prio', p)} aria-label={p}>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={i * 3} y={6 - i * 2.5} width="2" height={2 + i * 2.5} fill="currentColor" opacity={i < bars ? 1 : 0.25} />
      ))}
    </svg>
  );
}

export function ProjectSelect({ value, onChange, allowAll }: { value: string; onChange: (id: string) => void; allowAll?: boolean }) {
  const { projects } = useStore();
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {allowAll && <option value="">All projects</option>}
      {projects
        .filter((p) => p.status !== 'archived' || p.id === value)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
    </select>
  );
}

export function ProjectChip({ project, onClick }: { project: Project | undefined; onClick?: () => void }) {
  const { dark } = useStore();
  if (!project) return null;
  return (
    <span className={cx('pchip', onClick && 'clickable')} style={projectVars(project.color, dark)} onClick={onClick}>
      <span className="pchip-dot" />
      {project.name}
    </span>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Toasts() {
  const { toasts } = useStore();
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function AutoTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(fit, [props.value]);
  // Re-fit when the width changes (window resize, a panel finishing its layout).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let w = el.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth !== w) {
        w = el.offsetWidth;
        fit();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <textarea ref={ref} rows={1} {...props} />;
}
