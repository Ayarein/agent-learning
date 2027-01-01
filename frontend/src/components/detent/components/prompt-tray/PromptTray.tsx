import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ClipboardEvent, CSSProperties, KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react'
import { DEFAULT_MODELS } from '@/components/detent/components/prompt-tray/marks'

/* Prompt tray · a quiet tray holds the writing sheet. Files sit on the tray
   above it as pills; the sheet holds the words and the tools that act on them.
     left of the bar  = what goes in   (+, voice, the mode, switches)
     right of the bar = where it goes  (model, send)
   Corners stay concentric: 4px gap all round, so each outer radius is the
   inner one + 4 (sheet 16 → tray 20; with files on top, pills 10 → 14). */

export type TrayFile = {
  id: string
  name: string
  size: number
  kind: 'file' | 'image' | 'voice' | 'paste' | 'web'
  url?: string
  file?: File
  /** The pasted text or fetched webpage text, for kind 'paste' or 'web'. */
  text?: string
  /** Seconds, for kind 'voice'. */
  duration?: number
  loading?: boolean
}
export type TrayModel = { id: string; name: string; short?: string; icon?: ReactNode; group?: string }
export type TrayMode = { id: string; label: string; note: string; color: string; placeholder?: string; icon: ReactNode }
export type TrayMessage = { text: string; files: TrayFile[]; mode: string | null; model: string; web: boolean; think: boolean }
export type PromptTrayHandle = { type(text: string): void; setText(text: string): void; attach(files: TrayFile[]): void; openFilePicker(): void; mode(id: string | null): void; send(): void; stop(): void; focus(): void }

const LINE = 22
const now = () => performance.now()
const MAX_LINES = 10
const PASTE_CHARS = 1500
const PASTE_LINES = 30

