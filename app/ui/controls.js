// Knobs, faders, number fields, menus. Every control works by mouse, touch, wheel and keyboard.
import { html, useRef, useState, useEffect, useLayoutEffect } from '../vendor/preact-htm.js';
import { S, set, use } from '../store.js';
import { Icon } from './icons.js';
import { toNorm, fromNorm, formatValue, coerceTo } from '../../src/core/devices.js';

export const cx = (...a) => a.filter(Boolean).join(' ');

/** Pointer drag with capture. move(dx, dy, event) gets totals from the start. */
export function drag(e, move, up) {
  if (e.button) return;
  e.preventDefault();
  const el = e.currentTarget;
  const x = e.clientX;
  const y = e.clientY;
  el.setPointerCapture?.(e.pointerId);
  const mv = (v) => move?.(v.clientX - x, v.clientY - y, v);
  const end = (v) => {
    el.removeEventListener('pointermove', mv);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    up?.(v);
  };
  el.addEventListener('pointermove', mv);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

const arc = (c, r, a0, a1) => {
  const p = (a) => [c + r * Math.sin(a), c - r * Math.cos(a)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
const SWEEP = 2.36;

/** Value editing shared by knobs, number fields and sliders. */
function useValue({ spec, value, onChange, px = 150, horizontal }) {
  const st = useRef();
  const v = value ?? spec.def;
  const put = (x) => {
    const n = coerceTo(spec, x);
    if (n !== v) onChange(n);
  };
  return {
    v,
    norm: Math.min(1, Math.max(0, toNorm(spec, v))),
    on: {
      onPointerDown(e) {
        if (e.altKey) {
          put(spec.def);
          return;
        }
        st.current = toNorm(spec, v);
        let last = 0;
        let acc = st.current;
        e.currentTarget.focus?.({ preventScroll: true });
        document.body.classList.add(horizontal ? 'drag-x' : 'drag-y');
        drag(
          e,
          (dx, dy, ev) => {
            const d = horizontal ? dx : -dy;
            acc += ((d - last) / px) * (ev.shiftKey ? 0.15 : 1);
            last = d;
            acc = Math.min(1.02, Math.max(-0.02, acc));
            let n = fromNorm(spec, acc);
            // settle on the middle of two-sided controls
            if (spec.min < 0 && spec.max > 0 && !spec.step && !ev.shiftKey && Math.abs(toNorm(spec, 0) - acc) < 0.012) n = 0;
            onChange(coerceTo(spec, n));
          },
          () => document.body.classList.remove('drag-x', 'drag-y'),
        );
      },
      onDblClick: () => put(spec.def),
      onWheel(e) {
        e.preventDefault();
        const s = Math.sign(e.deltaX || e.deltaY) * (e.shiftKey ? 0.004 : 0.02);
        put(spec.step ? v - Math.sign(e.deltaX || e.deltaY) * spec.step : fromNorm(spec, toNorm(spec, v) - s));
      },
      onKeyDown(e) {
        const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 8, PageDown: -8 }[e.key];
        if (k) {
          e.preventDefault();
          e.stopPropagation();
          put(spec.step ? v + k * spec.step : fromNorm(spec, toNorm(spec, v) + k * (e.shiftKey ? 0.004 : 0.02)));
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          put(spec.def);
        }
      },
    },
  };
}

export function Knob({ spec, value, onChange, size = 30, label, show = true, tip, cls }) {
  const { v, norm, on } = useValue({ spec, value, onChange });
  const c = size / 2;
  const r = c - 1.5;
  const a = -SWEEP + 2 * SWEEP * norm;
  const two = spec.min < 0 && spec.max > 0;
  const zero = two ? -SWEEP + 2 * SWEEP * toNorm(spec, 0) : -SWEEP;
  const text = formatValue(spec, v);
  const name = label ?? spec.label;
  return html`<div class=${cx('knob', cls, !show && 'bare')} data-tip=${tip ?? (show ? spec.desc : `${name}: ${text}`)}>
    ${show && html`<span class="k-l">${name}</span>`}
    <svg width=${size} height=${size} tabindex="0" role="slider" aria-label=${name} aria-valuemin=${spec.min} aria-valuemax=${spec.max} aria-valuenow=${v} aria-valuetext=${text} ...${on}>
      <path class="k-t" d=${arc(c, r, -SWEEP, SWEEP)} />
      ${Math.abs(a - zero) > 0.02 && html`<path class="k-v" d=${arc(c, r, Math.min(a, zero), Math.max(a, zero))} />`}
      <circle class="k-d" cx=${c} cy=${c} r=${r - 3} />
      <line class="k-p" x1=${c + Math.sin(a) * (r - 3) * 0.3} y1=${c - Math.cos(a) * (r - 3) * 0.3} x2=${c + Math.sin(a) * (r - 3.6)} y2=${c - Math.cos(a) * (r - 3.6)} />
    </svg>
    ${show && html`<span class="k-n">${text}</span>`}
  </div>`;
}

/** A number you can drag, scroll, or double-click to type. */
export function Num({ spec, value, onChange, cls, fmt, tip, px = 160 }) {
  const [typing, type] = useState(false);
  const { v, on } = useValue({ spec, value, onChange, px });
  const ref = useRef();
  useEffect(() => {
    if (typing) {
      ref.current.focus();
      ref.current.select();
    }
  }, [typing]);
  const text = fmt ? fmt(v) : formatValue(spec, v);
  if (typing) {
    const done = (keep) => {
      const raw = ref.current?.value ?? '';
      type(false);
      if (!keep) return;
      const m = /-?[\d.]+/.exec(raw.replace(',', '.'));
      if (!m) return;
      let n = +m[0];
      if (/k/i.test(raw)) n *= 1000;
      if (spec.unit === '%') n /= 100;
      if (spec.unit === 's' && /ms/i.test(raw)) n /= 1000;
      onChange(coerceTo(spec, n));
    };
    return html`<input ref=${ref} class=${cx('num', 'typing', cls)} value=${text.replace(/[^\d.\-+k]/g, '')} onBlur=${() => done(true)} onKeyDown=${(e) => {
      e.stopPropagation();
      if (e.key === 'Enter') done(true);
      if (e.key === 'Escape') done(false);
    }} />`;
  }
  return html`<span class=${cx('num', cls)} tabindex="0" role="spinbutton" aria-label=${spec.label} aria-valuenow=${v} aria-valuetext=${text} data-tip=${tip} ...${on} onDblClick=${() => type(true)}>${text}</span>`;
}

/** Horizontal slider. */
export function Slider({ spec, value, onChange, cls, tip, width = 72 }) {
  const { norm, v, on } = useValue({ spec, value, onChange, px: width, horizontal: true });
  return html`<div class=${cx('slider', cls)} style=${{ width: width + 'px' }} tabindex="0" role="slider" aria-label=${spec.label} aria-valuenow=${v} aria-valuemin=${spec.min} aria-valuemax=${spec.max} aria-valuetext=${formatValue(spec, v)} data-tip=${tip ?? `${spec.label}: ${formatValue(spec, v)}`} ...${on}><i style=${{ width: norm * 100 + '%' }} /><b style=${{ left: norm * 100 + '%' }} /></div>`;
}

// ---------------------------------------------------------------- faders
const LAW = [[0, -90], [0.03, -60], [0.13, -40], [0.24, -30], [0.38, -20], [0.58, -10], [0.8, 0], [1, 6]];
export function posToDb(p) {
  if (p <= 0.005) return -90;
  for (let i = 1; i < LAW.length; i++) if (p <= LAW[i][0]) return LAW[i - 1][1] + ((p - LAW[i - 1][0]) / (LAW[i][0] - LAW[i - 1][0])) * (LAW[i][1] - LAW[i - 1][1]);
  return 6;
}
export function dbToPos(d) {
  if (d <= -89) return 0;
  for (let i = 1; i < LAW.length; i++) if (d <= LAW[i][1]) return LAW[i - 1][0] + ((d - LAW[i - 1][1]) / (LAW[i][1] - LAW[i - 1][1])) * (LAW[i][0] - LAW[i - 1][0]);
  return 1;
}
const VOL = { label: 'Volume', min: -90, max: 6, def: 0, unit: 'dB' };
export const volText = (v) => (v <= -89 ? '-∞' : v.toFixed(1));

export function Fader({ value, onChange, label }) {
  const ref = useRef();
  const p = dbToPos(value);
  const put = (n) => onChange(Math.round(Math.min(6, Math.max(-90, n)) * 10) / 10);
  return html`<div class="fader" ref=${ref} tabindex="0" role="slider" aria-label=${label || 'Volume'} aria-orientation="vertical" aria-valuemin="-90" aria-valuemax="6" aria-valuenow=${value} aria-valuetext=${volText(value) + ' dB'}
    onPointerDown=${(e) => {
      if (e.altKey) {
        put(0);
        return;
      }
      const h = ref.current.clientHeight - 16;
      const cap = e.target.closest('b');
      let at = p;
      if (!cap) {
        const r = ref.current.getBoundingClientRect();
        at = Math.min(1, Math.max(0, 1 - (e.clientY - r.top - 8) / h));
        put(posToDb(at));
      }
      let last = 0;
      e.currentTarget.focus({ preventScroll: true });
      drag(e, (_, dy, ev) => {
        at = Math.min(1, Math.max(0, at - ((dy - last) / h) * (ev.shiftKey ? 0.15 : 1)));
        last = dy;
        const d = posToDb(at);
        put(!ev.shiftKey && Math.abs(d) < 0.35 ? 0 : d);
      });
    }}
    onDblClick=${() => put(0)}
    onWheel=${(e) => {
      e.preventDefault();
      put(posToDb(Math.min(1, Math.max(0, p - Math.sign(e.deltaY) * (e.shiftKey ? 0.002 : 0.012)))));
    }}
    onKeyDown=${(e) => {
      const k = { ArrowUp: 0.5, ArrowDown: -0.5, PageUp: 3, PageDown: -3 }[e.key];
      if (k) {
        e.preventDefault();
        e.stopPropagation();
        put(value + k);
      }
    }}><i /><b style=${{ bottom: `calc(${p} * (100% - 16px))` }}><s /></b></div>`;
}
export { VOL };

// ---------------------------------------------------------------- buttons
export const Btn = ({ icon, on, onClick, tip, cls, children, disabled, label, ...rest }) =>
  html`<button type="button" class=${cx('btn', cls, on && 'on', !children && 'sq')} aria-pressed=${on === undefined ? undefined : !!on} aria-label=${label || (!children && typeof tip === 'string' ? tip.split('|')[0] : undefined)} data-tip=${tip} disabled=${disabled} onClick=${onClick} ...${rest}>${icon && html`<${Icon} name=${icon} />`}${children}</button>`;

export function Select({ value, options, onChange, cls, tip, label, format = String, align }) {
  const ref = useRef();
  const cur = options.find((o) => (o && typeof o === 'object' ? o.value : o) === value);
  const text = cur && typeof cur === 'object' ? cur.label : format(value);
  const open = () => {
    const r = ref.current.getBoundingClientRect();
    menu(
      { x: align === 'right' ? r.right : r.left, y: r.bottom + 2, right: align === 'right', w: r.width, el: ref.current },
      options.map((o) => (o && typeof o === 'object' ? (o.head ? o : { label: o.label, checked: o.value === value, note: o.note, run: () => onChange(o.value) }) : { label: format(o), checked: o === value, run: () => onChange(o) })),
    );
  };
  return html`<button type="button" ref=${ref} class=${cx('select', cls)} aria-haspopup="listbox" aria-label=${label} data-tip=${tip} onClick=${open} onKeyDown=${(e) => {
    const k = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!k || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    const vals = options.filter((o) => !o?.head).map((o) => (o && typeof o === 'object' ? o.value : o));
    const n = vals[Math.min(vals.length - 1, Math.max(0, vals.indexOf(value) + k))];
    if (n !== undefined) onChange(n);
  }}><span>${text}</span><${Icon} name="updown" size="12" /></button>`;
}

/** Text that turns into a field on double-click. */
export function Rename({ value, onChange, cls, tip }) {
  const [on, go] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (on) {
      ref.current.focus();
      ref.current.select();
    }
  }, [on]);
  if (!on) return html`<span class=${cx('rename', cls)} data-tip=${tip} title=${tip ? undefined : value} onDblClick=${(e) => (e.stopPropagation(), go(true))}>${value}</span>`;
  const done = (k) => {
    const v = ref.current?.value.trim();
    go(false);
    if (k && v && v !== value) onChange(v);
  };
  return html`<input class=${cx('rename', 'typing', cls)} ref=${ref} value=${value} maxlength="60" onPointerDown=${(e) => e.stopPropagation()} onBlur=${() => done(true)} onKeyDown=${(e) => {
    e.stopPropagation();
    if (e.key === 'Enter') done(true);
    if (e.key === 'Escape') done(false);
  }} />`;
}

// ---------------------------------------------------------------- menus
/** Items: {label, run, icon, key, checked, danger, disabled, note} | {head} | '-' */
export function menu(at, items) {
  set({ menu: { ...at, items: items.filter(Boolean) } });
}
export const menuAt = (e, items) => {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  menu({ x: r.left, y: r.bottom + 2, el }, items);
};
export const menuHere = (e, items) => {
  e.preventDefault();
  e.stopPropagation();
  menu({ x: e.clientX, y: e.clientY }, items);
};
export function MenuHost() {
  const m = use((s) => s.menu);
  const ref = useRef();
  const [hi, setHi] = useState(-1);
  useLayoutEffect(() => {
    if (!m) return;
    const el = ref.current;
    const r = el.getBoundingClientRect();
    let x = m.right ? m.x - r.width : m.x;
    let y = m.y;
    if (x + r.width > innerWidth - 6) x = innerWidth - r.width - 6;
    if (y + r.height > innerHeight - 6) y = m.el ? Math.max(6, m.el.getBoundingClientRect().top - r.height - 2) : Math.max(6, innerHeight - r.height - 6);
    el.style.left = Math.max(6, x) + 'px';
    el.style.top = y + 'px';
    el.style.visibility = 'visible';
    const c = m.items.findIndex((i) => i.checked);
    setHi(c);
    el.querySelector('.checked')?.scrollIntoView({ block: 'nearest' });
    el.focus({ preventScroll: true });
  }, [m]);
  if (!m) return null;
  const close = (back) => {
    set({ menu: null });
    if (back) m.el?.focus?.({ preventScroll: true });
  };
  const pick = (i) => {
    const it = m.items[i];
    if (!it || it === '-' || it.head || it.disabled) return;
    close(true);
    it.run?.();
  };
  const step = (d) => {
    let i = hi;
    for (let k = 0; k < m.items.length; k++) {
      i = (i + d + m.items.length) % m.items.length;
      const it = m.items[i];
      if (it !== '-' && !it.head && !it.disabled) break;
    }
    setHi(i);
    ref.current.children[i]?.scrollIntoView({ block: 'nearest' });
  };
  return html`<div class="menu-back" onPointerDown=${() => close()} onContextMenu=${(e) => (e.preventDefault(), close())}></div>
    <div class="menu" role="menu" tabindex="-1" ref=${ref} style=${{ minWidth: (m.w || 0) + 'px' }} onKeyDown=${(e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || e.key === 'Tab') (e.preventDefault(), close(true));
      else if (e.key === 'ArrowDown') (e.preventDefault(), step(1));
      else if (e.key === 'ArrowUp') (e.preventDefault(), step(-1));
      else if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), pick(hi));
      else if (e.key.length === 1) {
        const i = m.items.findIndex((it, k) => k > hi && it.label?.toLowerCase().startsWith(e.key.toLowerCase()));
        const j = i < 0 ? m.items.findIndex((it) => it.label?.toLowerCase().startsWith(e.key.toLowerCase())) : i;
        if (j >= 0) setHi(j);
      }
    }}>${m.items.map((it, i) =>
      it === '-' ? html`<hr key=${i} />` : it.head ? html`<div key=${i} class="m-head">${it.head}</div>` : html`<div key=${i} role="menuitem" aria-disabled=${it.disabled ? 'true' : undefined} class=${cx('m-i', i === hi && 'hi', it.checked && 'checked', it.danger && 'danger', it.disabled && 'off')} onPointerMove=${() => hi !== i && setHi(i)} onClick=${() => pick(i)}>
        <span class="m-c">${it.checked ? '✓' : it.icon ? html`<${Icon} name=${it.icon} size="14" />` : it.color ? html`<i class="dot" style=${{ background: it.color }} />` : ''}</span><span class="m-t">${it.label}</span>${it.note && html`<span class="m-n">${it.note}</span>`}${it.key && html`<kbd>${it.key}</kbd>`}
      </div>`)}</div>`;
}