/* ─── icons · one 16px grid · 1.5 stroke · round joins ─── */
const I = ({ d, s = 16, w = 1.5 }: { d: ReactNode; s?: number; w?: number }) => (
  <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
)
const ic = {
  plus: <I d={<path d="M8 3.25v9.5M3.25 8h9.5" />} />,
  mic: <I d={<><rect x="5.75" y="1.75" width="4.5" height="7.5" rx="2.25" /><path d="M3.5 7.75a4.5 4.5 0 0 0 9 0M8 12.25v2" /></>} />,
  up: <I w={1.6} d={<path d="M8 12.75V3.5M4 7.5l4-4 4 4" />} />,
  stop: <I d={<rect x="4.5" y="4.5" width="7" height="7" rx="1.5" fill="currentColor" stroke="none" />} />,
  search: <I s={14} w={1.4} d={<><circle cx="6.75" cy="6.75" r="4.25" /><path d="m10 10 3 3" /></>} />,
  clip: <I d={<path d="M13.1 7.55 8.05 12.6a3.2 3.2 0 0 1-4.52-4.52l5.3-5.3a2.13 2.13 0 0 1 3.02 3.02L6.55 11.1a1.07 1.07 0 0 1-1.5-1.5l4.8-4.8" />} />,
  globe: <I d={<><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.65 1.7 2.5 3.7 2.5 6S9.65 12.3 8 14C6.35 12.3 5.5 10.3 5.5 8S6.35 3.7 8 2Z" /></>} />,
  bulb: <I d={<path d="M6.25 12.25h3.5M6.75 14.25h2.5M8 1.75a4.25 4.25 0 0 0-2.45 7.73c.4.28.7.7.7 1.2v.32h3.5v-.32c0-.5.3-.92.7-1.2A4.25 4.25 0 0 0 8 1.75Z" />} />,
  check: <I d={<path d="m3.5 8.25 3 3 6-6.5" />} />,
  cv: <I s={12} w={1.4} d={<path d="M3.5 4.75 6 7.25l2.5-2.5" />} />,
  x12: <I s={12} w={1.4} d={<path d="m3.5 3.5 5 5M8.5 3.5l-5 5" />} />,
  trash: <I d={<path d="M2.75 4.25h10.5M6.25 4.25V3a.75.75 0 0 1 .75-.75h2a.75.75 0 0 1 .75.75v1.25M4.25 4.25l.6 8.6a1.25 1.25 0 0 0 1.25 1.15h3.8a1.25 1.25 0 0 0 1.25-1.15l.6-8.6" />} />,
  drop: <I d={<path d="M8 2.25v7.5M5 7l3 3 3-3M2.5 10.5v1.25A2 2 0 0 0 4.5 13.75h7a2 2 0 0 0 2-2V10.5" />} />,
}

export const DEFAULT_MODES: TrayMode[] = [
  { id: 'plan', label: 'Plan', note: 'Outline the steps first', color: 'var(--pt-m-plan)', placeholder: 'Describe what you want planned', icon: <I d={<><circle cx="4" cy="3.5" r="1.75" /><circle cx="12" cy="12.5" r="1.75" /><path d="M5.75 3.5h4a2.25 2.25 0 0 1 0 4.5h-3.5a2.25 2.25 0 0 0 0 4.5h4" /></>} /> },
  { id: 'debug', label: 'Debug', note: 'Find the root cause of an issue', color: 'var(--pt-m-debug)', placeholder: 'Describe the bug, or paste the error', icon: <I d={<><rect x="5" y="5" width="6" height="8.75" rx="3" /><path d="M6.25 5.25a1.75 1.75 0 0 1 3.5 0M8 8.25v5.5M2.75 9.25H5M11 9.25h2.25M3.5 5.75l1.65 1.1M12.5 5.75l-1.65 1.1M3.5 13.25l1.65-1.1M12.5 13.25l-1.65-1.1" /></>} /> },
  { id: 'multi', label: 'Multitask', note: 'Run parallel agents on one goal', color: 'var(--pt-m-multi)', placeholder: 'Describe the goal to split up', icon: <I d={<><rect x="2" y="5" width="8.5" height="9" rx="2" /><path d="M5.5 5V3.75A1.75 1.75 0 0 1 7.25 2h5A1.75 1.75 0 0 1 14 3.75v5.5A1.75 1.75 0 0 1 12.25 11H10.5" /></>} /> },
  { id: 'ask', label: 'Ask', note: 'Answer without making edits', color: 'var(--pt-m-ask)', placeholder: 'Ask a question', icon: <I d={<><circle cx="8" cy="8" r="6" /><path d="M6.3 6.3a1.75 1.75 0 0 1 3.4.6c0 1.2-1.7 1.45-1.7 2.6" /><circle cx="8" cy="11.4" r=".8" fill="currentColor" stroke="none" /></>} /> },
]

/* ─── file types ─── */
const TYPE: Record<string, [string, string]> = {
  pdf: ['PDF', 'pdf'], doc: ['Word', 'doc'], docx: ['Word', 'doc'], md: ['Markdown', 'doc'], txt: ['Text', 'doc'], rtf: ['Text', 'doc'], key: ['Keynote', 'doc'],
  csv: ['CSV', 'sheet'], xls: ['Excel', 'sheet'], xlsx: ['Excel', 'sheet'], numbers: ['Numbers', 'sheet'], zip: ['ZIP', 'zip'],
  js: ['JavaScript', 'code'], ts: ['TypeScript', 'code'], tsx: ['TypeScript', 'code'], json: ['JSON', 'code'], py: ['Python', 'code'], html: ['HTML', 'code'], css: ['CSS', 'code'],
}
const IMG = /^(png|jpe?g|gif|webp|avif|heic|svg)$/
const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')
const kindOf = (f: File): TrayFile['kind'] => (f.type.startsWith('image/') || IMG.test(extOf(f.name)) ? 'image' : 'file')
let uid = 0
const nextId = () => `pt${Date.now().toString(36)}${(uid++).toString(36)}`
export const fromFile = (f: File): TrayFile => ({ id: nextId(), name: f.name, size: f.size, kind: kindOf(f), file: f, url: kindOf(f) === 'image' ? URL.createObjectURL(f) : undefined })

/* a document: a small folded page with a coloured type tag */
function Page({ label }: { label: string }) {
  const wide = label.length > 3
  return (
    <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden="true">
      <path className="pt-pg" d="M3.5.5h6.2l4.8 4.8v9.2a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z" />
      <path className="pt-fd" d="M9.7.5v3.3a1.5 1.5 0 0 0 1.5 1.5h3.3" />
      <g className="pt-tag">
        <rect x="0" y="8.5" width={wide ? 13 : 11} height="6" rx="1.5" fill="currentColor" />
        <text x={wide ? 6.5 : 5.5} y="13.1" textAnchor="middle" fill="#fff">{label}</text>
      </g>
    </svg>
  )
}
const Bars = ({ levels }: { levels: number[] }) => (
  <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
    {levels.map((v, i) => {
      const h = Math.max(2, Math.round(v * 14))
      return <rect key={i} x={i * 2.5 + 0.25} y={(14 - h) / 2} width="1.5" height={h} rx=".75" fill="currentColor" />
    })}
  </svg>
)

/* Thinking glyph · a 5×5 field of 1.5px squares, corners dropped so it reads
   round, in neutral ink. A narrow diagonal wave crosses it corner to corner. */
const GLYPH = Array.from({ length: 25 }, (_, n) => {
  const x = n % 5, y = Math.floor(n / 5)
  const corner = (x === 0 || x === 4) && (y === 0 || y === 4)
  return corner ? null : { d: ((x + y) * 0.1 - 1.4).toFixed(2), still: (0.14 + 0.5 * Math.max(0, 1 - Math.abs(x + y - 4) / 3)).toFixed(2) }
})
const Glyph = () => (
  <span className="pt-mark" aria-hidden="true">
    {GLYPH.map((g, i) => (g ? <i key={i} className="s" style={{ '--d': `${g.d}s`, '--still': g.still } as CSSProperties} /> : <i key={i} />))}
  </span>
)

const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`)

export function PromptTray({
  models = DEFAULT_MODELS,
  defaultModel,
  model: controlledModel,
  onModelChange,
  modes = DEFAULT_MODES,
  mode: controlledMode,
  onModeChange,
  placeholder = '输入问题，开始对话',
  hintText = '，或输入 / 选择资料库与操作',
  thinkingLabel = '正在思考',
  statusActor,
  onFilesCountChange,
  showFlags = true,
  onRequestWebFetch,
  autoWebFetch,
  onAutoWebFetchChange,
  thinkingMode,
  enableThinking,
  onEnableThinkingChange,
  accept,
  limit = 100000,
  defaultText = '',
  defaultFiles = [],
  busy: busyProp,
  onSend,
  onStop,
  onAttach,
  voice = true,
  ref,
}: {
  models?: TrayModel[]
  defaultModel?: string
  model?: string
  onModelChange?: (id: string) => void
  modes?: TrayMode[]
  mode?: string | null
  onModeChange?: (id: string | null) => void
  placeholder?: string
  hintText?: string
  thinkingLabel?: string
  /** 状态条左侧主体名称（当隐藏模型选择器时用于播报当前推理引擎） */
  statusActor?: string
  /** 附件数量变化时回调（用于外部判断是否有待发附件） */
  onFilesCountChange?: (count: number) => void
  showFlags?: boolean
  /** 点击 + 菜单「读取公开网页」时的回调 */
  onRequestWebFetch?: () => void
  /** 受控：自动识别并读取消息中公开链接 */
  autoWebFetch?: boolean
  onAutoWebFetchChange?: (next: boolean) => void
  /** 受控：本机模型思考能力与深度思考开关 */
  thinkingMode?: 'none' | 'toggle' | 'always'
  enableThinking?: boolean
  onEnableThinkingChange?: (next: boolean) => void
  accept?: string
  /** Characters. The count appears in the last 10%; past it Send is held. */
  limit?: number
  defaultText?: string
  defaultFiles?: TrayFile[]
  /** Pass to drive the thinking row yourself. Leave it out and the tray shows thinking for a moment after each send, which suits demos. */
  busy?: boolean
  onSend?: (message: TrayMessage) => void
  onStop?: () => void
  /** Upload here. Return a promise and the pill shows progress until it settles (Send waits); reject to drop the file. */
  onAttach?: (file: TrayFile) => void | Promise<void>
  /** Record voice notes with the microphone. */
  voice?: boolean
  ref?: Ref<PromptTrayHandle>
}) {
  const [text, setText] = useState(defaultText)
  const [files, setFiles] = useState<TrayFile[]>(defaultFiles)
  const [ownModeId, setOwnModeId] = useState<string | null>(null)
  const modeId = controlledMode !== undefined ? controlledMode : ownModeId
  const setModeId = useCallback(
    (next: string | null | ((prev: string | null) => string | null)) => {
      const resolved = typeof next === 'function' ? next(modeId) : next
      if (controlledMode === undefined) setOwnModeId(resolved)
      onModeChange?.(resolved)
    },
    [controlledMode, modeId, onModeChange],
  )
  const [ownModelId, setOwnModelId] = useState(defaultModel ?? models[0]?.id ?? '')
  const modelId = controlledModel !== undefined ? controlledModel : ownModelId
  const setModelId = useCallback(
    (next: string) => {
      if (controlledModel === undefined) setOwnModelId(next)
      onModelChange?.(next)
    },
    [controlledModel, onModelChange],
  )
  const [web, setWeb] = useState(false)
  const [think, setThink] = useState(false)
  const [selfBusy, setSelfBusy] = useState(false)
  const busy = busyProp ?? selfBusy
  const [panel, setPanel] = useState(false)
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const [menu, setMenu] = useState(false)
  const [mhi, setMhi] = useState(0)
  const [recording, setRecording] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [focused, setFocused] = useState(false)
  const [more, setMore] = useState(false)
  const [scheme, setScheme] = useState<string>('')

  const root = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const cardsEl = useRef<HTMLDivElement>(null)
  const addBtn = useRef<HTMLButtonElement>(null)
  const modelBtn = useRef<HTMLButtonElement>(null)
  const panelEl = useRef<HTMLDivElement>(null)
  const menuEl = useRef<HTMLDivElement>(null)
  const own = useId()
  const queryEl = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const timeEl = useRef<HTMLSpanElement>(null)
  const recCanvas = useRef<HTMLCanvasElement>(null)
  const recTime = useRef<HTMLSpanElement>(null)
  const recState = useRef<{ stream: MediaStream; rec: MediaRecorder; chunks: Blob[]; ctx: AudioContext; an: AnalyserNode; t0: number; raf: number; levels: number[]; keep: boolean } | null>(null)
  const lastSent = useRef<{ text: string; files: TrayFile[]; mode: string | null } | null>(null)
  const selfTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const typed = useRef({ s: '', t: 0 as unknown as ReturnType<typeof setTimeout> })
  const dragN = useRef(0)

  const model = models.find((m) => m.id === modelId) ?? models[0]
  const mode = modes.find((m) => m.id === modeId) ?? null
  const loading = files.some((f) => f.loading)
  const n = text.length
  const ready = (text.trim().length > 0 || files.length > 0) && n <= limit && !loading

  /* ─── files ─── */
  const attach = useCallback(
    (list: TrayFile[]) => {
      if (!list.length) return
      setFiles((fs) => [...fs, ...list.map((f) => ({ ...f, loading: false }))])
      for (const f of list) {
        const r = onAttach?.(f)
        if (r && typeof (r as Promise<void>).then === 'function') {
          setFiles((fs) => fs.map((x) => (x.id === f.id ? { ...x, loading: true } : x)))
          ;(r as Promise<void>).then(
            () => setFiles((fs) => fs.map((x) => (x.id === f.id ? { ...x, loading: false } : x))),
            () => setFiles((fs) => fs.filter((x) => x.id !== f.id)),
          )
        }
      }
    },
    [onAttach],
  )
  const remove = (id: string, focusNext?: boolean) => {
    if (focusNext) {
      const pills = [...(cardsEl.current?.querySelectorAll<HTMLElement>('.pt-card') ?? [])]
      const at = pills.findIndex((p) => p.dataset.id === id)
      const next = pills[at + 1] ?? pills[at - 1]
      requestAnimationFrame(() => (next && document.contains(next) ? next.focus() : area.current?.focus()))
    }
    setFiles((fs) => fs.filter((f) => f.id !== id))
  }

  /* ─── autosize: grow to ten lines, then scroll with soft edges ─── */
  const [clip, setClip] = useState(false)
  const fit = useCallback(() => {
    const el = area.current
    if (!el) return
    el.style.height = '0px'
    const h = Math.min(Math.max(el.scrollHeight, LINE * 2), LINE * MAX_LINES)
    el.style.height = `${h}px`
    const over = el.scrollHeight > LINE * MAX_LINES + 1
    setClip((c) => (c === over ? c : over))
  }, [])
  useLayoutEffect(fit, [text, fit])
  // a narrower tray wraps the same words onto more lines: measure again when the width changes
  useEffect(() => {
    const el = area.current
    if (!el) return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w) return
      w = el.clientWidth
      fit()
    })
    ro.observe(el)
    void document.fonts?.ready.then(fit)
    return () => ro.disconnect()
  }, [fit])

  useLayoutEffect(() => {
    const c = cardsEl.current
    if (!c) return
    const check = () => setMore(c.scrollWidth > c.clientWidth + c.scrollLeft + 1)
    check()
    c.addEventListener('scroll', check)
    const ro = new ResizeObserver(check)
    ro.observe(c)
    return () => {
      c.removeEventListener('scroll', check)
      ro.disconnect()
    }
  }, [files.length])

  /* ─── send / stop ─── */
  const finish = useCallback(() => {
    clearTimeout(selfTimer.current)
    setSelfBusy(false)
    lastSent.current = null
  }, [])
  const send = useCallback(() => {
    if (busy) return
    if (!ready) return
    const message: TrayMessage = { text: text.trim(), files, mode: modeId, model: modelId, web, think }
    lastSent.current = { text, files, mode: modeId }
    setText('')
    setFiles([])
    onSend?.(message)
    if (busyProp === undefined) {
      setSelfBusy(true)
      clearTimeout(selfTimer.current)
      selfTimer.current = setTimeout(finish, 3200 + Math.random() * 900)
    }
    area.current?.focus()
  }, [busy, ready, text, files, modeId, modelId, web, think, onSend, busyProp, finish])
  const stop = useCallback(() => {
    if (!busy) return
    onStop?.()
    clearTimeout(selfTimer.current)
    setSelfBusy(false)
    const b = lastSent.current
    if (b && !text.trim() && !files.length) {
      setText(b.text)
      setFiles(b.files)
    }
    lastSent.current = null
    area.current?.focus()
  }, [busy, onStop, text, files.length])
  useEffect(() => () => clearTimeout(selfTimer.current), [])
  // when the host's busy goes false, the reply arrived: the draft is no longer needed back
  useEffect(() => {
    if (busyProp === false) lastSent.current = null
  }, [busyProp])

  /* ─── elapsed time: live seconds while busy ─── */
  useEffect(() => {
    if (!busy) return
    const t0 = now()
    const paint = () => {
      if (timeEl.current) timeEl.current.textContent = `${((now() - t0) / 1000).toFixed(1)}s`
    }
    paint()
    const id = setInterval(paint, 100)
    return () => clearInterval(id)
  }, [busy])

  useEffect(() => {
    onFilesCountChange?.(files.length)
  }, [files.length, onFilesCountChange])

  /* ─── + panel ─── */
  type Row =
    | { kind: 'mode'; m: TrayMode }
    | { kind: 'files' }
    | { kind: 'webfetch' }
    | { kind: 'autoweb'; on: boolean }
    | { kind: 'flag'; id: 'web' | 'think'; label: string; icon: ReactNode; on: boolean }
  const rows = useMemo<Row[]>(() => {
    const all: Row[] = [
      ...modes.map((m) => ({ kind: 'mode' as const, m })),
      { kind: 'files' },
      ...(onRequestWebFetch ? [{ kind: 'webfetch' as const }] : []),
      ...(onAutoWebFetchChange ? [{ kind: 'autoweb' as const, on: Boolean(autoWebFetch) }] : []),
      ...(showFlags
        ? ([
            { kind: 'flag', id: 'web', label: '联网搜索', icon: ic.globe, on: web },
            { kind: 'flag', id: 'think', label: '深度思考', icon: ic.bulb, on: think },
          ] as Row[])
        : []),
    ]
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((r) => {
      if (r.kind === 'mode') return `${r.m.label} ${r.m.note}`.toLowerCase().includes(q)
      if (r.kind === 'files') return 'files upload attach 上传 文档 附件'.includes(q)
      if (r.kind === 'webfetch') return 'web url link fetch 网页 读取 链接'.includes(q)
      if (r.kind === 'autoweb') return 'auto web url 自动 读取 网页 链接'.includes(q)
      return r.label.toLowerCase().includes(q)
    })
  }, [modes, query, web, think, showFlags, onRequestWebFetch, onAutoWebFetchChange, autoWebFetch])

  const openPanel = () => {
    setMenu(false)
    setQuery('')
    setHi(0)
    setPanel(true)
  }
  const closePanel = (back = true) => {
    setPanel(false)
    if (back) area.current?.focus()
  }
  const choose = (r: Row | undefined) => {
    if (!r) return
    if (r.kind === 'flag') return r.id === 'web' ? setWeb((v) => !v) : setThink((v) => !v)
    if (r.kind === 'autoweb') return onAutoWebFetchChange?.(!autoWebFetch)
    closePanel()
    if (r.kind === 'mode') setModeId((id) => (id === r.m.id ? null : r.m.id))
    else if (r.kind === 'webfetch') onRequestWebFetch?.()
    else fileInput.current?.click()
  }

  /* ─── model menu ─── */
  const openMenu = () => {
    if (recording) return
    setPanel(false)
    setMhi(Math.max(0, models.findIndex((m) => m.id === modelId)))
    setMenu(true)
  }
  const closeMenu = (back = true) => {
    setMenu(false)
    if (back) area.current?.focus()
  }
  const pick = (i: number) => {
    const m = models[i]
    if (m) setModelId(m.id)
    closeMenu()
  }

  /* ─── anchored placement · 6px from the trigger; downward menus clear the tray's lower edge ─── */
  const place = useCallback((el: HTMLElement | null, btn: HTMLElement | null, align: 'start' | 'end') => {
    if (!el || !btn || !root.current) return
    el.style.maxHeight = ''
    const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.scrollHeight, G = 6, M = 8
    const floor = root.current.getBoundingClientRect().bottom + G
    const below = innerHeight - M - floor, above = r.top - G - M
    const up = h > below && above > below, room = up ? above : below
    if (h > room) el.style.maxHeight = `${Math.max(120, room)}px`
    const hh = Math.min(h, Math.max(120, room))
    let x = align === 'end' ? r.right - w : r.left + r.width / 2 - 20
    x = Math.max(M, Math.min(innerWidth - w - M, x))
    el.style.left = `${Math.round(x)}px`
    el.style.top = `${Math.round(up ? r.top - G - hh : floor)}px`
    el.dataset.up = up ? '1' : ''
    el.style.transformOrigin = `${Math.round(r.left + r.width / 2 - x)}px ${up ? '100%' : '0'}`
  }, [])
  useLayoutEffect(() => {
    if (!panel && !menu) return
    if (root.current) setScheme(getComputedStyle(root.current).colorScheme)
    const go = () => {
      if (panel) place(panelEl.current, addBtn.current, 'start')
      if (menu) place(menuEl.current, modelBtn.current, 'end')
    }
    go()
    if (panel) queryEl.current?.focus({ preventScroll: true })
    if (menu) menuEl.current?.focus({ preventScroll: true })
    const onScroll = (e: Event) => {
      if (e.target === panelEl.current?.querySelector('.pt-body') || e.target === menuEl.current) return
      go()
    }
    addEventListener('resize', go)
    addEventListener('scroll', onScroll, true)
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (panel && !panelEl.current?.contains(t) && !addBtn.current?.contains(t)) setPanel(false)
      if (menu && !menuEl.current?.contains(t) && !modelBtn.current?.contains(t)) setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      removeEventListener('resize', go)
      removeEventListener('scroll', onScroll, true)
      document.removeEventListener('pointerdown', outside)
    }
  }, [panel, menu, place, rows.length])

  /* ─── voice: the real microphone, levels drawn as it listens ─── */
  const startRec = async () => {
    if (busy || recording || !navigator.mediaDevices?.getUserMedia) return
    setPanel(false)
    setMenu(false)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return
    }
    const ctx = new AudioContext()
    const an = ctx.createAnalyser()
    an.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(an)
    const rec = new MediaRecorder(stream)
    const st = { stream, rec, chunks: [] as Blob[], ctx, an, t0: now(), raf: 0, levels: [] as number[], keep: false }
    rec.ondataavailable = (e) => e.data.size && st.chunks.push(e.data)
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      if (!st.keep) return
      const secs = Math.max(1, Math.round((now() - st.t0) / 1000))
      const blob = new Blob(st.chunks, { type: rec.mimeType || 'audio/webm' })
      const file = new File([blob], 'Voice note.webm', { type: blob.type })
      attach([{ id: nextId(), name: 'Voice note', size: blob.size, kind: 'voice', file, url: URL.createObjectURL(blob), duration: secs }])
    }
    rec.start()
    recState.current = st
    setRecording(true)
  }
  const stopRec = (keep: boolean) => {
    const st = recState.current
    if (!st) return
    st.keep = keep
    cancelAnimationFrame(st.raf)
    if (st.rec.state !== 'inactive') st.rec.stop()
    recState.current = null
    setRecording(false)
    area.current?.focus()
  }
  useEffect(() => {
    if (!recording) return
    const st = recState.current, cv = recCanvas.current
    if (!st || !cv) return
    const cx = cv.getContext('2d')!, dpr = devicePixelRatio || 1, data = new Uint8Array(st.an.fftSize)
    const cs = getComputedStyle(cv), on = cs.getPropertyValue('--pt-ink-2').trim(), off = cs.getPropertyValue('--pt-ink-4').trim()
    let acc = 0, last = now()
    const tick = (t: number) => {
      acc += t - last
      last = t
      st.an.getByteTimeDomainData(data)
      let peak = 0
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
      while (acc > 70) {
        acc -= 70
        st.levels.push(Math.min(1, 0.08 + peak * 1.6))
      }
      const s = (t - st.t0) / 1000
      if (recTime.current) recTime.current.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
      const W = cv.clientWidth, H = cv.clientHeight
      if (cv.width !== W * dpr) cv.width = W * dpr
      if (cv.height !== H * dpr) cv.height = H * dpr
      cx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cx.clearRect(0, 0, W, H)
      const slots = Math.floor(W / 4)
      for (let i = 0; i < slots; i++) {
        const v = st.levels[st.levels.length - slots + i], x = i * 4 + 0.5
        if (v === undefined) {
          cx.fillStyle = off
          cx.fillRect(x, H / 2 - 0.5, 1.5, 1)
          continue
        }
        const h = Math.max(1, Math.round(v * H))
        cx.fillStyle = on
        cx.fillRect(x, Math.round((H - h) / 2), 1.5, h)
      }
      st.raf = requestAnimationFrame(tick)
    }
    st.raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(st.raf)
  }, [recording])
  useEffect(() => () => recState.current?.stream.getTracks().forEach((t) => t.stop()), [])

  /* ─── keyboard · scoped to the tray, never the whole page ─── */
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const inside = root.current?.contains(document.activeElement) || panel || menu
      if (!inside) return
      const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
      if (e.key === 'Escape' && recording) {
        e.preventDefault()
        stopRec(false)
      } else if (e.key === 'Escape' && busy && !panel && !menu) {
        e.preventDefault()
        stop()
      } else if (mod && !e.shiftKey && k === 'u') {
        e.preventDefault()
        fileInput.current?.click()
      } else if (mod && !e.shiftKey && k === '/') {
        e.preventDefault()
        if (menu) closeMenu()
        else openMenu()
      } else if (voice && mod && e.shiftKey && k === 'v') {
        e.preventDefault()
        if (recording) stopRec(true)
        else void startRec()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const onAreaKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (recording) {
      if (e.key === 'Enter') {
        e.preventDefault()
        stopRec(true)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    } else if (e.key === '/' && !text && !panel) {
      e.preventDefault()
      openPanel()
    } else if (e.key === 'ArrowUp' && files.length) {
      const el = e.currentTarget
      if (!el.value.slice(0, el.selectionStart).includes('\n')) {
        e.preventDefault()
        const pills = cardsEl.current?.querySelectorAll<HTMLElement>('.pt-card')
        pills?.[pills.length - 1]?.focus()
      }
    }
  }
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const fl = [...e.clipboardData.files]
    if (fl.length) {
      e.preventDefault()
      attach(fl.map(fromFile))
      return
    }
    const t = e.clipboardData.getData('text/plain')
    const lines = t.split(/\r\n|\r|\n/).length
    if (t.length > PASTE_CHARS || lines > PASTE_LINES) {
      e.preventDefault()
      attach([{ id: nextId(), name: `粘贴文本 · ${lines.toLocaleString()} 行`, size: new Blob([t]).size, kind: 'paste', text: t }])
    }
  }

  useImperativeHandle(ref, () => ({
    type: (t) => setText((v) => v + t),
    setText: (t) => setText(t),
    attach,
    openFilePicker: () => fileInput.current?.click(),
    mode: (id) => setModeId(id),
    send,
    stop,
    focus: () => area.current?.focus(),
  }), [attach, send, setModeId, stop])

  /* ─── tooltip · read from data-tip / data-keys, delegated from the tray ─── */
  const [tip, setTip] = useState<{ label: string; keys?: string; x: number; y: number } | null>(null)
  const tipT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const warm = useRef(0)
  const onTipOver = (e: ReactPointerEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || el.contains(e.relatedTarget as Node) || e.pointerType === 'touch' || panel || menu) return
    const show = () => {
      const r = el.getBoundingClientRect()
      if (root.current) setScheme(getComputedStyle(root.current).colorScheme)
      setTip({ label: el.dataset.tip!, keys: el.dataset.keys, x: r.left + r.width / 2, y: r.top - 8 })
    }
    clearTimeout(tipT.current)
    if (now() < warm.current) show()
    else tipT.current = setTimeout(show, 550)
  }
  const onTipOut = (e: ReactPointerEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')
    if (!el || el.contains(e.relatedTarget as Node)) return
    clearTimeout(tipT.current)
    setTip((t) => {
      if (t) warm.current = now() + 350
      return null
    })
  }
  const hideTip = () => {
    clearTimeout(tipT.current)
    setTip(null)
  }

  const pop = (node: ReactNode) => (typeof document === 'undefined' ? null : createPortal(<div className="pt-root pt-pop" style={{ colorScheme: scheme || undefined }}>{node}</div>, document.body))
  const ext = (f: TrayFile) => extOf(f.name)
  const meta = (f: TrayFile) => (f.kind === 'voice' ? 'Voice' : f.kind === 'web' ? '公开网页' : f.kind === 'paste' ? '粘贴文本' : f.kind === 'image' ? ext(f).toUpperCase() : TYPE[ext(f)]?.[0] ?? (ext(f).toUpperCase() || 'File'))
  const tint = (f: TrayFile) => (f.kind === 'voice' ? 'var(--pt-ink-2)' : f.kind === 'web' ? 'var(--pt-accent)' : f.kind === 'image' ? 'var(--pt-ink-3)' : f.kind === 'paste' ? 'var(--pt-t-doc)' : `var(--pt-t-${TYPE[ext(f)]?.[1] ?? 'zip'})`)
  const showCount = n >= limit * 0.9
  const left = limit - n
  const groups = models.reduce<number[]>((acc, m, i) => (i > 0 && m.group !== models[i - 1].group ? [...acc, i] : acc), [])

  return (
    <div
      ref={root}
      className="pt-root"
      data-on={focused || panel || menu || recording ? '' : undefined}
      data-files={files.length ? '' : undefined}
      data-busy={busy ? '' : undefined}
      data-state={left < 0 ? 'over' : left <= limit * 0.02 ? 'warn' : undefined}
      data-dragging={dragging ? '' : undefined}
      onPointerOver={onTipOver}
      onPointerOut={onTipOut}
      onPointerDownCapture={hideTip}
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        dragN.current++
        setDragging(true)
      }}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDragLeave={() => {
        if (--dragN.current <= 0) {
          dragN.current = 0
          setDragging(false)
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragN.current = 0
        setDragging(false)
        attach([...e.dataTransfer.files].map(fromFile))
        area.current?.focus()
      }}
    >
      <style href="detent-prompt-tray" precedence="default">{CSS}</style>
      <div className="pt-tray">
        <div className="pt-shelf" data-open={files.length ? '' : undefined}>
          <div>
            <div ref={cardsEl} className="pt-cards" data-more={more ? '' : undefined} role="list" aria-label="Attachments">
              {files.map((f) => (
                <div
                  key={f.id}
                  data-id={f.id}
                  className="pt-card"
                  tabIndex={0}
                  role="listitem"
                  aria-label={`${f.name}, ${meta(f)}, ${f.kind === 'voice' ? `${f.duration ?? 0}s` : size(f.size)}`}
                  data-loading={f.loading ? '' : undefined}
                  style={{ '--tc': tint(f) } as CSSProperties}
                  onKeyDown={(e) => {
                    const el = e.currentTarget
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      e.preventDefault()
                      remove(f.id, true)
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault()
                      ;(el.nextElementSibling as HTMLElement | null)?.focus()
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault()
                      ;(el.previousElementSibling as HTMLElement | null)?.focus()
                    } else if (e.key === 'ArrowDown' || e.key === 'Escape') {
                      e.preventDefault()
                      area.current?.focus()
                    }
                  }}
                >
                  <span className={`pt-thumb${f.kind === 'image' ? ' pic' : f.kind === 'voice' ? ' voice' : ''}`}>
                    {f.kind === 'image' ? f.url ? (
                      // object URLs and data URLs: next/image adds nothing here
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.url} alt="" />
                    ) : <span className="pt-pv" /> : f.kind === 'voice' ? <Bars levels={[0.3, 0.6, 0.9, 0.5, 0.75, 0.4, 0.8]} /> : f.kind === 'web' ? ic.globe : <Page label={f.kind === 'paste' ? 'TXT' : (ext(f).slice(0, 4) || 'file').toUpperCase()} />}
                  </span>
                  <span className="pt-nm">{f.name}</span>
                  <button type="button" className="pt-del" tabIndex={-1} aria-label={`移除 ${f.name}`} onMouseDown={(e) => e.preventDefault()} onClick={() => remove(f.id)} data-tip={'移除'}>
                    {ic.x12}
                  </button>
                  <span className="pt-up" />
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-sheet">
          <div ref={scroller} className="pt-scroll" data-clip={clip ? '' : undefined} onMouseDown={(e) => {
            if (e.target !== e.currentTarget) return
            e.preventDefault()
            area.current?.focus()
          }}>
            {!text && !recording && (
              <span className="pt-ph" aria-hidden="true">
                {mode?.placeholder ?? placeholder}
                {!mode && hintText && (
                  <span className="pt-hint">
                    {hintText.includes('/') ? (
                      <>
                        {hintText.split('/')[0]}
                        <b>/</b>
                        {hintText.split('/').slice(1).join('/')}
                      </>
                    ) : (
                      hintText
                    )}
                  </span>
                )}
              </span>
            )}
            <textarea
              ref={area}
              className="pt-ed"
              rows={2}
              value={text}
              aria-label="输入消息"
              placeholder=""
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onAreaKey}
              onPaste={onPaste}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
          </div>
          <div className="pt-bar" onMouseDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('pt-fill')) return
            e.preventDefault()
            area.current?.focus()
          }}>
            <button ref={addBtn} type="button" className="pt-tb" aria-label="上传文档或挂载资料库" aria-haspopup="dialog" aria-expanded={panel} aria-controls={panel ? `${own}-panel` : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => (panel ? closePanel() : openPanel())} data-tip={'文档 / 资料库'} data-keys={'/'}>
              {ic.plus}
            </button>
            {voice && (
              <button type="button" className="pt-tb" data-live={recording ? '' : undefined} aria-label="录制语音" onMouseDown={(e) => e.preventDefault()} onClick={() => (recording ? stopRec(true) : void startRec())} data-tip={'语音输入'} data-keys={'⌘⇧V'}>
                {ic.mic}
              </button>
            )}
            {mode && (
              <button type="button" className="pt-tb pt-txt pt-mode" style={{ '--mc': mode.color } as CSSProperties} aria-label={`已挂载：${mode.label}，点击取消`} onMouseDown={(e) => e.preventDefault()} onClick={() => setModeId(null)} data-tip={'取消挂载'}>
                {mode.icon}
                <span className="pt-ml">{mode.label}</span>
                <span className="pt-x">{ic.x12}</span>
              </button>
            )}
            {autoWebFetch && onAutoWebFetchChange && (
              <button type="button" className="pt-tb pt-flag" aria-label="自动读取消息中链接已开启，点击关闭" onMouseDown={(e) => e.preventDefault()} onClick={() => onAutoWebFetchChange(false)} data-tip={'自动读取网页链接已开启'}>
                {ic.globe}
              </button>
            )}
            {thinkingMode === 'toggle' && onEnableThinkingChange && (
              <button
                type="button"
                className={`pt-tb pt-txt ${enableThinking ? 'pt-flag' : ''}`}
                aria-pressed={Boolean(enableThinking)}
                aria-label={enableThinking ? '深度思考已开启，点击关闭以快速回答' : '深度思考已关闭，点击开启'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onEnableThinkingChange(!enableThinking)}
                data-tip={enableThinking ? '已开启深度思考（流式展示思考过程）' : '快速模式（点击开启深度思考）'}
              >
                {ic.bulb}
                <span className="pt-mn">深度思考</span>
              </button>
            )}
            {thinkingMode === 'always' && (
              <button
                type="button"
                className="pt-tb pt-txt pt-flag"
                aria-label="当前模型为强制深度思考型"
                onMouseDown={(e) => e.preventDefault()}
                data-tip={'当前模型强制深度思考，思考过程将灰字流式展示'}
              >
                {ic.bulb}
                <span className="pt-mn">深度思考 · 必开</span>
              </button>
            )}
            {web && (
              <button type="button" className="pt-tb pt-flag" aria-label="联网搜索已开启，点击关闭" onMouseDown={(e) => e.preventDefault()} onClick={() => setWeb(false)} data-tip={'联网搜索已开启'}>
                {ic.globe}
              </button>
            )}
            {think && (
              <button type="button" className="pt-tb pt-flag" aria-label="深度思考已开启，点击关闭" onMouseDown={(e) => e.preventDefault()} onClick={() => setThink(false)} data-tip={'深度思考已开启'}>
                {ic.bulb}
              </button>
            )}
            <span className="pt-fill" />
            <span className="pt-count" data-show={showCount ? '' : undefined} aria-live="polite">
              {showCount ? (left < 0 ? `超出 ${(-left).toLocaleString()} 字` : `剩余 ${left.toLocaleString()} 字`) : ''}
            </span>
            {model && (
              <button ref={modelBtn} type="button" className="pt-tb pt-txt pt-model" aria-label={`当前引擎：${model.name}`} aria-haspopup="listbox" aria-expanded={menu} aria-controls={menu ? `${own}-models` : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => (menu ? closeMenu() : openMenu())} data-tip={'切换推理模型'} data-keys={'Ctrl /'}>
                {model.icon && <span className="pt-bm">{model.icon}</span>}
                <span className="pt-mn">{model.short ?? model.name}</span>
                <span className="pt-cv">{ic.cv}</span>
              </button>
            )}
            <button
              type="button"
              className="pt-send"
              data-ready={!busy && ready ? '' : undefined}
              data-busy={busy ? '' : undefined}
              aria-label={busy ? '停止生成' : '发送'}
              aria-disabled={!(busy || ready)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (busy ? stop() : send())}
              data-tip={busy ? '停止生成' : '发送'} data-keys={busy ? 'Esc' : '↵'}
            >
              <span className="pt-g" data-off={busy ? '' : undefined}>{ic.up}</span>
              <span className="pt-g" data-off={busy ? undefined : ''}>{ic.stop}</span>
            </button>
            {recording && (
              <div className="pt-rec">
                <span className="pt-rdot" />
                <span ref={recTime} className="pt-rt">0:00</span>
                <canvas ref={recCanvas} />
                <button type="button" className="pt-tb" aria-label="Discard" onMouseDown={(e) => e.preventDefault()} onClick={() => stopRec(false)} data-tip={'Discard'} data-keys={'esc'}>
                  {ic.trash}
                </button>
                <button type="button" className="pt-send" data-ready="" aria-label="Attach voice note" onMouseDown={(e) => e.preventDefault()} onClick={() => stopRec(true)} data-tip={'Attach'} data-keys={'↵'}>
                  <span className="pt-g">{ic.check}</span>
                </button>
              </div>
            )}
          </div>
          <div className="pt-drop" aria-hidden="true">
            {ic.drop}
            <b>松开即可导入文档</b>
            <span>支持 PDF、Word、TXT、Markdown、Excel</span>
          </div>
        </div>

        <div className="pt-think" aria-live="polite">
          <div>
            <div className="pt-tline">
              {busy && (
                <>
                  <Glyph />
                  <span className="pt-tx">
                    <span className="pt-v">{statusActor ?? model?.short ?? model?.name ?? '天禧'}</span>
                    <span className="pt-shim">{thinkingLabel}</span>
                    <span className="pt-time">
                      <span className="pt-sep" />
                      <span ref={timeEl} className="pt-sec">0.0s</span>
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => stop()}
                    className="ml-auto rounded px-2 py-0.5 text-[11.5px] font-medium text-[var(--pt-ink-3)] transition-colors hover:bg-[var(--pt-hover)] hover:text-[var(--pt-ink-1)]"
                  >
                    取消
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      <input ref={fileInput} type="file" multiple accept={accept} hidden onChange={(e) => {
        attach([...(e.target.files ?? [])].map(fromFile))
        e.target.value = ''
        area.current?.focus()
      }} />

      {panel && pop(
        <div ref={panelEl} id={`${own}-panel`} className="pt-panel" role="dialog" aria-label="添加文档或选择资料库">
          <label className="pt-field">
            <span>{ic.search}</span>
            <input
              ref={queryEl}
              type="search"
              value={query}
              placeholder="搜索资料库或操作…"
              autoComplete="off"
              spellCheck={false}
              aria-label="搜索资料库或操作"
              onChange={(e) => {
                setQuery(e.target.value)
                setHi(0)
              }}
              onKeyDown={(e) => {
                const len = rows.length
                if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && len) {
                  e.preventDefault()
                  setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + len) % len)
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  choose(rows[hi])
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  closePanel()
                }
              }}
            />
          </label>
          <div className="pt-body" role="listbox">
            {rows.length === 0 && <div className="pt-empty">未找到匹配项 “{query}”</div>}
            {rows.map((r, i) => {
              const sep = !query && r.kind === 'files' && modes.length > 0
              const key = r.kind === 'mode' ? r.m.id : r.kind === 'flag' ? r.id : r.kind
              const common = {
                className: `pt-row${r.kind === 'mode' ? ' mode' : ''}`,
                'data-hi': i === hi ? '' : undefined,
                onMouseDown: (e: ReactMouseEvent) => e.preventDefault(),
                onPointerMove: () => i !== hi && setHi(i),
                onClick: () => choose(r),
              }
              return (
                <div key={key} style={{ display: 'contents' }}>
                  {sep && <div className="pt-sepl" />}
                  {r.kind === 'mode' ? (
                    <button type="button" {...common} role="option" aria-selected={i === hi} style={{ '--mc': r.m.color } as CSSProperties}>
                      {r.m.icon}
                      <span className="pt-lb">{r.m.label}</span>
                      <span className="pt-ds">{r.m.note}</span>
                      <span className="pt-r">{modeId === r.m.id && <span className="pt-ck">{ic.check}</span>}</span>
                    </button>
                  ) : r.kind === 'files' ? (
                    <button type="button" {...common} role="option" aria-selected={i === hi}>
                      {ic.clip}
                      <span className="pt-lb">上传文档（自动建立本机索引）</span>
                      <span className="pt-r"><span className="pt-k">Ctrl U</span></span>
                    </button>
                  ) : r.kind === 'webfetch' ? (
                    <button type="button" {...common} role="option" aria-selected={i === hi}>
                      {ic.globe}
                      <span className="pt-lb">读取公开网页</span>
                      <span className="pt-ds">粘贴网址作为本轮参考</span>
                    </button>
                  ) : r.kind === 'autoweb' ? (
                    <button type="button" {...common} role="switch" aria-checked={r.on}>
                      {ic.globe}
                      <span className="pt-lb">自动读取消息中链接</span>
                      <span className="pt-r"><span className="pt-sw" data-on={r.on ? '' : undefined} /></span>
                    </button>
                  ) : (
                    <button type="button" {...common} role="switch" aria-checked={r.on}>
                      {r.icon}
                      <span className="pt-lb">{r.label}</span>
                      <span className="pt-r"><span className="pt-sw" data-on={r.on ? '' : undefined} /></span>
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>,
      )}

      {menu && pop(
        <div
          ref={menuEl}
          id={`${own}-models`}
          className="pt-menu"
          role="listbox"
          aria-label="Model"
          tabIndex={-1}
          aria-activedescendant={`pt-mo-${models[mhi]?.id}`}
          onKeyDown={(e) => {
            const len = models.length
            const go = (f: () => void) => {
              e.preventDefault()
              f()
            }
            if (e.key === 'ArrowDown') go(() => setMhi((h) => (h + 1) % len))
            else if (e.key === 'ArrowUp') go(() => setMhi((h) => (h - 1 + len) % len))
            else if (e.key === 'Home') go(() => setMhi(0))
            else if (e.key === 'End') go(() => setMhi(len - 1))
            else if (e.key === 'Enter' || e.key === ' ') go(() => pick(mhi))
            else if (e.key === 'Escape' || e.key === 'Tab') go(() => {
              e.stopPropagation()
              closeMenu()
            })
            else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
              clearTimeout(typed.current.t)
              typed.current.s += e.key.toLowerCase()
              typed.current.t = setTimeout(() => (typed.current.s = ''), 600)
              const j = models.findIndex((m) => m.name.toLowerCase().split(/[\s-]/).some((w) => w.startsWith(typed.current.s)))
              if (j >= 0) setMhi(j)
            }
          }}
        >
          {models.map((m, i) => (
            <div key={m.id} style={{ display: 'contents' }}>
              {groups.includes(i) && <div className="pt-sepl" role="separator" />}
              <div id={`pt-mo-${m.id}`} className="pt-mi" role="option" aria-selected={m.id === modelId} data-hi={i === mhi ? '' : undefined} onPointerMove={() => i !== mhi && setMhi(i)} onClick={() => pick(i)}>
                {m.icon && <span className="pt-bm">{m.icon}</span>}
                <span className="pt-nm2">{m.name}</span>
                <span className="pt-r"><span className="pt-ck">{ic.check}</span></span>
              </div>
            </div>
          ))}
        </div>,
      )}

      {tip && pop(
        <div className="pt-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <span>{tip.label}</span>
          {tip.keys && <span className="pt-k">{tip.keys}</span>}
        </div>,
      )}
    </div>
  )
}

/* ─── styles · scoped to .pt-root; light and dark follow the page's color-scheme ─── */
const CSS = `
.pt-root{
  /* 跟随天禧品牌强调色 */
  --pt-accent:var(--md-accent, light-dark(#2563eb,#60a5fa));
  --pt-tray:light-dark(#f3f5f8,#181b21); --pt-tray-edge:light-dark(rgb(15 23 42/.06),rgb(255 255 255/.07));
  --pt-sheet:light-dark(#ffffff,#1f232b); --pt-raised:light-dark(#ffffff,#242933);
  --pt-edge:light-dark(rgb(15 23 42/.09),rgb(0 0 0/.6)); --pt-edge-2:light-dark(rgb(15 23 42/.16),rgb(255 255 255/.16)); --pt-rule:light-dark(rgb(15 23 42/.06),rgb(255 255 255/.07));
  --pt-lift:light-dark(0 1px 1px -1px rgb(15 23 42/.08),0 1px 2px rgb(0 0 0/.3)); --pt-inner:inset 0 0 0 .5px light-dark(transparent,rgb(255 255 255/.07));
  --pt-ink-1:light-dark(rgb(17 24 39/.92),rgb(243 244 246/.94)); --pt-ink-2:light-dark(rgb(55 65 81/.78),rgb(209 213 219/.74)); --pt-ink-3:light-dark(rgb(107 114 128/.85),rgb(156 163 175/.64)); --pt-ink-4:light-dark(rgb(107 114 128/.55),rgb(156 163 175/.4));
  --pt-hover:light-dark(rgb(15 23 42/.05),rgb(255 255 255/.07)); --pt-press:light-dark(rgb(15 23 42/.08),rgb(255 255 255/.11)); --pt-well:light-dark(#edf0f5,#2a2f3a);
  --pt-track:light-dark(rgb(0 0 0/.063),rgb(255 255 255/.105)); --pt-track-hi:light-dark(rgb(0 0 0/.09),rgb(255 255 255/.134));
  --pt-solid:var(--md-primary, light-dark(#18181b,#ededed)); --pt-solid-ink:var(--md-primary-ink, light-dark(#ffffff,#111113)); --pt-solid-hover:var(--md-primary-hover, light-dark(#27272a,#ffffff));
  --pt-ring:color-mix(in srgb,var(--pt-accent) 12%,transparent);
  --pt-warn:light-dark(#b97300,#e0a03a); --pt-danger:light-dark(#df3f45,#f0646a);
  --pt-t-pdf:light-dark(#d24a35,#ef8a75); --pt-t-doc:var(--pt-accent); --pt-t-sheet:light-dark(#24935d,#5fd39a); --pt-t-code:light-dark(#7d4fd0,#b593f0); --pt-t-zip:light-dark(#6c6c75,#a4a4ac);
  --pt-menu-shadow:0 0 0 .5px light-dark(rgb(0 0 0/.08),rgb(0 0 0/.7)),0 8px 40px light-dark(rgb(0 0 0/.06),rgb(0 0 0/.45)),0 12px 32px -16px light-dark(rgb(0 0 0/.14),rgb(0 0 0/.6));
  --pt-m-plan:light-dark(#2563eb,#60a5fa); --pt-m-debug:light-dark(#e5484d,#f2777b); --pt-m-multi:light-dark(#6550d8,#9584f2); --pt-m-ask:light-dark(#12a37f,#3cc79f);
  --pt-pad:16px; --pt-ease:cubic-bezier(0,0,.2,1); --pt-pop:cubic-bezier(.4,0,.2,1); --pt-out:cubic-bezier(.16,1,.3,1);
  font-size:13px; line-height:1.45; font-weight:400; font-feature-settings:"calt","case","ss03","cv11"; -webkit-font-smoothing:antialiased; color:var(--pt-ink-1);
}
.pt-root:not(.pt-pop){position:relative;width:100%;container-type:inline-size}
/* light and dark follow the page's color-scheme; .dark and data-theme="dark" count too */
:where(.dark, [data-theme="dark"]) .pt-root{color-scheme:dark}
:where(.pt-root) *{box-sizing:border-box}
/* resets carry no weight (:where), so every component rule below wins over them */
:where(.pt-root) :where(button,input,textarea){font:inherit;color:inherit;background:none;border:0;margin:0;padding:0;outline:none}
:where(.pt-root) :where(button){cursor:pointer;-webkit-tap-highlight-color:transparent}
.pt-root button:focus-visible{box-shadow:0 0 0 2px var(--pt-sheet),0 0 0 3.5px var(--pt-accent)}
:where(.pt-root) :where(svg){display:block;flex:none}
.pt-k{color:var(--pt-ink-4);font-size:12px;letter-spacing:.02em;font-variant-numeric:tabular-nums}

.pt-tray{position:relative;border-radius:20px;background:var(--pt-tray);box-shadow:inset 0 0 0 .5px var(--pt-tray-edge);padding:4px;transition:border-radius .24s var(--pt-out)}
.pt-root[data-files] .pt-tray{border-top-left-radius:14px;border-top-right-radius:14px}
.pt-shelf{display:grid;grid-template-rows:0fr;transition:grid-template-rows .24s var(--pt-out)}
.pt-shelf[data-open]{grid-template-rows:1fr}
.pt-shelf>div{min-height:0;overflow:hidden}
.pt-cards{display:flex;gap:4px;padding:0 0 4px;overflow-x:auto;scrollbar-width:none}
.pt-cards::-webkit-scrollbar{display:none}
.pt-cards[data-more]{mask-image:linear-gradient(90deg,#000 calc(100% - 40px),transparent)}
.pt-card{flex:none;position:relative;display:flex;align-items:center;gap:7px;height:32px;padding:0 4px 0 8px;border-radius:10px;background:var(--pt-sheet);box-shadow:inset 0 0 0 .5px var(--pt-edge),var(--pt-lift),var(--pt-inner);max-width:224px;outline:none;overflow:hidden;cursor:default;transition:box-shadow .12s var(--pt-ease);animation:pt-in .2s var(--pt-out)}
.pt-card:hover{box-shadow:inset 0 0 0 .5px var(--pt-edge-2),var(--pt-lift),var(--pt-inner)}
.pt-card:focus-visible{box-shadow:inset 0 0 0 1px var(--pt-accent),0 0 0 3px var(--pt-ring)}
@keyframes pt-in{from{opacity:0;transform:translateY(4px)}}
.pt-thumb{position:relative;width:16px;height:18px;flex:none;display:grid;place-items:center;color:var(--tc);transition:opacity .2s}
.pt-thumb.pic,.pt-thumb.voice{width:18px;height:18px;border-radius:5px;overflow:hidden;background:var(--pt-well)}
.pt-thumb.voice{color:var(--pt-ink-2)}
.pt-thumb img,.pt-thumb .pt-pv{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pt-thumb.pic::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .5px var(--pt-edge-2)}
.pt-pg{fill:var(--pt-raised);stroke:var(--pt-edge-2)}
.pt-fd{fill:none;stroke:var(--pt-edge-2)}
.pt-tag text{font-size:4.6px;font-weight:700;letter-spacing:.02em}
.pt-nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:20px;font-weight:500;letter-spacing:-.006em}
.pt-del{flex:none;width:22px;height:22px;border-radius:6px;display:grid;place-items:center;color:var(--pt-ink-3);transition:background-color .12s var(--pt-ease),color .12s var(--pt-ease)}
.pt-del:hover{background:var(--pt-hover);color:var(--pt-ink-1)}
.pt-del:active{background:var(--pt-press)}
.pt-card[data-loading] .pt-thumb{opacity:.45}
.pt-up{position:absolute;left:0;bottom:0;height:1.5px;width:100%;background:var(--pt-accent);opacity:0;transform-origin:left}
.pt-card[data-loading] .pt-up{opacity:.8;animation:pt-load 1.4s var(--pt-ease) infinite}
@keyframes pt-load{0%{transform:scaleX(0)}70%{transform:scaleX(.9)}100%{transform:scaleX(.96)}}

.pt-sheet{position:relative;border-radius:16px;background:var(--pt-sheet);box-shadow:0 0 0 .5px var(--pt-edge),var(--pt-lift),var(--pt-inner);transition:box-shadow .15s var(--pt-ease)}
.pt-root[data-on] .pt-sheet{box-shadow:0 0 0 .5px var(--pt-edge-2),var(--pt-lift),var(--pt-inner)}
.pt-root[data-state=warn] .pt-sheet{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pt-warn) 55%,transparent),var(--pt-lift)}
.pt-root[data-state=over] .pt-sheet{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--pt-danger) 60%,transparent),var(--pt-lift)}
.pt-scroll{position:relative;padding:14px var(--pt-pad) 6px}
.pt-scroll[data-clip]{mask-image:linear-gradient(180deg,transparent,#000 12px,#000 calc(100% - 8px),transparent)}
.pt-ed{display:block;width:100%;resize:none;overflow-y:auto;scrollbar-width:none;font-size:13.5px;line-height:22px;letter-spacing:-.018em;caret-color:var(--pt-accent);min-height:44px}
.pt-ed::-webkit-scrollbar{display:none}
.pt-ph{position:absolute;left:var(--pt-pad);top:14px;font-size:13.5px;line-height:22px;letter-spacing:-.018em;color:var(--pt-ink-4);pointer-events:none;white-space:nowrap}
.pt-ph b{font-weight:500;color:var(--pt-ink-3)}

.pt-bar{position:relative;display:flex;align-items:center;gap:4px;height:48px;padding:0 10px}
.pt-tb{height:28px;min-width:28px;border-radius:6px;display:flex;align-items:center;justify-content:center;gap:6px;flex:none;color:var(--pt-ink-3);transition:background-color .15s var(--pt-ease),color .15s var(--pt-ease)}
.pt-tb:hover,.pt-tb[aria-expanded=true]{background:var(--pt-hover);color:var(--pt-ink-1)}
.pt-tb:active{background:var(--pt-press)}
.pt-tb[data-live]{color:var(--pt-danger)}
.pt-txt{padding:0 6px 0 8px;font-size:13px;line-height:20px;font-weight:500;letter-spacing:-.006em;color:var(--pt-ink-2);white-space:nowrap}
.pt-txt:hover,.pt-txt[aria-expanded=true]{color:var(--pt-ink-1)}
.pt-bm{display:grid;place-items:center;width:16px;height:16px;flex:none}
.pt-cv{color:var(--pt-ink-4);transition:transform .18s var(--pt-out),color .12s}
.pt-tb[aria-expanded=true] .pt-cv{transform:rotate(180deg);color:var(--pt-ink-3)}
.pt-model{flex:0 1 auto;min-width:28px;padding:0 8px 0 10px}
.pt-mn{min-width:0;overflow:hidden;text-overflow:ellipsis}
.pt-mode{gap:7px;padding:0 8px;color:var(--pt-ink-1);animation:pt-fade .16s var(--pt-ease)}
.pt-mode>svg:first-child{color:var(--mc)}
.pt-x{color:var(--pt-ink-4);margin:0 -2px 0 -1px;opacity:0;width:0;overflow:hidden;transition:opacity .12s,width .14s var(--pt-out)}
.pt-mode:hover .pt-x{opacity:1;width:12px}
.pt-flag,.pt-flag:hover{color:var(--pt-accent)}
.pt-flag{animation:pt-pop .12s var(--pt-out)}
@keyframes pt-pop{from{opacity:0;transform:scale(.8)}}
@keyframes pt-fade{from{opacity:0}}
.pt-fill{flex:1;align-self:stretch}
.pt-count{font-size:12px;color:var(--pt-ink-4);padding:0 6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.pt-count:not([data-show]){padding:0}
.pt-root[data-state=warn] .pt-count{color:var(--pt-warn)}
.pt-root[data-state=over] .pt-count{color:var(--pt-danger)}
.pt-send{position:relative;width:28px;height:28px;margin-left:4px;border-radius:6px;display:grid;place-items:center;flex:none;background:var(--pt-well);color:var(--pt-ink-4);cursor:default;transition:background-color .15s var(--pt-ease),color .15s var(--pt-ease),transform .12s var(--pt-ease)}
.pt-send[data-ready],.pt-send[data-busy]{background:var(--pt-solid);color:var(--pt-solid-ink);cursor:pointer}
.pt-send[data-ready]:hover,.pt-send[data-busy]:hover{background:var(--pt-solid-hover)}
.pt-send[data-ready]:active,.pt-send[data-busy]:active{transform:scale(.94)}
.pt-g{grid-area:1/1;display:grid;transition:opacity .14s var(--pt-ease),transform .2s var(--pt-out)}
.pt-g[data-off]{opacity:0;transform:scale(.5)}

.pt-rec{position:absolute;inset:0 1px 1px;display:flex;align-items:center;gap:12px;padding:0 8px 0 var(--pt-pad);background:var(--pt-sheet);border-radius:0 0 16px 16px;animation:pt-fade .14s var(--pt-ease);z-index:3}
.pt-rt{font-size:13px;font-weight:500;min-width:32px;font-variant-numeric:tabular-nums}
.pt-rec canvas{flex:1;min-width:0;height:20px}
.pt-rec .pt-send{margin-left:0}
.pt-rdot{width:7px;height:7px;border-radius:50%;background:var(--pt-danger);flex:none;animation:pt-beat 1.6s var(--pt-ease) infinite}
@keyframes pt-beat{50%{opacity:.3}}

.pt-drop{position:absolute;inset:0;border-radius:inherit;background:var(--pt-sheet);display:grid;place-content:center;justify-items:center;gap:2px;z-index:6;opacity:0;pointer-events:none;transition:opacity .12s var(--pt-ease);box-shadow:inset 0 0 0 1px var(--pt-accent)}
.pt-drop svg{color:var(--pt-accent);margin-bottom:8px}
.pt-drop b{font-weight:500;font-size:13.5px;letter-spacing:-.006em}
.pt-drop span{font-size:12.5px;color:var(--pt-ink-3)}
.pt-root[data-dragging] .pt-drop{opacity:1}

.pt-think{display:grid;grid-template-rows:0fr;transition:grid-template-rows .24s var(--pt-out)}
.pt-root[data-busy] .pt-think{grid-template-rows:1fr}
.pt-think>div{min-height:0;overflow:hidden}
.pt-tline{display:flex;align-items:center;gap:10px;height:36px;padding:0 6px 0 17px;font-size:12.5px;font-weight:450;color:var(--pt-ink-3);opacity:0;transition:opacity .12s var(--pt-ease)}
.pt-root[data-busy] .pt-tline{opacity:1;transition:opacity .2s var(--pt-ease) .08s}
.pt-tx{display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap;overflow:hidden}
.pt-v{color:var(--pt-ink-2);font-weight:500}
.pt-shim{background:linear-gradient(90deg,var(--pt-ink-3) 0%,var(--pt-ink-3) 40%,var(--pt-ink-1) 50%,var(--pt-ink-3) 60%,var(--pt-ink-3) 100%);background-size:250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:pt-shim 2.2s linear infinite}
@keyframes pt-shim{from{background-position:100% 0}to{background-position:-150% 0}}
.pt-time{display:inline-flex;align-items:center;gap:5px}
.pt-sep{width:2px;height:2px;border-radius:50%;background:var(--pt-ink-4);flex:none}
.pt-sec{font-variant-numeric:proportional-nums;letter-spacing:-.01em}
.pt-mark{display:grid;grid-template-columns:repeat(5,1.5px);grid-auto-rows:1.5px;gap:1.5px;flex:none;width:13.5px;color:var(--pt-ink-1)}
.pt-mark i{border-radius:.4px;background:currentColor;opacity:0}
.pt-mark i.s{opacity:.14;animation:pt-wave 1.4s cubic-bezier(.45,0,.55,1) infinite;animation-delay:var(--d)}
@keyframes pt-wave{0%,100%{opacity:.14}22%{opacity:.85}48%{opacity:.14}}

.pt-pop{position:fixed;inset:0 auto auto 0;z-index:50;width:0;height:0}
.pt-panel,.pt-menu{position:fixed;left:0;top:0;border-radius:12px;background:var(--pt-raised);box-shadow:var(--pt-menu-shadow),var(--pt-inner);padding:4px;animation:pt-open .2s var(--pt-pop)}
.pt-panel[data-up="1"],.pt-menu[data-up="1"]{animation-name:pt-open-up}
@keyframes pt-open{from{opacity:0;transform:translateY(-2px) scale(.95)}}
@keyframes pt-open-up{from{opacity:0;transform:translateY(2px) scale(.95)}}
.pt-panel{width:min(348px,calc(100vw - 16px));overflow:hidden}
.pt-menu{width:224px;border-radius:10px;overflow-y:auto;scrollbar-width:none;outline:none}
.pt-sepl{height:.5px;background:var(--pt-rule);margin:4px -4px}
.pt-field{position:relative;display:flex;align-items:center;height:36px}
.pt-field>span{position:absolute;left:8px;top:50%;transform:translateY(-50%);display:grid;color:var(--pt-ink-3);pointer-events:none}
.pt-field input{flex:1;min-width:0;height:100%;padding:0 8px 0 32px;font-size:13px;font-weight:450;letter-spacing:-.006em;color:var(--pt-ink-1)}
.pt-field input::placeholder{color:var(--pt-ink-4)}
.pt-field input::-webkit-search-cancel-button{display:none}
.pt-body{max-height:min(340px,60vh);overflow-y:auto;scrollbar-width:none;margin:0 -4px -4px;padding:0 4px 4px}
.pt-row{display:flex;align-items:center;width:100%;height:32px;padding:0 8px;gap:8px;border-radius:8px;font-size:13px;line-height:20px;font-weight:450;letter-spacing:-.006em;text-align:left;color:var(--pt-ink-1);user-select:none;transition:background-color .06s}
.pt-row>svg{color:var(--pt-ink-3)}
.pt-row.mode>svg{color:var(--mc)}
.pt-row[data-hi]{background:var(--pt-hover)}
.pt-row[data-hi]:not(.mode)>svg,.pt-row[data-hi] .pt-r{color:var(--pt-ink-2)}
.pt-row:active{background:var(--pt-press)}
.pt-lb{flex:none;white-space:nowrap}
.pt-ds{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--pt-ink-3);margin-left:2px}
.pt-r{margin-left:auto;display:flex;align-items:center;gap:6px;color:var(--pt-ink-4);flex:none}
.pt-ck{color:var(--pt-ink-1)}
.pt-empty{display:grid;place-items:center;height:64px;font-size:13px;color:var(--pt-ink-4)}
.pt-sw{position:relative;width:24px;height:16px;border-radius:999px;background:var(--pt-track);flex:none;transition:background-color .15s var(--pt-ease)}
.pt-row[data-hi] .pt-sw:not([data-on]){background:var(--pt-track-hi)}
.pt-sw::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgb(0 0 0/.18),0 0 0 .5px rgb(0 0 0/.06);transition:transform .15s var(--pt-ease)}
.pt-sw[data-on]{background:var(--pt-accent)}
.pt-sw[data-on]::after{transform:translateX(8px)}
.pt-mi{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 6px 0 8px;border-radius:6px;font-size:13px;line-height:20px;font-weight:450;letter-spacing:-.006em;user-select:none;cursor:default}
.pt-nm2{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pt-mi .pt-ck{opacity:0}
.pt-mi[aria-selected=true] .pt-ck{opacity:1}
.pt-mi[data-hi]{background:var(--pt-hover)}
.pt-mi:active{background:var(--pt-press)}
.pt-tip{position:fixed;transform:translate(-50%,-100%);display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border-radius:8px;background:light-dark(#222,#2a2a2a);box-shadow:inset 0 0 0 .5px rgb(255 255 255/.08);color:rgb(255 255 255/.93);font-size:12px;line-height:16px;font-weight:500;white-space:nowrap;pointer-events:none;animation:pt-fade .08s}
.pt-tip .pt-k{color:rgb(255 255 255/.5);font-weight:400}

@container (max-width:420px){
  .pt-tray{--pt-pad:14px}
  .pt-hint{display:none}
  .pt-ml{display:none}
  .pt-mode{padding:0 6px}
  .pt-card{max-width:210px}
}
@media (pointer:coarse){.pt-tip{display:none}}
@media (prefers-reduced-motion:reduce){
  .pt-mark i.s{animation:none;opacity:var(--still)}
  .pt-shim{animation:none;background:none;color:var(--pt-ink-3)}
  .pt-rdot{animation:none}
  .pt-card[data-loading] .pt-up{animation:none;opacity:.5}
  .pt-root *,.pt-root *::before,.pt-root *::after{animation-duration:1ms!important;transition-duration:1ms!important}
}
`