/** One tooltip for the whole window, fed by data-tip="What it does|Key". */
export function TipHost() {
  const [t, setT] = useState(null);
  useEffect(() => {
    let timer = 0;
    let cur = null;
    let warm = 0;
    const over = (e) => {
      if (e.pointerType === 'touch') return;
      const el = e.target.closest?.('[data-tip]');
      if (el === cur) return;
      cur = el;
      clearTimeout(timer);
      setT(null);
      if (!el || !el.dataset.tip) return;
      timer = setTimeout(() => {
        if (!el.isConnected || S.menu) return;
        const r = el.getBoundingClientRect();
        warm = performance.now();
        const [text, key] = el.dataset.tip.split('|');
        setT({ text, key, x: r.left + r.width / 2, y: r.bottom + 7, top: r.top - 7 });
      }, performance.now() - warm < 900 ? 90 : 520);
    };
    const hide = () => {
      clearTimeout(timer);
      setT(null);
    };
    addEventListener('pointerover', over);
    addEventListener('pointerdown', hide, true);
    addEventListener('keydown', hide, true);
    addEventListener('wheel', hide, { passive: true, capture: true });
    return () => {
      removeEventListener('pointerover', over);
      removeEventListener('pointerdown', hide, true);
      removeEventListener('keydown', hide, true);
      removeEventListener('wheel', hide, true);
    };
  }, []);
  const ref = useRef();
  useLayoutEffect(() => {
    if (!t) return;
    const r = ref.current.getBoundingClientRect();
    ref.current.style.left = Math.min(innerWidth - r.width - 6, Math.max(6, t.x - r.width / 2)) + 'px';
    ref.current.style.top = (t.y + r.height > innerHeight - 4 ? t.top - r.height : t.y) + 'px';
  }, [t]);
  return t && html`<div class="tip" ref=${ref} role="tooltip">${t.text}${t.key && html`<kbd>${t.key}</kbd>`}</div>`;
}

/** Draw into a crisp canvas that follows its box. draw(ctx, w, h) */
export function Canvas({ draw, deps = [], cls, live, onPointerDown, ...rest }) {
  const ref = useRef();
  const fn = useRef(draw);
  fn.current = draw;
  const paint = () => {
    const c = ref.current;
    if (!c) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    const d = Math.min(3, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
      c.width = Math.round(w * d);
      c.height = Math.round(h * d);
    }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    fn.current(g, w, h, d);
  };
  useLayoutEffect(paint, deps);
  useEffect(() => {
    const ro = new ResizeObserver(paint);
    ro.observe(ref.current);
    let raf = 0;
    if (live) {
      const loop = () => {
        paint();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [live]);
  return html`<canvas ref=${ref} class=${cls} onPointerDown=${onPointerDown} ...${rest}></canvas>`;
}
