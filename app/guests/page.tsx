'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import Sidebar from '@/components/Sidebar'
import { getTucsonToday, getTucsonTomorrow } from '@/lib/timezone'
import { DbHorse, LEVEL_ORDER } from '@/lib/horses'
import { SUPABASE_MAX_ROWS } from '@/lib/supabase'
import { GuestAnalyticsPanel } from '@/components/GuestAnalyticsPanel'
import { useRole } from '@/lib/auth-context'
import { formatHeight } from '@/lib/format'
import { getHorseWarnings } from '@/lib/horseWarnings'
import { formatLabel } from '@/lib/labels'

const LEVELS = [
  { key: 'B',  label: 'Beginner' },
  { key: 'AB', label: 'Adv Beginner' },
  { key: 'I',  label: 'Intermediate' },
  { key: 'AI', label: 'Adv Intermediate' },
  { key: 'A',  label: 'Advanced' },
]

const LEVEL_LABELS: Record<string, string> = {
  'B': 'Beginner', 'AB': 'Adv Beginner', 'I': 'Intermediate',
  'AI': 'Adv Intermediate', 'A': 'Advanced',
}

// Normalises freeform height input to X'Y" on blur.
// Handles: 6'5  6'5"  6-5  6 5  65  510  6'10

type GuestGroup = { id: string; name: string; notes: string | null; guest_count?: number }

type Assignment = {
  id: string; horse_name: string; assignment_type: string; status: string
  incompatible: boolean; requested_by_guest: boolean; reason: string
  swap_category?: string | null
  swap_reason?: string | null
  removed_at?: string | null
}

type SwapTarget = { horseName: string; assignmentId: string; assignmentType: string }

type Guest = {
  id: string; name: string; room_number: string; check_in_date: string
  check_out_date: string; age: number; weight: number; height: string
  riding_level: string; notes: string; horse_request: string; gender: string
  checked_out?: boolean
  checked_out_at?: string
  repeat_guest?: boolean
  repeat_guest_notes?: string | null
  group_id?: string | null
  group_name?: string | null
  created_at?: string
  horse_assignments?: Assignment[]
}

type Match = {
  name: string; fit: string; reason: string; warning: string; availability: string
  rodeThisBefore?: boolean; pastMatchQuality?: number | null
  lovesThisHorse?: boolean
  shoeWarning?: 'red' | 'amber' | null
  checkingOutToday?: boolean
  from_request?: boolean
}

type HistoryRecord = {
  id: string
  guest_name: string
  guest_id: string | null
  horse_name: string
  assignment_type: string
  assigned_date: string
  match_quality: number | null
  doesnt_work: boolean
  doesnt_work_reason: string | null
  loves_horse: boolean
  archived_at: string | null
  source: string
}

type ArchivedGuestSummary = {
  guest_id?: string
  guest_name: string
  checkout_date: string
  records: HistoryRecord[]
}

type PastRideDetail = { date: string; loves: boolean; doesntWork: boolean }

type DraftRow = {
  guest: Guest
  suggestedHorse: string | null
  isDouble: boolean
  needsReview: boolean
  flagged: boolean
  noHorseReason?: 'triple_cap' | 'no_match'
  suggestion_id?: string | null
  top_candidates?: string[]
  horseCheckoutToday?: boolean
  from_request?: boolean
  requestNote?: string
}

function HorseAutocomplete({ value, onChange, placeholder, horses = [] }: { value: string; onChange: (v: string) => void; placeholder?: string; horses?: string[] }) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [show, setShow] = useState(false)
  function handleInput(v: string) {
    onChange(v)
    if (v.length >= 2) {
      const matches = horses
        .filter(n => n.toLowerCase().includes(v.toLowerCase()))
        .sort((a, b) => a.length - b.length || a.localeCompare(b))
        .slice(0, 6)
      setSuggestions(matches); setShow(matches.length > 0)
    } else { setShow(false) }
  }
  return (
    <div style={{ position: 'relative', flex: 1 }}>
      <input placeholder={placeholder || 'Horse name...'} value={value} onChange={e => handleInput(e.target.value)} onBlur={() => setTimeout(() => setShow(false), 150)} style={{ width: '100%', fontSize: 13 }} />
      {show && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', marginTop: 2 }}>
          {suggestions.map(name => <div key={name} onMouseDown={e => { e.preventDefault(); onChange(name); setShow(false) }} onTouchEnd={e => { e.preventDefault(); onChange(name); setShow(false) }} style={{ padding: '8px 12px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid var(--color-border)' }}>🐴 {name}</div>)}
        </div>
      )}
    </div>
  )
}

function HorseRequestAutocomplete({ value, onChange, placeholder, horses = [] }: { value: string; onChange: (v: string) => void; placeholder?: string; horses?: DbHorse[] }) {
  const [suggestions, setSuggestions] = useState<DbHorse[]>([])
  const [show, setShow] = useState(false)
  function handleInput(v: string) {
    onChange(v)
    if (v.trim().length >= 2) {
      const q = v.trim().toLowerCase()
      const matches = horses
        .filter(h => h.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
        .slice(0, 8)
      setSuggestions(matches); setShow(matches.length > 0)
    } else { setShow(false) }
  }
  function selectHorse(h: DbHorse) { onChange(h.name); setShow(false) }
  return (
    <div style={{ position: 'relative', flex: 1 }}>
      <input placeholder={placeholder || 'Horse name...'} value={value} onChange={e => handleInput(e.target.value)} onBlur={() => setTimeout(() => setShow(false), 150)} style={{ width: '100%', fontSize: 13 }} />
      {show && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', marginTop: 2 }}>
          {suggestions.map(h => {
            const inactive = !h.is_active && !h.is_deceased
            const deceased = h.is_deceased
            return (
              <div key={h.name} onMouseDown={e => { e.preventDefault(); selectHorse(h) }} onTouchEnd={e => { e.preventDefault(); selectHorse(h) }} style={{ padding: '8px 12px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>🐴 {h.name}</span>
                {deceased && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600 }}>Deceased</span>}
                {inactive && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600 }}>Inactive</span>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function GroupSelect({ groupId, groupName, onChange, groups, isViewer = false }: {
  groupId: string | null; groupName: string
  onChange: (id: string | null, name: string) => void
  groups: GuestGroup[]
  isViewer?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (open) { setInput(''); setTimeout(() => inputRef.current?.focus(), 0) } }, [open])
  const filtered = input.length >= 1 ? groups.filter(g => g.name.toLowerCase().includes(input.toLowerCase())) : groups.slice(0, 8)
  const exactMatch = groups.some(g => g.name.toLowerCase() === input.trim().toLowerCase())
  const showCreate = input.trim().length >= 1 && !exactMatch
  async function pick(name: string) {
    const trimmed = name.trim()
    setOpen(false); setInput('')
    const existing = groups.find(g => g.name.toLowerCase() === trimmed.toLowerCase())
    if (existing) { onChange(existing.id, existing.name); return }
    try {
      const res = await fetch('/api/guest-groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: trimmed }) })
      const data = await res.json()
      if (data.group) onChange(data.group.id, data.group.name)
    } catch {}
  }
  if (groupId) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1', fontWeight: 600 }}>{groupName}</span>
        {!isViewer && <button onClick={() => onChange(null, '')} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--color-text-muted)', lineHeight: 1, padding: '2px 4px' }}>✕</button>}
      </div>
    )
  }
  if (isViewer) return null
  if (!open) return <button onClick={() => setOpen(true)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--color-text-muted)', padding: 0, fontWeight: 500 }}>+ Add group</button>
  return (
    <div style={{ position: 'relative' }}>
      <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={e => { if (e.key === 'Escape') { setOpen(false); setInput('') } else if (e.key === 'Enter' && input.trim()) pick(input) }} placeholder="Type group name..." style={{ width: '100%', fontSize: 13 }} />
      {(filtered.length > 0 || showCreate) && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', marginTop: 2, maxHeight: 200, overflowY: 'auto' }}>
          {filtered.map(g => <div key={g.id} onMouseDown={e => { e.preventDefault(); pick(g.name) }} style={{ padding: '7px 10px', fontSize: 12, cursor: 'pointer', borderBottom: '1px solid var(--color-border)' }}>{g.name}{g.guest_count ? ` (${g.guest_count})` : ''}</div>)}
          {showCreate && <div onMouseDown={e => { e.preventDefault(); pick(input) }} style={{ padding: '7px 10px', fontSize: 12, cursor: 'pointer', color: 'var(--color-accent)', fontWeight: 600 }}>+ Create "{input.trim()}"</div>}
        </div>
      )}
    </div>
  )
}

function ToggleSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} style={{ width: 44, height: 24, borderRadius: 999, border: 'none', cursor: 'pointer', flexShrink: 0, background: on ? 'var(--color-accent)' : '#d1d5db', position: 'relative', transition: 'background 0.2s' }}>
      <div style={{ width: 18, height: 18, borderRadius: '50%', background: '#fff', position: 'absolute', top: 3, left: on ? 23 : 3, transition: 'left 0.15s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
    </button>
  )
}

function EditableField({ label, value, onSave, type = 'text', options, isViewer = false }: { label: string; value: string | number; onSave: (v: string) => void; type?: string; options?: { key: string; label: string }[]; isViewer?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(String(value ?? ''))
  useEffect(() => { setDraft(String(value ?? '')) }, [value])
  function handleSave() { setEditing(false); if (String(draft) !== String(value)) onSave(draft) }
  if (isViewer) {
    const display = options ? (options.find(o => o.key === String(value))?.label ?? value) : value
    return (
      <div style={{ background: 'var(--color-bg)', borderRadius: 'var(--radius-sm)', padding: '9px 11px', border: '1px solid var(--color-border)' }}>
        <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>{label}</div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{display || <span style={{ color: 'var(--color-text-muted)', fontWeight: 400, fontSize: 12 }}>—</span>}</div>
      </div>
    )
  }
  return (
    <div style={{ background: 'var(--color-bg)', borderRadius: 'var(--radius-sm)', padding: '9px 11px', border: `1px solid ${editing ? 'var(--color-accent)' : 'var(--color-border)'}`, cursor: editing ? 'default' : 'pointer' }} onClick={() => !editing && setEditing(true)}>
      <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>{label}</div>
      {editing ? (
        options ? (
          <select value={draft} onChange={e => setDraft(e.target.value)} onBlur={handleSave} autoFocus style={{ fontSize: 13, width: '100%', border: 'none', background: 'transparent', padding: 0, fontWeight: 600 }}>
            {options.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        ) : (
          <input value={draft} type={type} onChange={e => setDraft(e.target.value)} onBlur={handleSave} onKeyDown={e => e.key === 'Enter' && handleSave()} autoFocus style={{ fontSize: 13, width: '100%', border: 'none', background: 'transparent', padding: 0, fontWeight: 600 }} />
        )
      ) : (
        <div style={{ fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
          {value || <span style={{ color: 'var(--color-text-muted)', fontWeight: 400, fontSize: 12 }}>tap to edit</span>}
          <span style={{ fontSize: 10, color: 'var(--color-text-muted)' }}>✎</span>
        </div>
      )}
    </div>
  )
}


export default function GuestsPage() {
  const { isViewer } = useRole()
  const [guests, setGuests] = useState<Guest[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [selectedGuest, setSelectedGuest] = useState<Guest | null>(null)
  const [matches, setMatches] = useState<Match[]>([])
  const [matchLoading, setMatchLoading] = useState(false)
  const [matchError, setMatchError] = useState<string | null>(null)
  const [matchRequestNote, setMatchRequestNote] = useState<string | null>(null)
  const [dismissedHorses, setDismissedHorses] = useState<string[]>([])
  const [assigningHorse, setAssigningHorse] = useState<string | null>(null)
  const [assignmentConfirmation, setAssignmentConfirmation] = useState<string | null>(null)
  const [manualHorse, setManualHorse] = useState('')
  const [manualType, setManualType] = useState('primary')
  const [savingManual, setSavingManual] = useState(false)
  const [assignAllPhase, setAssignAllPhase] = useState<'idle' | 'running' | 'draft'>('idle')
  const [assignAllProgress, setAssignAllProgress] = useState('')
  const [assignAllPct, setAssignAllPct] = useState(0)
  const [draftRows, setDraftRows] = useState<DraftRow[]>([])
  const [dbHorses, setDbHorses] = useState<DbHorse[]>([])
  const [guestHistory, setGuestHistory] = useState<HistoryRecord[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [returningGuestNames, setReturningGuestNames] = useState<Set<string>>(new Set())
  const [swapTarget, setSwapTarget] = useState<SwapTarget | null>(null)
  const [swapStep, setSwapStep] = useState<1 | 2 | 3>(1)
  const [swapCategory, setSwapCategory] = useState<'guest_request' | 'horse_issue' | 'staff' | null>(null)
  const [swapReason, setSwapReason] = useState<string | null>(null)
  const [swapNote, setSwapNote] = useState('')
  const [swapHealthFlag, setSwapHealthFlag] = useState(true)
  const [swapSaving, setSwapSaving] = useState(false)
  const [swapMatches, setSwapMatches] = useState<Match[]>([])
  const [swapMatchLoading, setSwapMatchLoading] = useState(false)
  const [swapSavingHorse, setSwapSavingHorse] = useState<string | null>(null)
  const [swapPickError, setSwapPickError] = useState<string | null>(null)
  const [swapAnyHorse, setSwapAnyHorse] = useState('')
  const [assignAllPastRideMap, setAssignAllPastRideMap] = useState<Record<string, Record<string, PastRideDetail>>>({})
  // Active / History view toggle
  const [guestViewMode, setGuestViewMode] = useState<'active' | 'history'>('active')
  const [historySearch, setHistorySearch] = useState('')
  const [currentHistoryPage, setCurrentHistoryPage] = useState(1)
  const [archivedGuests, setArchivedGuests] = useState<ArchivedGuestSummary[]>([])
  const [archivedLoading, setArchivedLoading] = useState(false)
  const [selectedArchived, setSelectedArchived] = useState<ArchivedGuestSummary | null>(null)
  const [selectedHistoryGuest, setSelectedHistoryGuest] = useState<Guest | null>(null)
  const [historyAddHorseOpen, setHistoryAddHorseOpen] = useState(false)
  const [historyHorseInput, setHistoryHorseInput] = useState('')
  const [historyHorseSaving, setHistoryHorseSaving] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [guestGridView, setGuestGridView] = useState(() => typeof window !== 'undefined' ? localStorage.getItem('guestGridView') === 'grid' : false)
  const [showAnalytics, setShowAnalytics] = useState(false)
  const [deleteHistoryTarget, setDeleteHistoryTarget] = useState<Guest | null>(null)
  const [guestLimitStatus, setGuestLimitStatus] = useState<{ count: number; loaded: number; truncated: boolean; nearingLimit: boolean } | null>(null)
  const [guestLimitDismissed, setGuestLimitDismissed] = useState(false)
  const [groups, setGroups] = useState<GuestGroup[]>([])
  const [pastVisitRecords, setPastVisitRecords] = useState<HistoryRecord[]>([])
  const [swapRecordError, setSwapRecordError] = useState<string | null>(null)
  const detailPanelRef = useRef<HTMLDivElement>(null)
  const matchAbortRef = useRef<AbortController | null>(null)
  const swapAbortRef = useRef<AbortController | null>(null)

  const today = getTucsonToday()
  const tomorrowStr = getTucsonTomorrow()

  const fetchGuests = useCallback(async () => {
    try {
      const [guestRes, horsesRes, returningRes, groupsRes] = await Promise.all([
        fetch('/api/guests').then(r => r.json()),
        fetch('/api/horses').then(r => r.json()),
        fetch('/api/assignment-history?all_returning=true').then(r => r.json()),
        fetch('/api/guest-groups').then(r => r.json()),
      ])
      const allGuests: Guest[] = guestRes.guests || []
      setGuests(allGuests)
      setSelectedGuest(prev => prev ? allGuests.find(g => g.id === prev.id) ?? null : null)
      if (guestRes.rowLimitStatus) { setGuestLimitStatus(guestRes.rowLimitStatus); setGuestLimitDismissed(false) }
      setDbHorses(horsesRes.horses || [])
      setReturningGuestNames(new Set((returningRes.names || []).map((n: string) => n.toLowerCase())))
      setGroups(groupsRes.groups || [])
      // Auto-checkout guests whose check_out_date is in the past
      const tucsonToday = getTucsonToday()
      const overdue = allGuests.filter(g => g.check_out_date && g.check_out_date < tucsonToday && !g.checked_out)
      if (overdue.length > 0) {
        await Promise.all(overdue.map(g =>
          fetch('/api/guests', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: g.id, checked_out: true, checked_out_at: new Date().toISOString() }),
          })
        ))
        const refreshed = await fetch('/api/guests').then(r => r.json())
        const refreshedGuests: Guest[] = refreshed.guests || []
        setGuests(refreshedGuests)
        setSelectedGuest(prev => prev ? refreshedGuests.find(g => g.id === prev.id) ?? null : null)
      }
    }
    catch (err) { console.error(err) } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchGuests() }, [fetchGuests])
  useEffect(() => { if (!isMobile) detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [selectedGuest?.id, isMobile])
  useEffect(() => {
    if (selectedHistoryGuest) fetchPastVisitRecords(selectedHistoryGuest.name, selectedHistoryGuest.id)
    else setPastVisitRecords([])
  }, [selectedHistoryGuest?.id])
  useEffect(() => {
    if (selectedHistoryGuest) { const u = guests.find(g => g.id === selectedHistoryGuest.id); if (u) setSelectedHistoryGuest(u) }
  }, [guests])
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  async function fetchGuestHistory(guestId: string) {
    setHistoryLoading(true)
    try {
      const res = await fetch(`/api/assignment-history?guest_id=${guestId}`).then(r => r.json())
      setGuestHistory(res.history || [])
    } catch {} finally { setHistoryLoading(false) }
  }

  async function fetchArchivedGuests(opts?: { silent?: boolean }) {
    if (!opts?.silent) setArchivedLoading(true)
    try {
      const res = await fetch('/api/assignment-history?archived=true').then(r => r.json())
      setArchivedGuests(res.guests || [])
    } catch {} finally { if (!opts?.silent) setArchivedLoading(false) }
  }

  async function fetchPastVisitRecords(name: string, currentGuestId: string) {
    try {
      const res = await fetch(`/api/assignment-history?check_returning=${encodeURIComponent(name)}`).then(r => r.json())
      const records: HistoryRecord[] = (res.records || []).filter((r: HistoryRecord) => r.guest_id !== currentGuestId && r.doesnt_work)
      // Deduplicate by horse_name — keep first occurrence
      const seen = new Set<string>()
      setPastVisitRecords(records.filter(r => { if (seen.has(r.horse_name)) return false; seen.add(r.horse_name); return true }))
    } catch { setPastVisitRecords([]) }
  }

  async function logHistory(guestName: string, guestId: string, horseName: string, assignmentType: string, source: string) {
    try {
      await fetch('/api/assignment-history', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_name: guestName, guest_id: guestId, horse_name: horseName, assignment_type: assignmentType, assigned_date: today, source })
      })
    } catch {}
  }

  async function clearDoesntWork(horseName: string, assignmentId: string) {
    if (!selectedGuest) return
    if (!confirm(`Clear "doesn't work" for ${horseName}? This removes the signal so this horse can be suggested again.`)) return
    const histRec = guestHistory.find(h => h.horse_name === horseName && h.doesnt_work)
    if (histRec) {
      await fetch('/api/assignment-history', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: histRec.id, doesnt_work: false, doesnt_work_reason: null, match_quality: null })
      })
    }
    await fetch(`/api/assignments?id=${assignmentId}`, { method: 'DELETE' })
    await fetchGuests()
    await fetchGuestHistory(selectedGuest.id)
  }

  async function removeSwapRecord(a: Assignment) {
    if (!confirm("Remove this swap record? This can't be undone.")) return
    try {
      if (a.incompatible) {
        const histRec = guestHistory.find(h => h.horse_name === a.horse_name && h.doesnt_work)
        if (histRec) {
          await fetch('/api/assignment-history', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: histRec.id, doesnt_work: false, doesnt_work_reason: null, match_quality: null })
          })
        }
      }
      const res = await fetch(`/api/assignments?id=${a.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error((await res.json()).error || 'Delete failed')
      await fetchGuests()
      const guestId = selectedGuest?.id || selectedHistoryGuest?.id
      if (guestId) await fetchGuestHistory(guestId)
    } catch {
      setSwapRecordError('Failed to remove swap record. Try again.')
      setTimeout(() => setSwapRecordError(null), 4000)
    }
  }

  const cutoffDate = (() => {
    const d = new Date(today + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() - 14)
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  })()
  const activeGuests = guests.filter(g =>
    !g.checked_out &&
    (!g.check_out_date || g.check_out_date >= today)
  )
  const checkedOutGuests = guests
    .filter(g => g.checked_out === true)
    .sort((a, b) => {
      const dayA = (a.checked_out_at || '').slice(0, 10)
      const dayB = (b.checked_out_at || '').slice(0, 10)
      if (dayB !== dayA) return dayB.localeCompare(dayA)
      const roomA = parseInt(a.room_number) || Infinity
      const roomB = parseInt(b.room_number) || Infinity
      if (roomA !== roomB) return roomA - roomB
      return (a.checked_out_at || '').localeCompare(b.checked_out_at || '')
    })
  const filteredCheckedOut = checkedOutGuests.filter(g =>
    !historySearch || g.name?.toLowerCase().includes(historySearch.toLowerCase())
  )
  const HISTORY_PAGE_SIZE = 50
  const historyTotalPages = Math.ceil(filteredCheckedOut.length / HISTORY_PAGE_SIZE)
  const pagedCheckedOut = filteredCheckedOut.slice((currentHistoryPage - 1) * HISTORY_PAGE_SIZE, currentHistoryPage * HISTORY_PAGE_SIZE)
  const filteredGuests = activeGuests.filter(g => {
    const q = search.toLowerCase()
    if (g.name?.toLowerCase().includes(q) || g.room_number?.toLowerCase().includes(q)) return true
    if (g.group_name?.toLowerCase().includes(q)) return true
    const activeHorse = g.horse_assignments?.find(a => a.status === 'active' && !a.incompatible)
    return !!activeHorse?.horse_name?.toLowerCase().includes(q)
  })
  const checkoutSoon = (g: Guest) => g.check_out_date === today || g.check_out_date === tomorrowStr

  async function updateGuestField(field: string, value: string) {
    if (!selectedGuest) return
    try {
      await fetch('/api/guests', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selectedGuest.id, [field]: value }) })
      await fetchGuests()
      if (['age', 'weight', 'height', 'riding_level', 'notes', 'horse_request', 'gender'].includes(field)) {
        const updated = { ...selectedGuest, [field]: field === 'age' || field === 'weight' ? parseInt(value) : value }
        await runMatch(updated as Guest, dismissedHorses)
      }
    } catch (err) { console.error(err) }
  }

  async function updateGuestGroup(groupId: string | null, _groupName: string) {
    if (!selectedGuest) return
    try {
      await fetch('/api/guests', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selectedGuest.id, group_id: groupId }) })
      await fetchGuests()
    } catch (err) { console.error(err) }
  }

  async function updateGuestRepeat(value: boolean) {
    if (!selectedGuest) return
    try {
      await fetch('/api/guests', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: selectedGuest.id, repeat_guest: value }) })
      await fetchGuests()
    } catch (err) { console.error(err) }
  }

  async function openGuest(guest: Guest) {
    setSelectedGuest(guest); setMatches([]); setMatchError(null); setDismissedHorses([]); setManualHorse(''); setManualType('primary'); setAssignmentConfirmation(null)
    setPastVisitRecords([])
    await Promise.all([runMatch(guest, []), fetchGuestHistory(guest.id), fetchPastVisitRecords(guest.name, guest.id)])
  }

  async function runMatch(guest: Guest, dismissed: string[]) {
    if (!guest.age || !guest.weight || !guest.height || !guest.riding_level) return
    matchAbortRef.current?.abort()
    const abort = new AbortController()
    matchAbortRef.current = abort
    setMatchLoading(true); setMatches([]); setMatchError(null); setMatchRequestNote(null)
    // Resolve the canonical horse name for requests (case-insensitive match against active roster)
    const canonicalRequest = guest.horse_request
      ? (dbHorses.find(h => h.name.trim().toLowerCase() === guest.horse_request.trim().toLowerCase() && h.is_active && !h.is_deceased)?.name ?? guest.horse_request.trim())
      : ''
    try {
      const res = await fetch('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ age: guest.age, weight: guest.weight, height: guest.height, level: guest.riding_level, gender: guest.gender, notes: guest.notes || '', guestId: guest.id, dismissedHorses: dismissed, horseRequest: canonicalRequest }), signal: abort.signal })
      if (!res.ok) { setMatchError("Couldn't load suggestions — try again or check the logs."); return }
      if (!res.body) { const data = await res.json(); if (data.matches) setMatches(data.matches); return }
      const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const parsed = JSON.parse(line.slice(6))
            if (parsed.type === 'match') setMatches(prev => [...prev, parsed.match])
            else if (parsed.type === 'request_note') setMatchRequestNote(parsed.note)
          } catch {}
        }
      }
    } catch (err) { if ((err as Error).name !== 'AbortError') console.error(err) } finally { if (!abort.signal.aborted) setMatchLoading(false) }
  }

  async function runSwapMatch(guest: Guest, swappedHorse: string) {
    if (!guest.age || !guest.weight || !guest.height || !guest.riding_level) return
    swapAbortRef.current?.abort()
    const abort = new AbortController()
    swapAbortRef.current = abort
    setSwapMatchLoading(true); setSwapMatches([])
    try {
      const res = await fetch('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ age: guest.age, weight: guest.weight, height: guest.height, level: guest.riding_level, gender: guest.gender, notes: guest.notes || '', guestId: guest.id, dismissedHorses: [swappedHorse] }), signal: abort.signal })
      if (!res.body) { const data = await res.json(); if (data.matches) setSwapMatches(data.matches); return }
      const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try { const parsed = JSON.parse(line.slice(6)); if (parsed.type === 'match') setSwapMatches(prev => [...prev, parsed.match]) } catch {}
        }
      }
    } catch (err) { if ((err as Error).name !== 'AbortError') console.error(err) }
    finally { if (!abort.signal.aborted) setSwapMatchLoading(false) }
  }

  async function dismissHorse(name: string) {
    const newDismissed = [...dismissedHorses, name]; setDismissedHorses(newDismissed); setMatches(prev => prev.filter(m => m.name !== name))
    if (!selectedGuest) return
    try {
      const res = await fetch('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ age: selectedGuest.age, weight: selectedGuest.weight, height: selectedGuest.height, level: selectedGuest.riding_level, gender: selectedGuest.gender, notes: selectedGuest.notes, guestId: selectedGuest.id, dismissedHorses: newDismissed }) })
      if (!res.body) return
      const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = ''; const newMatches: Match[] = []
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n'); buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try { const parsed = JSON.parse(line.slice(6)); if (parsed.type === 'match') newMatches.push(parsed.match) } catch {}
        }
      }
      setMatches(prev => {
        const existing = new Set(prev.map(m => m.name))
        const novel = newMatches.find(m => !existing.has(m.name) && !newDismissed.includes(m.name))
        return novel ? [...prev, novel] : prev
      })
    } catch (err) { console.error(err) }
  }

  async function assignHorse(horseName: string, type: string, source: string = 'manual', suggested: string[] | null = null) {
    if (!selectedGuest) return
    setAssigningHorse(horseName); setAssignmentConfirmation(null)
    try {
      await fetch('/api/assignments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: selectedGuest.id, horse_name: horseName, assignment_type: type, status: 'active', incompatible: false, requested_by_guest: false, source, suggested }) })
      await logHistory(selectedGuest.name, selectedGuest.id, horseName, type, 'manual')
      setAssignmentConfirmation(`✓ ${horseName} assigned to ${selectedGuest.name} as ${type} horse`)
      setTimeout(() => setAssignmentConfirmation(null), 4000)
      await Promise.all([fetchGuests(), fetchGuestHistory(selectedGuest.id)])
    } catch (err) { console.error(err) } finally { setAssigningHorse(null) }
  }

  async function assignSwapHorse(horseName: string, swapSuggested: string[] | null = null) {
    if (!selectedGuest || !swapTarget) return
    const { assignmentType } = swapTarget
    const guest = selectedGuest
    setSwapSavingHorse(horseName); setSwapPickError(null)
    try {
      await fetch('/api/assignments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: guest.id, horse_name: horseName, assignment_type: assignmentType, status: 'active', incompatible: false, requested_by_guest: false, source: 'swap', suggested: swapSuggested }) })
      await logHistory(guest.name, guest.id, horseName, assignmentType, 'manual')
      await Promise.all([fetchGuests(), fetchGuestHistory(guest.id)])
      resetSwap()
      runMatch(guest, dismissedHorses)
    } catch (err) {
      setSwapPickError('Failed to assign horse. Please try again.')
      console.error(err)
    } finally { setSwapSavingHorse(null) }
  }

  async function removeAssignment(id: string) { try { await fetch(`/api/assignments?id=${id}`, { method: 'DELETE' }); await fetchGuests() } catch (err) { console.error(err) } }

  async function updateAssignmentType(assignmentId: string, currentType: string) {
    const cycle = ['primary', 'secondary', 'additional']
    const nextType = cycle[(cycle.indexOf(currentType) + 1) % cycle.length]
    await fetch('/api/assignments', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: assignmentId, assignment_type: nextType }) })
    await fetchGuests()
  }

  function resetSwap() {
    swapAbortRef.current?.abort()
    setSwapTarget(null)
    setSwapStep(1)
    setSwapCategory(null)
    setSwapReason(null)
    setSwapNote('')
    setSwapHealthFlag(true)
    setSwapMatches([])
    setSwapMatchLoading(false)
    setSwapSavingHorse(null)
    setSwapPickError(null)
    setSwapAnyHorse('')
  }

  async function performSwap() {
    if (!selectedGuest || !swapTarget || !swapCategory) return
    const { horseName, assignmentId } = swapTarget
    setSwapSaving(true)
    try {
      const incompatible = swapCategory === 'guest_request'
      await fetch('/api/assignments', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: assignmentId,
          incompatible,
          status: 'removed',
          swap_category: swapCategory,
          swap_reason: swapReason || null,
          reason: swapNote.trim() || null,
          removed_at: new Date().toISOString(),
        })
      })

      // Legacy doesnt_work write — Guest request only
      if (swapCategory === 'guest_request') {
        const histRec = guestHistory.find(h => h.horse_name === horseName && !h.doesnt_work)
        if (histRec) {
          await fetch('/api/assignment-history', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: histRec.id, doesnt_work: true, doesnt_work_reason: swapNote.trim() || null })
          })
        }
      }

      // Health flag for Horse issue → Lame or Sore (does not block swap on failure)
      if (swapHealthFlag && swapCategory === 'horse_issue' && (swapReason === 'lame' || swapReason === 'sore')) {
        const flagType = swapReason === 'lame' ? 'lame' : 'stiff_sore'
        try {
          const flagsRes = await fetch('/api/lame').then(r => r.json())
          const alreadyActive = (flagsRes.flags || []).some(
            (f: any) => f.horse_name === horseName && f.flag_type === flagType && f.status === 'active'
          )
          if (!alreadyActive) {
            await fetch('/api/lame', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ horse_name: horseName, flag_type: flagType, notes: swapNote.trim() || null })
            })
          }
        } catch { /* health flag failure must not block swap */ }
      }

      await fetchGuests()
      await fetchGuestHistory(selectedGuest.id)
      setSwapStep(3)
      runSwapMatch(selectedGuest, horseName)
    } catch (err) { console.error(err) }
    finally { setSwapSaving(false) }
  }

  async function deleteGuest(id: string) {
    if (!confirm('Remove this guest? Their history will NOT be archived. Use Check Out to preserve history.')) return
    await fetch(`/api/guests?id=${id}`, { method: 'DELETE' })
    if (selectedGuest?.id === id) setSelectedGuest(null)
    await fetchGuests()
  }

  async function deleteGuestFromHistory(guest: Guest) {
    await fetch(`/api/guests?id=${guest.id}`, { method: 'DELETE' })
    setGuests(prev => prev.filter(g => g.id !== guest.id))
    if (selectedHistoryGuest?.id === guest.id) {
      setSelectedHistoryGuest(null)
      setSelectedArchived(null)
    }
    setDeleteHistoryTarget(null)
  }

  async function checkOutGuest(guest: Guest) {
    if (!confirm(`Check out ${guest.name}? History will be archived permanently and they'll be removed.`)) return

    // Fetch current history to determine auto thumbs-up eligibility
    let histRecords = (selectedGuest?.id === guest.id) ? guestHistory : []
    if (histRecords.length === 0) {
      const hr = await fetch(`/api/assignment-history?guest_id=${guest.id}`).then(r => r.json())
      histRecords = hr.history || []
    }
    const activeRecords = histRecords.filter((r: HistoryRecord) => !r.doesnt_work && !r.archived_at)
    const uniqueHorses = new Set(activeRecords.map((r: HistoryRecord) => r.horse_name))
    const hasDoesntWork = histRecords.some((r: HistoryRecord) => r.doesnt_work)

    // Auto thumbs-up: same horse all week, no issues
    if (!hasDoesntWork && uniqueHorses.size === 1) {
      for (const rec of activeRecords) {
        if (rec.match_quality === null && !rec.loves_horse) {
          await fetch('/api/assignment-history', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: rec.id, match_quality: 1 })
          })
        }
      }
    }

    // Ensure guest appears in history even if no rides were logged
    if (histRecords.length === 0) {
      await fetch('/api/assignment-history', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest_name: guest.name, guest_id: guest.id, horse_name: '—', assignment_type: 'none', assigned_date: today, source: 'checkout_only' })
      })
    }

    await fetch('/api/assignment-history', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archive_guest_name: guest.name })
    })
    await fetch('/api/guests', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: guest.id, checked_out: true, checked_out_at: new Date().toISOString() })
    })
    if (selectedGuest?.id === guest.id) { setSelectedGuest(null); setGuestHistory([]) }
    await fetchGuests()
  }

  async function saveManualHorse() {
    if (!manualHorse.trim()) return
    setSavingManual(true)
    await assignHorse(manualHorse.trim(), manualType, 'manual', matches.length > 0 ? matches.map(m => m.name) : null)
    setManualHorse(''); setSavingManual(false)
  }

  async function runAssignAll() {
    const now = getTucsonToday()
    setAssignAllPhase('running'); setAssignAllProgress('Computing assignments...'); setAssignAllPct(10)

    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      ctrl.abort()
      setAssignAllProgress('Timed out after 60s — check server logs')
      setTimeout(() => setAssignAllPhase('idle'), 3000)
    }, 60000)

    try {
      setAssignAllPct(20)
      const res = await fetch('/api/assign-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guests: activeGuests, horses: dbHorses, today: now }),
        signal: ctrl.signal,
      })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        console.error('[AssignAll] server error:', res.status, body.slice(0, 400))
        setAssignAllProgress('Server error — check browser console')
        setTimeout(() => setAssignAllPhase('idle'), 3000)
        return
      }
      setAssignAllPct(80)
      const { draft, pastRideMap } = await res.json() as { draft: DraftRow[]; pastRideMap: Record<string, Record<string, PastRideDetail>>; run_id: string | null }
      setAssignAllPastRideMap(pastRideMap)
      const displayDraft = [...draft].sort((a: DraftRow, b: DraftRow) => {
        const wA = a.guest.weight ?? 0
        const wB = b.guest.weight ?? 0
        const heavyA = wA >= 200
        const heavyB = wB >= 200
        if (heavyA && heavyB) return wB - wA
        if (heavyA) return -1
        if (heavyB) return 1
        const roomA = parseInt(a.guest.room_number) || 0
        const roomB = parseInt(b.guest.room_number) || 0
        if (roomA !== roomB) return roomA - roomB
        const tsA = a.guest.created_at || a.guest.check_in_date || ''
        const tsB = b.guest.created_at || b.guest.check_in_date || ''
        return tsA.localeCompare(tsB)
      })
      setDraftRows(displayDraft)
      setAssignAllPct(100)
    } catch (err) {
      console.error('[AssignAll] threw:', err)
      setAssignAllProgress('Failed — check browser console')
      setTimeout(() => setAssignAllPhase('idle'), 3000)
      return
    } finally {
      clearTimeout(timer)
    }

    setAssignAllPhase('draft')
  }

  async function confirmAssignAll(rows: DraftRow[]) {
    const toSave = rows.filter(r => r.suggestedHorse && !r.flagged)
    await Promise.all(
      toSave.map(async r => {
        await fetch('/api/assignments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: r.guest.id, horse_name: r.suggestedHorse, assignment_type: 'primary', status: 'active', incompatible: false, requested_by_guest: false, source: r.from_request ? 'assign_all_request' : 'assign_all', suggested: r.top_candidates ?? null }) })
        await logHistory(r.guest.name, r.guest.id, r.suggestedHorse!, 'primary', 'assign_all')
        if (r.suggestion_id) {
          fetch('/api/assign-all/confirm', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ suggestion_id: r.suggestion_id, final_horse: r.suggestedHorse }),
          }).catch(e => console.error('[assign-all confirm]', e))
        }
      })
    )
    await fetchGuests(); setAssignAllPhase('idle'); setDraftRows([])
  }

  const activeAssignments = selectedGuest?.horse_assignments?.filter(a => a.status === 'active' && !a.incompatible) || []
  // Deduplicate incompatible horse pills by horse_name (prevents double-pill bug from legacy duplicate records)
  const incompatibleHorsesRaw = selectedGuest?.horse_assignments?.filter(a => a.incompatible) || []
  const incompatibleHorsesMap = new Map(incompatibleHorsesRaw.map(a => [a.horse_name, a]))
  const incompatibleHorses: typeof incompatibleHorsesRaw = []
  incompatibleHorsesMap.forEach(v => incompatibleHorses.push(v))

  const removedAssignments = (selectedGuest?.horse_assignments || [])
    .filter(a => a.status === 'removed')
    .sort((a, b) => (b.removed_at || b.id || '').localeCompare(a.removed_at || a.id || ''))

  const historyRemovedAssignments = (selectedHistoryGuest?.horse_assignments || [])
    .filter(a => a.status === 'removed')
    .sort((a, b) => (b.removed_at || b.id || '').localeCompare(a.removed_at || a.id || ''))

  const swapAnyHorseData = swapAnyHorse ? dbHorses.find(h => h.name === swapAnyHorse) : null
  const swapAnyRiderCount = swapAnyHorse
    ? activeGuests.filter(g => (g.horse_assignments || []).some(a => a.horse_name === swapAnyHorse && a.status === 'active' && !a.incompatible)).length
    : 0
  const swapAnyHasNotAFit = swapAnyHorse
    ? guestHistory.some(h => h.horse_name === swapAnyHorse && h.doesnt_work)
    : false
  const swapAnyWarnings = selectedGuest && swapAnyHorseData
    ? getHorseWarnings(
        { weight: selectedGuest.weight, age: selectedGuest.age, ridingLevel: selectedGuest.riding_level, existingNotAFitHorse: swapAnyHasNotAFit },
        { level: swapAnyHorseData.level, weight: swapAnyHorseData.weight, takes_kids: swapAnyHorseData.takes_kids, flags: swapAnyHorseData.flags },
        swapAnyRiderCount, today,
      )
    : []

  async function handleSwapAnyHorse() {
    if (!swapAnyHorse.trim()) return
    if (swapAnyWarnings.length > 0 && !confirm(`This horse has ${swapAnyWarnings.length} warning(s):\n${swapAnyWarnings.join('\n')}\n\nAssign anyway?`)) return
    await assignSwapHorse(swapAnyHorse.trim(), null)
    setSwapAnyHorse('')
  }

  return (
    <div style={{ display: 'flex', height: '100dvh', background: 'var(--color-bg)' }}>
      <Sidebar />
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }} className='guest-main'>
        {assignmentConfirmation && <div style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', background: '#065f46', color: '#fff', padding: '12px 24px', borderRadius: 'var(--radius-md)', fontSize: 14, fontWeight: 600, boxShadow: '0 4px 20px rgba(0,0,0,0.2)', zIndex: 1000 }}>{assignmentConfirmation}</div>}

        {/* Row-limit warning banner */}
        {!guestLimitDismissed && guestLimitStatus && (guestLimitStatus.truncated || guestLimitStatus.nearingLimit) && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 20px', background: guestLimitStatus.truncated ? '#fef2f2' : '#fffbeb', borderBottom: `1px solid ${guestLimitStatus.truncated ? '#fca5a5' : '#fcd34d'}`, color: guestLimitStatus.truncated ? '#991b1b' : '#92400e', fontSize: 13, fontWeight: 500 }}>
            <span>
              {guestLimitStatus.truncated
                ? `Not all guests are loading. The database has ${guestLimitStatus.count} guests but only ${guestLimitStatus.loaded} were returned. Raise Max Rows in Supabase Settings → API.`
                : `Guest count is ${guestLimitStatus.count} of ${SUPABASE_MAX_ROWS}. Raise Max Rows in Supabase soon.`}
            </span>
            <button onClick={() => setGuestLimitDismissed(true)} style={{ flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, lineHeight: 1, color: 'inherit', opacity: 0.7, padding: '2px 4px' }}>✕</button>
          </div>
        )}

        {/* Header */}
        <div className="guest-header" style={{ background: 'var(--color-surface)', borderBottom: '1px solid var(--color-border)', paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)', paddingBottom: 12, paddingLeft: 24, paddingRight: 24, position: 'sticky', top: 0, zIndex: 100 }}>
          {/* Row 1: title + action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
            <div>
              <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>Guests</h1>
              <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginTop: 2 }}>{activeGuests.length} active · Tucson: {today}</p>
            </div>
            <div className="guest-actions" style={{ display: 'flex', gap: 10, alignItems: 'center', flexShrink: 0 }}>
              {guestViewMode === 'active' && <>
                {!isViewer && <button onClick={runAssignAll} style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>Assign All</button>}
                <button onClick={() => { setShowAnalytics(v => !v); setSelectedGuest(null) }} style={{ padding: '8px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: showAnalytics ? 'var(--color-accent-bg)' : 'var(--color-surface)', color: showAnalytics ? 'var(--color-accent)' : 'var(--color-text-2)', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>Insights</button>
                {!isViewer && <button onClick={() => setShowAdd(true)} style={{ padding: '8px 16px', borderRadius: 'var(--radius-md)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>+ Add Guest</button>}
              </>}
            </div>
          </div>
          {/* Row 2: Active/History toggle + Grid/List toggle + search */}
          <div className="guest-header-row2" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <div style={{ display: 'flex', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', overflow: 'hidden' }}>
                <button onClick={() => { setGuestViewMode('active'); setSelectedArchived(null); setSelectedHistoryGuest(null); setCurrentHistoryPage(1) }} style={{ padding: '5px 14px', fontSize: 12, fontWeight: 600, border: 'none', background: guestViewMode === 'active' ? 'var(--color-accent)' : 'var(--color-surface)', color: guestViewMode === 'active' ? '#fff' : 'var(--color-text-2)', cursor: 'pointer' }}>Active</button>
                <button onClick={() => { setGuestViewMode('history'); setSelectedGuest(null); setSelectedHistoryGuest(null); setSelectedArchived(null); fetchArchivedGuests(); setCurrentHistoryPage(1) }} style={{ padding: '5px 14px', fontSize: 12, fontWeight: 600, border: 'none', borderLeft: '1px solid var(--color-border)', background: guestViewMode === 'history' ? 'var(--color-accent)' : 'var(--color-surface)', color: guestViewMode === 'history' ? '#fff' : 'var(--color-text-2)', cursor: 'pointer' }}>History</button>
              </div>
              {guestViewMode === 'active' && (
                <button onClick={() => { const next = !guestGridView; setGuestGridView(next); localStorage.setItem('guestGridView', next ? 'grid' : 'list') }} style={{ padding: '5px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: 'var(--color-text-2)', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  {guestGridView ? '≡ List' : '⊞ Grid'}
                </button>
              )}
            </div>
            <input
              placeholder="Search name, room, horse, or group…"
              value={guestViewMode === 'history' ? historySearch : search}
              onChange={e => guestViewMode === 'history' ? (setHistorySearch(e.target.value), setCurrentHistoryPage(1)) : setSearch(e.target.value)}
              style={{ fontSize: 13, flex: 1, minWidth: 220 }}
            />
          </div>
        </div>

        {/* ── ACTIVE VIEW ── */}
        {guestViewMode === 'active' && (
          showAnalytics
            ? <GuestAnalyticsPanel guests={guests} allGuests={guests} today={today} onBack={() => setShowAnalytics(false)} />
            : <div style={{ display: 'flex', flex: 1, minHeight: 0 }} className='guest-split'>
            {/* Guest list */}
            <div style={{ width: selectedGuest ? 280 : '100%', borderRight: selectedGuest ? '1px solid var(--color-border)' : 'none', overflowY: 'auto', padding: 12, flexShrink: 0 }}>
              {loading ? <p style={{ padding: 20, color: 'var(--color-text-3)', textAlign: 'center', fontSize: 13 }}>Loading...</p>
                : filteredGuests.length === 0 ? <div style={{ padding: 32, textAlign: 'center', color: 'var(--color-text-3)' }}><div style={{ fontSize: 32, marginBottom: 8 }}>◎</div><p style={{ fontFamily: 'var(--font-display)', fontSize: 15 }}>No guests yet</p><p style={{ fontSize: 12, marginTop: 4 }}>Click + Add Guest to start</p></div>
                : (
                  <div style={{ display: guestGridView ? 'grid' : 'block', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: guestGridView ? 8 : undefined }}>
                    {filteredGuests.map(guest => {
                      const _activeAssigns = guest.horse_assignments?.filter(a => a.status === 'active' && !a.incompatible) ?? []
                      const primary = _activeAssigns.find(a => a.assignment_type === 'primary') ?? _activeAssigns.find(a => a.assignment_type === 'secondary') ?? _activeAssigns[0]
                      const isReturning = returningGuestNames.has(guest.name.toLowerCase())
                      if (guestGridView) {
                        return (
                          <div key={guest.id} onClick={() => openGuest(guest)} style={{ padding: '10px 12px', borderRadius: 'var(--radius-md)', border: `1px solid ${selectedGuest?.id === guest.id ? 'var(--color-accent)' : 'var(--color-border)'}`, background: 'var(--color-surface)', cursor: 'pointer' }}>
                            <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{guest.name}</div>
                            <div style={{ fontSize: 11, color: 'var(--color-text-3)', marginTop: 1 }}>Rm {guest.room_number}</div>
                            {primary && <div style={{ fontSize: 10, color: 'var(--color-accent)', marginTop: 2 }}>🐴 {primary.horse_name}</div>}
                            {!primary && <div style={{ fontSize: 10, color: 'var(--color-text-3)', marginTop: 2 }}>Unassigned</div>}
                            <div style={{ marginTop: 3, display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 9, padding: '1px 4px', borderRadius: 999, background: 'var(--color-accent-bg)', color: 'var(--color-accent)', fontWeight: 600 }}>{guest.riding_level}</span>
                              {checkoutSoon(guest) && <span style={{ fontSize: 9, padding: '1px 4px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', fontWeight: 600 }}>Out</span>}
                              {isReturning && <span style={{ fontSize: 9, padding: '1px 4px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9', fontWeight: 600 }}>↩</span>}
                              {guest.repeat_guest && <span style={{ fontSize: 9, padding: '1px 4px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600, border: '1px solid #cbd5e1' }}>Repeat</span>}
                              {guest.group_name && <span style={{ fontSize: 9, padding: '1px 4px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1', fontWeight: 600 }}>{guest.group_name}</span>}
                            </div>
                          </div>
                        )
                      }
                      return (
                        <div key={guest.id} onClick={() => openGuest(guest)} style={{ padding: '11px 13px', borderRadius: 'var(--radius-md)', border: `1px solid ${selectedGuest?.id === guest.id ? 'var(--color-accent)' : 'var(--color-border)'}`, background: selectedGuest?.id === guest.id ? 'var(--color-accent-bg)' : 'var(--color-surface)', marginBottom: 7, cursor: 'pointer' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: 600, fontSize: 14 }}>{guest.name}</div>
                              <div style={{ fontSize: 12, color: 'var(--color-text-3)', marginTop: 1 }}>Room {guest.room_number} · {LEVEL_LABELS[guest.riding_level] || guest.riding_level}{guest.gender ? ' · ' + guest.gender : ''}</div>
                              {primary && <div style={{ fontSize: 11, color: 'var(--color-accent)', marginTop: 2, fontWeight: 500 }}>🐴 {primary.horse_name}</div>}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-end', flexShrink: 0, marginLeft: 6 }}>
                              {checkoutSoon(guest) && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', fontWeight: 600, whiteSpace: 'nowrap' }}>Checkout {guest.check_out_date === today ? 'today' : 'tomorrow'}</span>}
                              {isReturning && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9', fontWeight: 600, border: '1px solid #c4b5fd', whiteSpace: 'nowrap' }}>Returning</span>}
                              {guest.repeat_guest && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600, border: '1px solid #cbd5e1', whiteSpace: 'nowrap' }}>Repeat</span>}
                              {guest.group_name && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1', fontWeight: 600, whiteSpace: 'nowrap' }}>{guest.group_name}</span>}
                              {guest.horse_request && !primary && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: 'var(--color-info-bg)', color: 'var(--color-info)', fontWeight: 600 }}>Request</span>}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
            </div>

            {/* Guest detail panel */}
            {selectedGuest && (
              <div
                ref={detailPanelRef}
                className={isMobile ? undefined : 'guest-profile-panel'}
                style={isMobile ? {
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  zIndex: 200,
                  background: 'var(--color-bg)',
                  overflowY: 'auto',
                } : {
                  flex: 1,
                  overflowY: 'auto',
                  padding: 20,
                  minWidth: 0,
                }}
              >
                {/* Mobile: sticky header */}
                {isMobile && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingTop: 56,
                    paddingBottom: 12,
                    paddingLeft: 16,
                    paddingRight: 16,
                    background: 'var(--color-bg)',
                    borderBottom: '1px solid var(--color-border)',
                    position: 'sticky',
                    top: 0,
                    zIndex: 10,
                  }}>
                    <button
                      onClick={() => { setSelectedGuest(null); setGuestHistory([]) }}
                      style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-1)', background: 'var(--color-bg-2)', border: '1px solid var(--color-border)', borderRadius: 20, padding: '6px 14px', cursor: 'pointer' }}
                    >← Guests</button>
                    <button
                      onClick={() => { setSelectedGuest(null); setGuestHistory([]) }}
                      style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--color-bg-2)', border: '1px solid var(--color-border)', color: 'var(--color-text-1)', fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >✕</button>
                  </div>
                )}
                <div style={{ maxWidth: isMobile ? undefined : 680, padding: isMobile ? '12px 16px 32px 16px' : undefined }}>
                  {/* Profile card */}
                  <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 18, marginBottom: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          {returningGuestNames.has(selectedGuest.name.toLowerCase()) && (
                            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9', fontWeight: 600, border: '1px solid #c4b5fd' }}>🔄 Returning</span>
                          )}
                          {selectedGuest.repeat_guest && (
                            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600, border: '1px solid #cbd5e1' }}>Repeat</span>
                          )}
                          {selectedGuest.group_name && (
                            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1', fontWeight: 600, border: '1px solid #bae6fd' }}>{selectedGuest.group_name}</span>
                          )}
                        </div>
                        {!isViewer && <p style={{ fontSize: 11, color: 'var(--color-text-muted)', marginTop: 2, fontStyle: 'italic' }}>Tap any field to edit</p>}
                      </div>
                      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
                        {checkoutSoon(selectedGuest) && <span style={{ fontSize: 11, padding: '3px 9px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', fontWeight: 600, border: '1px solid var(--color-warning-border)' }}>⚠ Checkout {selectedGuest.check_out_date === today ? 'today' : 'tomorrow'}</span>}
                        {!isViewer && <button onClick={() => checkOutGuest(selectedGuest)} style={{ fontSize: 11, padding: '3px 9px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-success-border)', background: 'var(--color-success-bg)', color: 'var(--color-success)', cursor: 'pointer', fontWeight: 600 }}>Check Out</button>}
                        {!isViewer && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); deleteGuest(selectedGuest.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); deleteGuest(selectedGuest.id); }} style={{ fontSize: 11, padding: '3px 9px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-danger-border)', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', cursor: 'pointer' }}>Remove guest</button>}
                        {!isMobile && <button onClick={() => { setSelectedGuest(null); setGuestHistory([]) }} title="Close" style={{ fontSize: 14, lineHeight: 1, background: 'none', border: '1px solid var(--color-border)', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '3px 8px', borderRadius: 'var(--radius-sm)' }}>✕</button>}
                      </div>
                    </div>
                    <div style={{ marginBottom: 10 }}>
                      <EditableField label="Name" value={selectedGuest.name} onSave={v => updateGuestField('name', v)} isViewer={isViewer} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 10 }}>
                      <EditableField label="Age" value={selectedGuest.age} onSave={v => updateGuestField('age', v)} type="number" isViewer={isViewer} />
                      <EditableField label="Weight (lbs)" value={selectedGuest.weight} onSave={v => updateGuestField('weight', v)} type="number" isViewer={isViewer} />
                      <EditableField label="Height" value={selectedGuest.height} onSave={v => updateGuestField('height', formatHeight(v))} isViewer={isViewer} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 10 }}>
                      <EditableField label="Level" value={selectedGuest.riding_level} onSave={v => updateGuestField('riding_level', v)} options={LEVELS} isViewer={isViewer} />
                      <EditableField label="Gender" value={selectedGuest.gender || ''} onSave={v => updateGuestField('gender', v)} options={[{ key: '', label: 'Not set' }, { key: 'Male', label: 'Male' }, { key: 'Female', label: 'Female' }]} isViewer={isViewer} />
                      <EditableField label="Room" value={selectedGuest.room_number} onSave={v => updateGuestField('room_number', v)} isViewer={isViewer} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                      <EditableField label="Check-in Date" value={selectedGuest.check_in_date} onSave={v => updateGuestField('check_in_date', v)} type="date" isViewer={isViewer} />
                      <EditableField label="Check-out Date" value={selectedGuest.check_out_date} onSave={v => updateGuestField('check_out_date', v)} type="date" isViewer={isViewer} />
                    </div>
                    <div style={{ marginBottom: 8 }}><EditableField label="Notes" value={selectedGuest.notes || ''} onSave={v => updateGuestField('notes', v)} isViewer={isViewer} /></div>
                    <div style={{ position: 'relative' }}>
                      <EditableField label="Horse Request" value={selectedGuest.horse_request || ''} onSave={v => updateGuestField('horse_request', v)} isViewer={isViewer} />
                      {!isViewer && selectedGuest.horse_request && (() => {
                        const reqH = dbHorses.find(h => h.name.trim().toLowerCase() === selectedGuest.horse_request.trim().toLowerCase())
                        const reqInactive = reqH && (!reqH.is_active || reqH.is_deceased)
                        if (reqInactive) {
                          return <span style={{ position: 'absolute', right: 8, bottom: 8, fontSize: 10, padding: '2px 6px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', fontWeight: 600 }}>{reqH.is_deceased ? 'Deceased' : 'Inactive'}</span>
                        }
                        return (
                          <button
                            onClick={() => assignHorse(selectedGuest.horse_request, activeAssignments.length === 0 ? 'primary' : 'secondary')}
                            disabled={assigningHorse === selectedGuest.horse_request}
                            style={{ position: 'absolute', right: 8, bottom: 8, padding: '3px 8px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                          >
                            {assigningHorse === selectedGuest.horse_request ? '...' : 'Assign'}
                          </button>
                        )
                      })()}
                    </div>
                    {(!isViewer || selectedGuest.group_id) && (
                    <div style={{ background: 'var(--color-bg)', borderRadius: 'var(--radius-sm)', padding: '9px 11px', border: '1px solid var(--color-border)', marginTop: 8 }}>
                      <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Group</div>
                      <GroupSelect groupId={selectedGuest.group_id ?? null} groupName={selectedGuest.group_name ?? ''} onChange={updateGuestGroup} groups={groups} isViewer={isViewer} />
                    </div>
                    )}
                    <div style={{ background: 'var(--color-bg)', borderRadius: 'var(--radius-sm)', padding: '9px 11px', border: '1px solid var(--color-border)', marginTop: 8 }}>
                      <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Repeat Guest</div>
                      {isViewer ? (
                        <div style={{ fontSize: 14, fontWeight: 600 }}>{selectedGuest.repeat_guest ? 'Yes' : 'No'}</div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6 }}>
                          {([false, true] as const).map(val => (
                            <button key={String(val)} type="button" onClick={() => updateGuestRepeat(val)} style={{ padding: '4px 12px', borderRadius: 999, fontSize: 12, cursor: 'pointer', fontWeight: !!selectedGuest.repeat_guest === val ? 600 : 400, border: `1px solid ${!!selectedGuest.repeat_guest === val ? 'var(--color-accent)' : 'var(--color-border)'}`, background: !!selectedGuest.repeat_guest === val ? 'var(--color-accent)' : 'var(--color-surface)', color: !!selectedGuest.repeat_guest === val ? '#fff' : 'var(--color-text-2)' }}>{val ? 'Yes' : 'No'}</button>
                          ))}
                        </div>
                      )}
                    </div>
                    {selectedGuest.repeat_guest && (
                      <div style={{ marginTop: 8 }}>
                        <EditableField label="Repeat notes" value={selectedGuest.repeat_guest_notes || ''} onSave={v => updateGuestField('repeat_guest_notes', v)} isViewer={isViewer} />
                      </div>
                    )}
                  </div>

                  {/* Assigned horses */}
                  <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 18, marginBottom: 14 }}>
                    <h3 style={{ fontSize: 12, fontWeight: 600, marginBottom: 12, color: 'var(--color-text-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Assigned Horses</h3>
                    {activeAssignments.length === 0 ? <p style={{ fontSize: 13, color: 'var(--color-text-muted)', fontStyle: 'italic' }}>None assigned yet</p>
                      : activeAssignments.map((a, i) => {
                        return (
                          <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 11px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', marginBottom: 7, background: 'var(--color-bg)' }}>
                            <span style={{ fontSize: 16 }}>🐴</span>
                            <div style={{ flex: 1 }}>
                              <span style={{ fontWeight: 600, fontSize: 13 }}>{a.horse_name}</span>
                              {!isViewer && <button onClick={() => updateAssignmentType(a.id, a.assignment_type)} title="Tap to cycle: primary → secondary → additional" style={{ fontSize: 10, marginLeft: 7, padding: '1px 6px', borderRadius: 999, background: a.assignment_type === 'primary' ? 'var(--color-success-bg)' : a.assignment_type === 'secondary' ? 'var(--color-warning-bg)' : 'var(--color-info-bg)', color: a.assignment_type === 'primary' ? 'var(--color-success)' : a.assignment_type === 'secondary' ? 'var(--color-warning)' : 'var(--color-info)', fontWeight: 600, cursor: 'pointer', border: 'none' }}>{a.assignment_type} ↻</button>}
                              {isViewer && <span style={{ fontSize: 10, marginLeft: 7, padding: '1px 6px', borderRadius: 999, background: a.assignment_type === 'primary' ? 'var(--color-success-bg)' : a.assignment_type === 'secondary' ? 'var(--color-warning-bg)' : 'var(--color-info-bg)', color: a.assignment_type === 'primary' ? 'var(--color-success)' : a.assignment_type === 'secondary' ? 'var(--color-warning)' : 'var(--color-info)', fontWeight: 600 }}>{a.assignment_type}</span>}
                            </div>
                            {!isViewer && <button onClick={() => setSwapTarget({ horseName: a.horse_name, assignmentId: a.id, assignmentType: a.assignment_type })} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-warning-border)', background: 'var(--color-warning-bg)', color: 'var(--color-warning)', cursor: 'pointer' }}>Swap horse</button>}
                            {!isViewer && <button onClick={() => removeAssignment(a.id)} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-danger-border)', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', cursor: 'pointer' }}>Remove</button>}
                          </div>
                        )
                      })}

                    {/* Doesn't work pills with clear option */}
                    {incompatibleHorses.length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <p style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5 }}>Not a fit:</p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {incompatibleHorses.map(a => (
                            <span key={a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)' }}>
                              {a.horse_name}{a.reason ? ` — ${a.reason}` : ''}
                              {!isViewer && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); clearDoesntWork(a.horse_name, a.id); }} onTouchEnd={(e) => { e.preventDefault(); e.stopPropagation(); clearDoesntWork(a.horse_name, a.id); }} title="Clear this signal" style={{ marginLeft: 2, background: 'none', border: 'none', cursor: 'pointer', fontSize: 10, color: 'var(--color-danger)', padding: 0, lineHeight: 1, opacity: 0.7, minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {!isViewer && (
                    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--color-border)' }}>
                      <p style={{ fontSize: 11, color: 'var(--color-text-3)', marginBottom: 7, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Manual assignment</p>
                      <div style={{ display: 'flex', gap: 7 }}>
                        <HorseAutocomplete value={manualHorse} onChange={setManualHorse} placeholder="Type horse name..." horses={dbHorses.filter(h => h.is_active && !h.is_deceased).map(h => h.name)} />
                        <select value={manualType} onChange={e => setManualType(e.target.value)} style={{ fontSize: 13, width: 120 }}>
                          <option value="primary">Primary</option><option value="secondary">Secondary</option><option value="additional">Additional</option>
                        </select>
                        <button onClick={saveManualHorse} disabled={savingManual || !manualHorse.trim()} style={{ padding: '8px 13px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{savingManual ? 'Saving...' : 'Assign'}</button>
                      </div>
                    </div>
                    )}
                  </div>

                  {/* From past visits — Not-a-fit horses from prior stays (read-only) */}
                  {pastVisitRecords.length > 0 && (
                    <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-danger-border)', borderRadius: 'var(--radius-lg)', padding: 18, marginBottom: 14 }}>
                      <h3 style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: 'var(--color-danger)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>From Past Visits</h3>
                      <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginBottom: 8 }}>Not a fit on prior stays:</p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {pastVisitRecords.map(r => (
                          <span key={r.id} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)' }}>
                            {r.horse_name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Horse matches */}
                  <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 18, marginBottom: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <div>
                        <h3 style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Horse Matches</h3>
                      </div>
                      <button onClick={() => runMatch(selectedGuest, dismissedHorses)} style={{ fontSize: 11, padding: '3px 9px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', color: 'var(--color-text-2)', cursor: 'pointer' }}>Refresh all</button>
                    </div>
                    {matchRequestNote && <p style={{ fontSize: 11, color: 'var(--color-text-3)', padding: '4px 0 8px', fontStyle: 'italic' }}>ℹ {matchRequestNote}</p>}
                    {matchLoading && matches.length === 0 ? <p style={{ fontSize: 13, color: 'var(--color-text-3)', padding: '12px 0' }}>Scanning the herd...</p>
                      : matches.length === 0 ? (matchError ? <p style={{ fontSize: 13, color: '#dc2626' }}>{matchError}</p> : <p style={{ fontSize: 13, color: 'var(--color-text-3)' }}>No matches found</p>)
                      : <>{matches.map((m, i) => {
                        const isDouble = m.availability === 'double_assigned'; const isSingle = m.availability === 'single_assigned'
                        return (
                          <div key={m.name} style={{ border: `1px solid ${m.from_request ? 'var(--color-accent)' : isDouble ? 'var(--color-warning-border)' : 'var(--color-border)'}`, borderRadius: 'var(--radius-md)', padding: '11px 13px', marginBottom: 9, background: m.from_request ? 'var(--color-accent-bg)' : isDouble ? 'var(--color-warning-bg)' : 'var(--color-bg)' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, marginBottom: 7 }}>
                              <span style={{ fontSize: 16 }}>🐴</span>
                              <div style={{ flex: 1 }}><span style={{ fontWeight: 600, fontSize: 13 }}>{m.name}</span></div>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                {m.from_request && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-accent)', color: '#fff', fontWeight: 600 }}>Requested</span>}
                                <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-info-bg)', color: 'var(--color-info)', fontWeight: 600 }}>#{i + 1}</span>
                                <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, fontWeight: 600, background: m.fit === 'exact' ? 'var(--color-success-bg)' : 'var(--color-warning-bg)', color: m.fit === 'exact' ? 'var(--color-success)' : 'var(--color-warning)' }}>{m.fit === 'exact' ? 'Exact' : 'Adjacent'}</span>
                                {isDouble && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 600 }}>Double</span>}
                                {isSingle && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-info-bg)', color: 'var(--color-info)', fontWeight: 600 }}>Assigned</span>}
                                {m.checkingOutToday && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning-border)', fontWeight: 600 }}>Checking out today</span>}
                                {m.rodeThisBefore && (
                                  <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9', fontWeight: 600, border: '1px solid #c4b5fd' }}>
                                    {m.pastMatchQuality === 1 ? '✓ Good match' : '🔄 Rode before'}
                                  </span>
                                )}
                                {m.shoeWarning === 'red' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fee2e2', color: '#dc2626', fontWeight: 600, border: '1px solid #fca5a5' }}>🔴 Shoes</span>}
                                {m.shoeWarning === 'amber' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 600, border: '1px solid #fcd34d' }}>🟠 Shoes</span>}
                              </div>
                            </div>
                            <p style={{ fontSize: 12, color: 'var(--color-text-2)', lineHeight: 1.5, marginBottom: m.warning ? 7 : 0 }}>{m.reason}</p>
                            {m.warning && <p style={{ fontSize: 11, color: 'var(--color-warning)', padding: '4px 7px', background: 'rgba(255,255,255,0.5)', borderRadius: 'var(--radius-sm)', marginBottom: 7 }}>⚠ {m.warning}</p>}
                            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                              {!isViewer && <button onClick={() => assignHorse(m.name, activeAssignments.length === 0 ? 'primary' : activeAssignments.length === 1 ? 'secondary' : 'additional', m.from_request ? 'match_request' : 'matches', matches.map(mm => mm.name))} disabled={assigningHorse !== null} style={{ flex: 1, padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: assigningHorse !== null ? 'not-allowed' : 'pointer', opacity: assigningHorse !== null && assigningHorse !== m.name ? 0.5 : 1 }}>{assigningHorse === m.name ? 'Assigning...' : 'Assign'}</button>}
                              <button onClick={() => dismissHorse(m.name)} style={{ padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', fontSize: 12, color: 'var(--color-text-3)', cursor: 'pointer' }}>✕</button>
                            </div>
                          </div>
                        )
                      })}{matchLoading && <p style={{ fontSize: 12, color: 'var(--color-text-3)', textAlign: 'center', padding: '6px 0', fontStyle: 'italic' }}>Finding more matches...</p>}</>}
                  </div>

                  {/* Ride history for this visit */}
                  {(guestHistory.length > 0 || historyLoading) && (
                    <div style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', padding: 18 }}>
                      <h3 style={{ fontSize: 12, fontWeight: 600, marginBottom: 12, color: 'var(--color-text-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Ride History</h3>
                      {historyLoading ? <p style={{ fontSize: 13, color: 'var(--color-text-3)' }}>Loading...</p>
                        : guestHistory.map(rec => (
                          <div key={rec.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid var(--color-border)' }}>
                            <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>🐴 {rec.horse_name}</span>
                            {rec.match_quality === 1 && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-success-bg)', color: 'var(--color-success)', border: '1px solid var(--color-success-border)', fontWeight: 600 }}>Good match</span>}
                            <span style={{ fontSize: 11, color: 'var(--color-text-3)' }}>{rec.assigned_date}</span>
                            {rec.doesnt_work && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fee2e2', color: '#dc2626', border: '1px solid #fca5a5', fontWeight: 600 }}>{rec.doesnt_work_reason ? `✗ ${rec.doesnt_work_reason}` : "Didn't work"}</span>}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── HISTORY VIEW ── */}
        {guestViewMode === 'history' && (
          <div style={{ display: 'flex', flex: 1, minHeight: 0 }} className='guest-split'>
            {/* Archived guest list — document/table style */}
            <div style={{ width: (selectedArchived || selectedHistoryGuest) ? 320 : '100%', maxWidth: (selectedArchived || selectedHistoryGuest) ? 320 : 'none', borderRight: (selectedArchived || selectedHistoryGuest) ? '1px solid var(--color-border)' : 'none', overflowY: 'auto', flexShrink: 0, background: 'var(--color-surface)' }}>
              {archivedLoading ? (
                <p style={{ padding: 20, color: 'var(--color-text-3)', textAlign: 'center', fontSize: 13 }}>Loading history...</p>
              ) : filteredCheckedOut.length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center', color: 'var(--color-text-3)' }}>
                  <div style={{ fontSize: 28, marginBottom: 8 }}>📋</div>
                  <p style={{ fontFamily: 'var(--font-display)', fontSize: 14 }}>{historySearch ? 'No matches' : 'No checked-out guests yet'}</p>
                  <p style={{ fontSize: 12, marginTop: 4 }}>Past guests appear here after Check Out</p>
                </div>
              ) : (
                <>
                  {/* Count + column header row */}
                  <div style={{ padding: '6px 14px', borderBottom: '1px solid var(--color-border)', fontSize: 11, color: 'var(--color-text-3)' }}>{filteredCheckedOut.length} total guests</div>
                  <div style={{ display: 'grid', gridTemplateColumns: isViewer ? '1fr 90px 44px' : '1fr 90px 44px 28px', gap: 8, padding: '7px 14px', borderBottom: '2px solid var(--color-border)', position: 'sticky', top: 0, background: 'var(--color-surface)', zIndex: 1 }}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Guest</span>
                    <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Last visit</span>
                    <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: 'right' }}>Signals</span>
                    {!isViewer && <span />}
                  </div>
                  {pagedCheckedOut.map(g => {
                    const agRaw = archivedGuests.find(a => a.guest_id === g.id)
                      ?? archivedGuests.find(a => !a.guest_id && a.guest_name === g.name)
                    // Only treat as "has ride records" when there are real horse names — guests with empty horse_assignments
                    // always appear in archivedGuests, so agRaw alone isn't enough to know rides exist.
                    const ag = agRaw?.records.some(r => r.horse_name && r.horse_name !== '—') ? agRaw : null
                    const doesntWorkRecs = agRaw?.records.filter(r => r.doesnt_work) || []
                    const goodRecs = agRaw?.records.filter(r => !r.doesnt_work && r.match_quality === 1 && !r.loves_horse) || []
                    const uniqueHorses = agRaw?.records.map(r => r.horse_name).filter((n, i, a) => a.indexOf(n) === i) || []
                    const isSelected = selectedHistoryGuest?.id === g.id
                    return (
                      <div key={g.id} onClick={() => {
                        if (isSelected) { setSelectedArchived(null); setSelectedHistoryGuest(null) }
                        else { setSelectedArchived(ag || null); setSelectedHistoryGuest(g); setHistoryAddHorseOpen(false); setHistoryHorseInput('') }
                      }}
                        style={{ display: 'grid', gridTemplateColumns: isViewer ? '1fr 90px 44px' : '1fr 90px 44px 28px', gap: 8, padding: '9px 14px', borderBottom: '1px solid var(--color-border)', background: isSelected ? 'var(--color-accent-bg)' : 'transparent', borderLeft: `3px solid ${isSelected ? 'var(--color-accent)' : 'transparent'}`, cursor: 'pointer' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--color-text-3)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {uniqueHorses.slice(0, 3).join(', ')}{uniqueHorses.length > 3 ? ` +${uniqueHorses.length - 3}` : ''}
                          </div>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--color-text-3)', paddingTop: 2 }}>{(g.checked_out_at || '').slice(0, 10)}</div>
                        <div style={{ display: 'flex', gap: 3, alignItems: 'flex-start', paddingTop: 2, justifyContent: 'flex-end' }}>
                          {goodRecs.length > 0 && <span title={`Good match: ${goodRecs.map(r => r.horse_name).join(', ')}`} style={{ fontSize: 11, color: 'var(--color-success)', fontWeight: 700 }}>✓</span>}
                          {doesntWorkRecs.length > 0 && <span title={`Didn't work: ${doesntWorkRecs.map(r => r.horse_name).join(', ')}`} style={{ fontSize: 11, color: '#dc2626', fontWeight: 700 }}>✗</span>}
                        </div>
                        {!isViewer && (
                          <div style={{ display: 'flex', alignItems: 'flex-start', paddingTop: 1 }}>
                            <button
                              onClick={e => { e.stopPropagation(); setDeleteHistoryTarget(g) }}
                              title="Remove from history"
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-muted)', fontSize: 13, padding: '1px 3px', lineHeight: 1, opacity: 0.45, borderRadius: 'var(--radius-sm)' }}
                            >✕</button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {filteredCheckedOut.length > HISTORY_PAGE_SIZE && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderTop: '2px solid var(--color-border)' }}>
                      <button onClick={() => setCurrentHistoryPage(p => Math.max(1, p - 1))} disabled={currentHistoryPage === 1} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: currentHistoryPage === 1 ? 'var(--color-text-muted)' : 'var(--color-text-2)', cursor: currentHistoryPage === 1 ? 'default' : 'pointer' }}>← Previous</button>
                      <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>Page {currentHistoryPage} of {historyTotalPages}</span>
                      <button onClick={() => setCurrentHistoryPage(p => Math.min(historyTotalPages, p + 1))} disabled={currentHistoryPage === historyTotalPages} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', color: currentHistoryPage === historyTotalPages ? 'var(--color-text-muted)' : 'var(--color-text-2)', cursor: currentHistoryPage === historyTotalPages ? 'default' : 'pointer' }}>Next →</button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Archived guest detail — document style */}
            {(selectedArchived || selectedHistoryGuest) && (
              <div style={isMobile ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 200, background: 'var(--color-bg)', overflowY: 'auto' } : { flex: 1, overflowY: 'auto', padding: '24px 28px', minWidth: 0, background: 'var(--color-bg)' }}>
                {isMobile && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 56, paddingBottom: 12, paddingLeft: 16, paddingRight: 16, background: 'var(--color-bg)', borderBottom: '1px solid var(--color-border)', position: 'sticky', top: 0, zIndex: 10 }}>
                    <button onClick={() => { setSelectedArchived(null); setSelectedHistoryGuest(null) }} style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-1)', background: 'var(--color-bg-2)', border: '1px solid var(--color-border)', borderRadius: 20, padding: '6px 14px', cursor: 'pointer' }}>← History</button>
                    <button onClick={() => { setSelectedArchived(null); setSelectedHistoryGuest(null) }} style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--color-bg-2)', border: '1px solid var(--color-border)', color: 'var(--color-text-1)', fontSize: 16, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                  </div>
                )}
                <div style={isMobile ? { padding: '12px 16px 32px 16px' } : {}}>
                {!isMobile && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
                    <button onClick={() => { setSelectedArchived(null); setSelectedHistoryGuest(null) }} title="Close" style={{ fontSize: 14, lineHeight: 1, background: 'none', border: '1px solid var(--color-border)', cursor: 'pointer', color: 'var(--color-text-muted)', padding: '3px 8px', borderRadius: 'var(--radius-sm)' }}>✕</button>
                  </div>
                )}
                {selectedArchived ? (
                <div style={{ maxWidth: 580 }}>
                  {/* Document header */}
                  <div style={{ marginBottom: 20, paddingBottom: 16, borderBottom: '2px solid var(--color-border)' }}>
                    <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>{selectedArchived.guest_name}</h2>
                    <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginTop: 4 }}>
                      Last visit archived {selectedArchived.checkout_date.slice(0, 10)} · {selectedArchived.records.length} ride record{selectedArchived.records.length !== 1 ? 's' : ''}
                    </p>
                    {/* Signal summary line */}
                    {(() => {
                      const dw = selectedArchived.records.filter(r => r.doesnt_work).map(r => r.horse_name)
                      const gm = selectedArchived.records.filter(r => !r.doesnt_work && r.match_quality === 1 && !r.loves_horse).map(r => r.horse_name)
                      return (dw.length > 0 || gm.length > 0) ? (
                        <div style={{ display: 'flex', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
                          {gm.length > 0 && <span style={{ fontSize: 12, color: 'var(--color-success)', fontWeight: 600 }}>✓ Good match: {gm.filter((n, i, a) => a.indexOf(n) === i).join(', ')}</span>}
                          {dw.length > 0 && <span style={{ fontSize: 12, color: '#dc2626', fontWeight: 600 }}>✗ Didn't work: {dw.filter((n, i, a) => a.indexOf(n) === i).join(', ')}</span>}
                        </div>
                      ) : null
                    })()}
                  </div>

                  {/* Guest details grid */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 16 }}>
                    {[
                      { label: 'Weight', value: selectedHistoryGuest!.weight ? `${selectedHistoryGuest!.weight} lbs` : '—' },
                      { label: 'Height', value: selectedHistoryGuest!.height || '—' },
                      { label: 'Age', value: selectedHistoryGuest!.age ? String(selectedHistoryGuest!.age) : '—' },
                      { label: 'Level', value: LEVEL_LABELS[selectedHistoryGuest!.riding_level] || selectedHistoryGuest!.riding_level || '—' },
                      { label: 'Gender', value: selectedHistoryGuest!.gender || '—' },
                      { label: 'Room', value: selectedHistoryGuest!.room_number || '—' },
                      { label: 'Check-in', value: selectedHistoryGuest!.check_in_date || '—' },
                    ].map(field => (
                      <div key={field.label} style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', border: '1px solid var(--color-border)' }}>
                        <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>{field.label}</div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{field.value}</div>
                      </div>
                    ))}
                  </div>
                  {selectedHistoryGuest!.notes && (
                    <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', border: '1px solid var(--color-border)', marginBottom: 16 }}>
                      <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>Notes</div>
                      <div style={{ fontSize: 13 }}>{selectedHistoryGuest!.notes}</div>
                    </div>
                  )}

                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>Ride History</div>
                  {/* Ride history table */}
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                        <th style={{ textAlign: 'left', padding: '5px 8px', fontSize: 10, color: 'var(--color-text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Date</th>
                        <th style={{ textAlign: 'left', padding: '5px 8px', fontSize: 10, color: 'var(--color-text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Horse</th>
                        <th style={{ textAlign: 'left', padding: '5px 8px', fontSize: 10, color: 'var(--color-text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Signal</th>
                        <th style={{ textAlign: 'left', padding: '5px 8px', fontSize: 10, color: 'var(--color-text-3)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const rides = selectedArchived.records.filter(r => r.source !== 'checkout_only')
                        if (rides.length === 0) return (
                          <tr>
                            <td colSpan={4} style={{ padding: '12px 8px', color: 'var(--color-text-3)', fontSize: 12 }}>No rides recorded during this visit</td>
                          </tr>
                        )
                        return rides.map(rec => (
                          <tr key={rec.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                            <td style={{ padding: '9px 8px', fontSize: 12, color: 'var(--color-text-3)', whiteSpace: 'nowrap' }}>{rec.assigned_date}</td>
                            <td style={{ padding: '9px 8px', fontSize: 13, fontWeight: 500 }}>{rec.horse_name}</td>
                            <td style={{ padding: '9px 8px', fontSize: 12 }}>
                              {rec.match_quality === 1 && <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>✓ Good match</span>}
                              {rec.doesnt_work && <span style={{ color: '#dc2626', fontWeight: 600 }}>{rec.doesnt_work_reason ? `✗ ${rec.doesnt_work_reason}` : "✗ Didn't work"}</span>}
                            </td>
                            <td style={{ padding: '9px 8px', fontSize: 11, color: 'var(--color-text-3)', textTransform: 'capitalize' }}>{rec.assignment_type}</td>
                          </tr>
                        ))
                      })()}
                    </tbody>
                  </table>
                </div>
                ) : (
                <div style={{ maxWidth: 580 }}>
                  {/* Header */}
                  <div style={{ marginBottom: 20, paddingBottom: 16, borderBottom: '2px solid var(--color-border)' }}>
                    <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>{selectedHistoryGuest!.name}</h2>
                    <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginTop: 4 }}>
                      Checked out {(selectedHistoryGuest!.checked_out_at || '').slice(0, 10)}
                    </p>
                  </div>
                  {/* Guest details grid — read-only */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 16 }}>
                    {[
                      { label: 'Weight', value: selectedHistoryGuest!.weight ? `${selectedHistoryGuest!.weight} lbs` : '—' },
                      { label: 'Height', value: selectedHistoryGuest!.height || '—' },
                      { label: 'Age', value: selectedHistoryGuest!.age ? String(selectedHistoryGuest!.age) : '—' },
                      { label: 'Level', value: LEVEL_LABELS[selectedHistoryGuest!.riding_level] || selectedHistoryGuest!.riding_level || '—' },
                      { label: 'Gender', value: selectedHistoryGuest!.gender || '—' },
                      { label: 'Room', value: selectedHistoryGuest!.room_number || '—' },
                      { label: 'Check-in', value: selectedHistoryGuest!.check_in_date || '—' },
                    ].map(field => (
                      <div key={field.label} style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', border: '1px solid var(--color-border)' }}>
                        <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>{field.label}</div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{field.value}</div>
                      </div>
                    ))}
                  </div>
                  {selectedHistoryGuest!.notes && (
                    <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-sm)', padding: '8px 10px', border: '1px solid var(--color-border)', marginBottom: 16 }}>
                      <div style={{ fontSize: 10, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 3 }}>Notes</div>
                      <div style={{ fontSize: 13 }}>{selectedHistoryGuest!.notes}</div>
                    </div>
                  )}
                  {/* Horse assignments from horse_assignments table */}
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 10 }}>Horse Assignments</div>
                  {(() => {
                    const assignments = (selectedHistoryGuest!.horse_assignments || []).filter(a => a.horse_name && a.horse_name !== '—')
                    if (assignments.length === 0) return (
                      <div>
                        <p style={{ fontSize: 13, color: 'var(--color-text-muted)', fontStyle: 'italic', marginBottom: historyAddHorseOpen ? 8 : 0 }}>No ride records found</p>
                        {!isViewer && (historyAddHorseOpen ? (
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            <div style={{ flex: 1 }}>
                              <HorseAutocomplete
                                value={historyHorseInput}
                                onChange={setHistoryHorseInput}
                                placeholder="Horse name..."
                                horses={dbHorses.filter(h => h.is_active && !h.is_deceased).map(h => h.name)}
                              />
                            </div>
                            <button
                              disabled={!historyHorseInput.trim() || historyHorseSaving}
                              onClick={async () => {
                                const horseName = historyHorseInput.trim()
                                if (!horseName || !selectedHistoryGuest) return
                                setHistoryHorseSaving(true)
                                try {
                                  const res = await fetch('/api/assignments', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ guest_id: selectedHistoryGuest.id, horse_name: horseName, assignment_type: 'primary', status: 'active', incompatible: false, requested_by_guest: false }),
                                  })
                                  if (!res.ok) throw new Error('Save failed')
                                  const { assignment } = await res.json()
                                  const newA = { id: assignment?.id || '', horse_name: horseName, assignment_type: 'primary', status: 'active', incompatible: false, requested_by_guest: false, reason: '' }
                                  setSelectedHistoryGuest(prev => prev ? { ...prev, horse_assignments: [...(prev.horse_assignments || []), newA] } : prev)
                                  setGuests(prev => prev.map(g => g.id === selectedHistoryGuest.id ? { ...g, horse_assignments: [...(g.horse_assignments || []), newA] } : g))
                                  fetchArchivedGuests({ silent: true })
                                  setHistoryAddHorseOpen(false)
                                  setHistoryHorseInput('')
                                } catch (err) {
                                  console.error('[history] save horse error:', err)
                                } finally {
                                  setHistoryHorseSaving(false)
                                }
                              }}
                              style={{ padding: '5px 14px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: historyHorseInput.trim() && !historyHorseSaving ? 'pointer' : 'not-allowed', opacity: historyHorseInput.trim() && !historyHorseSaving ? 1 : 0.5, whiteSpace: 'nowrap' }}
                            >{historyHorseSaving ? 'Saving…' : 'Save'}</button>
                            <button
                              onClick={() => { setHistoryAddHorseOpen(false); setHistoryHorseInput('') }}
                              style={{ padding: '5px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', background: 'none', color: 'var(--color-text-2)', fontSize: 12, cursor: 'pointer' }}
                            >Cancel</button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setHistoryAddHorseOpen(true)}
                            style={{ marginTop: 6, fontSize: 12, color: 'var(--color-accent)', background: 'none', border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-sm)', padding: '3px 10px', cursor: 'pointer', fontWeight: 600 }}
                          >+ Add horse</button>
                        ))}
                      </div>
                    )
                    return assignments.map((a, i) => (
                      <div key={a.id || i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--color-surface)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--color-border)', marginBottom: 6 }}>
                        <span style={{ fontSize: 16 }}>🐴</span>
                        <span style={{ fontWeight: 600, fontSize: 13, flex: 1 }}>{a.horse_name}</span>
                        <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: 'var(--color-success-bg)', color: 'var(--color-success)', fontWeight: 600, border: '1px solid var(--color-success-border)', textTransform: 'capitalize' }}>{a.assignment_type}</span>
                        {a.incompatible && <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 999, background: '#fee2e2', color: '#dc2626', fontWeight: 600, border: '1px solid #fca5a5' }}>Didn't work</span>}
                      </div>
                    ))
                  })()}

                  {/* Swap history for checked-out guest */}
                  {historyRemovedAssignments.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>Swap History</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {historyRemovedAssignments.map(a => (
                          <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {a.incompatible ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)' }}>
                                {a.horse_name}{a.reason ? ` — ${a.reason}` : ''} — not a fit
                                {!isViewer && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeSwapRecord(a) }} title="Remove swap record" style={{ marginLeft: 2, background: 'none', border: 'none', cursor: 'pointer', fontSize: 10, color: 'var(--color-danger)', padding: 0, lineHeight: 1, opacity: 0.7, minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>}
                              </span>
                            ) : (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, padding: '2px 7px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', border: '1px solid #e2e8f0' }}>
                                {a.horse_name}{a.swap_reason ? ` — ${formatLabel(a.swap_reason)}` : ' — swapped off'}
                                {!isViewer && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); removeSwapRecord(a) }} title="Remove swap record" style={{ marginLeft: 2, background: 'none', border: 'none', cursor: 'pointer', fontSize: 10, color: '#64748b', padding: 0, lineHeight: 1, opacity: 0.7, minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>}
                              </span>
                            )}
                            {a.removed_at && <span style={{ fontSize: 10, color: 'var(--color-text-muted)' }}>{a.removed_at.slice(0, 10)}</span>}
                          </div>
                        ))}
                      </div>
                      {swapRecordError && <p style={{ fontSize: 12, color: 'var(--color-danger)', marginTop: 6 }}>{swapRecordError}</p>}
                    </div>
                  )}

                  {/* From past visits — Not-a-fit on prior stays (read-only) */}
                  {pastVisitRecords.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-danger)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>From Past Visits</div>
                      <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginBottom: 6 }}>Not a fit on prior stays:</p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                        {pastVisitRecords.map(r => (
                          <span key={r.id} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)' }}>
                            {r.horse_name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                )}
                </div>
              </div>
            )}
          </div>
        )}

        <style dangerouslySetInnerHTML={{ __html: `
          @media (max-width: 768px) {
            .guest-main { overflow-y: auto !important; display: block !important; -webkit-overflow-scrolling: touch !important; touch-action: pan-y !important; }
            .guest-split { flex-direction: column !important; height: auto !important; flex: initial !important; min-height: initial !important; }
            .guest-split > div:first-child { width: 100% !important; border-right: none !important; border-bottom: 1px solid #e8e0d5; overflow-y: visible !important; }
            .guest-profile-panel { position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; bottom: 0 !important; z-index: 200 !important; background: var(--color-bg) !important; overflow-y: auto !important; padding: 0 !important; -webkit-overflow-scrolling: touch !important; }
            .guest-header { padding-left: 12px !important; padding-right: 12px !important; padding-top: max(12px, env(safe-area-inset-top)) !important; }
            .guest-actions { flex-wrap: wrap !important; justify-content: flex-end !important; }
            .guest-header-row2 { flex-wrap: wrap !important; }
            .guest-header-row2 > input { flex: 1 1 100% !important; min-width: 0 !important; width: 100% !important; }
            .add-guest-modal input, .add-guest-modal select, .add-guest-modal textarea { min-height: 44px !important; }
          }
        ` }} />
      </main>

      {!isViewer && showAdd && <AddGuestModal onClose={() => setShowAdd(false)} onSaved={fetchGuests} horses={dbHorses.filter(h => h.is_active && !h.is_deceased)} allHorses={dbHorses} groups={groups} currentGuests={activeGuests} today={today} />}

      {/* Swap horse modal */}
      {swapTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
          <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', padding: 22, width: '100%', maxWidth: swapStep === 3 ? 600 : 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700 }}>Swap horse — {swapTarget.horseName}</h3>
              <button onClick={resetSwap} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--color-text-3)', lineHeight: 1 }}>✕</button>
            </div>

            {swapStep === 1 && (
              <>
                <p style={{ fontSize: 13, color: 'var(--color-text-2)', marginBottom: 14 }}>Why are we swapping?</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 18 }}>
                  {([
                    { key: 'guest_request', label: 'Guest request' },
                    { key: 'horse_issue',   label: 'Horse issue' },
                    { key: 'staff',         label: 'Staff decision' },
                  ] as const).map(cat => (
                    <button
                      key={cat.key}
                      onClick={() => setSwapCategory(cat.key)}
                      style={{ padding: '10px 14px', borderRadius: 'var(--radius-md)', border: `2px solid ${swapCategory === cat.key ? 'var(--color-accent)' : 'var(--color-border)'}`, background: swapCategory === cat.key ? 'var(--color-accent-bg)' : 'var(--color-surface)', color: swapCategory === cat.key ? 'var(--color-accent)' : 'var(--color-text-2)', fontSize: 13, fontWeight: swapCategory === cat.key ? 600 : 400, cursor: 'pointer', textAlign: 'left' }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 9 }}>
                  <button onClick={resetSwap} style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}>Cancel</button>
                  <button onClick={() => swapCategory && setSwapStep(2)} disabled={!swapCategory} style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: swapCategory ? 'pointer' : 'not-allowed', opacity: swapCategory ? 1 : 0.5 }}>Next →</button>
                </div>
              </>
            )}

            {swapStep === 2 && swapCategory && (
              <>
                <p style={{ fontSize: 11, color: 'var(--color-text-3)', marginBottom: 12 }}>
                  {swapCategory === 'guest_request' ? 'Guest request' : swapCategory === 'horse_issue' ? 'Horse issue' : 'Staff decision'}
                  {swapCategory !== 'staff' && ' — select a reason'}
                </p>

                {swapCategory === 'guest_request' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    {([
                      { key: 'too_much_horse',    label: 'Too much horse' },
                      { key: 'too_slow',           label: 'Too slow' },
                      { key: 'behavior',           label: 'Behavior issue' },
                      { key: 'guest_preference',   label: 'Guest preference' },
                      { key: 'other',              label: 'Other' },
                    ] as const).map(r => (
                      <button key={r.key} onClick={() => setSwapReason(r.key)} style={{ padding: '4px 11px', borderRadius: 999, border: `1px solid ${swapReason === r.key ? 'var(--color-accent)' : 'var(--color-border)'}`, background: swapReason === r.key ? 'var(--color-accent)' : 'var(--color-surface)', color: swapReason === r.key ? '#fff' : 'var(--color-text-2)', fontSize: 12, cursor: 'pointer', fontWeight: swapReason === r.key ? 600 : 400 }}>{r.label}</button>
                    ))}
                  </div>
                )}

                {swapCategory === 'horse_issue' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                    {([
                      { key: 'lame',         label: 'Lame' },
                      { key: 'sore',         label: 'Sore' },
                      { key: 'other_health', label: 'Other health' },
                    ] as const).map(r => (
                      <button key={r.key} onClick={() => setSwapReason(r.key)} style={{ padding: '4px 11px', borderRadius: 999, border: `1px solid ${swapReason === r.key ? 'var(--color-accent)' : 'var(--color-border)'}`, background: swapReason === r.key ? 'var(--color-accent)' : 'var(--color-surface)', color: swapReason === r.key ? '#fff' : 'var(--color-text-2)', fontSize: 12, cursor: 'pointer', fontWeight: swapReason === r.key ? 600 : 400 }}>{r.label}</button>
                    ))}
                  </div>
                )}

                {swapCategory === 'horse_issue' && (swapReason === 'lame' || swapReason === 'sore') && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <ToggleSwitch on={swapHealthFlag} onToggle={() => setSwapHealthFlag(v => !v)} />
                    <span style={{ fontSize: 13, color: 'var(--color-text-2)' }}>Also flag {swapTarget.horseName} on the Health tab ({swapReason === 'lame' ? 'Lame' : 'Stiff/Sore'})</span>
                  </div>
                )}

                <textarea
                  placeholder="Optional note..."
                  value={swapNote}
                  onChange={e => setSwapNote(e.target.value)}
                  rows={2}
                  style={{ width: '100%', fontSize: 13, marginBottom: 14, resize: 'vertical', boxSizing: 'border-box' }}
                />

                <div style={{ display: 'flex', gap: 9 }}>
                  <button onClick={() => { setSwapStep(1); setSwapReason(null) }} style={{ padding: '9px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}>← Back</button>
                  <button onClick={resetSwap} style={{ padding: '9px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}>Cancel</button>
                  <button
                    onClick={performSwap}
                    disabled={swapSaving || (swapCategory !== 'staff' && !swapReason)}
                    style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: 'none', background: '#d97706', color: '#fff', fontSize: 13, fontWeight: 600, cursor: (swapSaving || (swapCategory !== 'staff' && !swapReason)) ? 'not-allowed' : 'pointer', opacity: (swapSaving || (swapCategory !== 'staff' && !swapReason)) ? 0.5 : 1 }}
                  >
                    {swapSaving ? 'Swapping...' : 'Confirm swap'}
                  </button>
                </div>
              </>
            )}

            {swapStep === 3 && swapTarget && (
              <>
                <p style={{ fontSize: 11, color: 'var(--color-text-3)', marginBottom: 14 }}>
                  Pick a replacement for <strong>{swapTarget.horseName}</strong> ({swapTarget.assignmentType})
                </p>

                <div style={{ maxHeight: 400, overflowY: 'auto', marginBottom: 12 }}>
                  {/* Free horses group */}
                  {swapMatches.filter(m => m.availability === 'available').length > 0 && (
                    <>
                      <p style={{ fontSize: 10, fontWeight: 700, color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8, position: 'sticky', top: 0, background: 'var(--color-surface)', paddingBottom: 4 }}>Free horses</p>
                      {swapMatches.filter(m => m.availability === 'available').map(m => (
                        <div key={m.name} style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: '10px 12px', marginBottom: 8, background: 'var(--color-bg)' }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 15 }}>🐴</span>
                            <div style={{ flex: 1 }}><span style={{ fontWeight: 600, fontSize: 13 }}>{m.name}</span></div>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, fontWeight: 600, background: m.fit === 'exact' ? 'var(--color-success-bg)' : 'var(--color-warning-bg)', color: m.fit === 'exact' ? 'var(--color-success)' : 'var(--color-warning)' }}>{m.fit === 'exact' ? 'Exact' : 'Adjacent'}</span>
                              {m.shoeWarning === 'red' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fee2e2', color: '#dc2626', fontWeight: 600, border: '1px solid #fca5a5' }}>🔴 Shoes</span>}
                              {m.shoeWarning === 'amber' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 600, border: '1px solid #fcd34d' }}>🟠 Shoes</span>}
                            </div>
                          </div>
                          <p style={{ fontSize: 12, color: 'var(--color-text-2)', lineHeight: 1.5, marginBottom: 8 }}>{m.reason}</p>
                          <button onClick={() => assignSwapHorse(m.name, swapMatches.map(sm => sm.name))} disabled={swapSavingHorse !== null} style={{ width: '100%', padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: swapSavingHorse !== null ? 'not-allowed' : 'pointer', opacity: swapSavingHorse !== null ? 0.6 : 1 }}>{swapSavingHorse === m.name ? 'Assigning...' : 'Assign'}</button>
                        </div>
                      ))}
                    </>
                  )}

                  {/* Would share group */}
                  {swapMatches.filter(m => m.availability === 'single_assigned').length > 0 && (
                    <>
                      <p style={{ fontSize: 10, fontWeight: 700, color: 'var(--color-warning)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8, marginTop: swapMatches.filter(m => m.availability === 'available').length > 0 ? 12 : 0, position: 'sticky', top: 0, background: 'var(--color-surface)', paddingBottom: 4 }}>Would share (1 rider already)</p>
                      {swapMatches.filter(m => m.availability === 'single_assigned').map(m => (
                        <div key={m.name} style={{ border: '1px solid var(--color-warning-border)', borderRadius: 'var(--radius-md)', padding: '10px 12px', marginBottom: 8, background: 'var(--color-warning-bg)' }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                            <span style={{ fontSize: 15 }}>🐴</span>
                            <div style={{ flex: 1 }}><span style={{ fontWeight: 600, fontSize: 13 }}>{m.name}</span></div>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-info-bg)', color: 'var(--color-info)', fontWeight: 600 }}>1 rider</span>
                              <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, fontWeight: 600, background: m.fit === 'exact' ? 'var(--color-success-bg)' : 'var(--color-warning-bg)', color: m.fit === 'exact' ? 'var(--color-success)' : 'var(--color-warning)' }}>{m.fit === 'exact' ? 'Exact' : 'Adjacent'}</span>
                              {m.shoeWarning === 'red' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fee2e2', color: '#dc2626', fontWeight: 600, border: '1px solid #fca5a5' }}>🔴 Shoes</span>}
                              {m.shoeWarning === 'amber' && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', fontWeight: 600, border: '1px solid #fcd34d' }}>🟠 Shoes</span>}
                            </div>
                          </div>
                          <p style={{ fontSize: 12, color: 'var(--color-text-2)', lineHeight: 1.5, marginBottom: m.warning ? 6 : 8 }}>{m.reason}</p>
                          {m.warning && <p style={{ fontSize: 11, color: 'var(--color-warning)', marginBottom: 8 }}>⚠ {m.warning}</p>}
                          <button onClick={() => assignSwapHorse(m.name, swapMatches.map(sm => sm.name))} disabled={swapSavingHorse !== null} style={{ width: '100%', padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: swapSavingHorse !== null ? 'not-allowed' : 'pointer', opacity: swapSavingHorse !== null ? 0.6 : 1 }}>{swapSavingHorse === m.name ? 'Assigning...' : 'Assign'}</button>
                        </div>
                      ))}
                    </>
                  )}

                  {swapMatchLoading && (
                    <p style={{ fontSize: 12, color: 'var(--color-text-3)', textAlign: 'center', padding: '8px 0', fontStyle: 'italic' }}>
                      {swapMatches.length === 0 ? 'Finding matches...' : 'Finding more...'}
                    </p>
                  )}

                  {!swapMatchLoading && swapMatches.filter(m => m.availability !== 'double_assigned').length === 0 && (
                    <p style={{ fontSize: 13, color: 'var(--color-text-3)', textAlign: 'center', padding: '24px 0' }}>No suitable horses found.</p>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12, marginBottom: 12 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 7 }}>Or pick any horse</p>
                  <div style={{ display: 'flex', gap: 8, marginBottom: swapAnyWarnings.length > 0 ? 8 : 0 }}>
                    <HorseAutocomplete value={swapAnyHorse} onChange={v => setSwapAnyHorse(v)} placeholder="Horse name..." horses={dbHorses.filter(h => h.is_active && !h.is_deceased).map(h => h.name)} />
                    <button onClick={handleSwapAnyHorse} disabled={!swapAnyHorse.trim() || swapSavingHorse !== null} style={{ padding: '7px 13px', borderRadius: 'var(--radius-sm)', border: 'none', background: swapAnyWarnings.length > 0 ? '#d97706' : 'var(--color-accent)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: !swapAnyHorse.trim() || swapSavingHorse !== null ? 'not-allowed' : 'pointer', opacity: !swapAnyHorse.trim() || swapSavingHorse !== null ? 0.5 : 1, whiteSpace: 'nowrap' }}>
                      {swapSavingHorse === swapAnyHorse.trim() ? '...' : swapAnyWarnings.length > 0 ? 'Assign anyway' : 'Assign'}
                    </button>
                  </div>
                  {swapAnyWarnings.length > 0 && (
                    <div style={{ padding: '6px 10px', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 'var(--radius-sm)' }}>
                      {swapAnyWarnings.map((w, i) => <p key={i} style={{ fontSize: 11, color: '#92400e', margin: i > 0 ? '2px 0 0' : 0 }}>⚠ {w}</p>)}
                    </div>
                  )}
                </div>

                {swapPickError && (
                  <p style={{ fontSize: 12, color: 'var(--color-danger)', marginBottom: 10 }}>{swapPickError}</p>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button onClick={resetSwap} style={{ padding: '9px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}>Skip — assign later</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {deleteHistoryTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
          <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', padding: 22, width: '100%', maxWidth: 360 }}>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Remove from history?</h3>
            <p style={{ fontSize: 13, color: 'var(--color-text-2)', marginBottom: 18 }}>Remove <strong>{deleteHistoryTarget.name}</strong> from history? This permanently deletes their record and all ride data.</p>
            <div style={{ display: 'flex', gap: 9 }}>
              <button onClick={() => setDeleteHistoryTarget(null)} style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}>Cancel</button>
              <button onClick={() => deleteGuestFromHistory(deleteHistoryTarget)} style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: 'none', background: '#dc2626', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Confirm</button>
            </div>
          </div>
        </div>
      )}

      {assignAllPhase === 'running' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', padding: '32px 40px', minWidth: 320, textAlign: 'center', boxShadow: '0 8px 40px rgba(0,0,0,0.2)' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 17, fontWeight: 700, marginBottom: 8 }}>Building Assignments</div>
            <div style={{ fontSize: 13, color: 'var(--color-text-3)', marginBottom: 20, minHeight: 20 }}>{assignAllProgress}</div>
            <div style={{ height: 6, background: 'var(--color-border)', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ height: '100%', background: 'var(--color-accent)', borderRadius: 999, width: `${assignAllPct}%`, transition: 'width 0.4s ease' }} />
            </div>
          </div>
        </div>
      )}
      {assignAllPhase === 'draft' && (
        <AssignAllDraft
          initialRows={draftRows}
          onConfirm={confirmAssignAll}
          onCancel={() => { setAssignAllPhase('idle'); setDraftRows([]) }}
          horseMap={Object.fromEntries(dbHorses.filter(h => h.is_active && !h.is_deceased).map(h => [h.name, { level: h.level, weight: h.weight, is_draft: h.is_draft, rank_last: h.rank_last, takes_kids: h.takes_kids }]))}
          pastRideMap={assignAllPastRideMap}
          isViewer={isViewer}
          boardAssignments={(() => {
            const m = new Map<string, { guestName: string; room: string }>()
            for (const g of activeGuests) {
              if (g.check_out_date === today) continue
              for (const a of g.horse_assignments || []) {
                if (a.status === 'active' && !a.incompatible) {
                  m.set(a.horse_name.toLowerCase(), { guestName: g.name, room: g.room_number === '45' ? 'H' : g.room_number })
                }
              }
            }
            return m
          })()}
        />
      )}
    </div>
  )
}


function AddGuestModal({ onClose, onSaved, horses = [], allHorses, groups = [], currentGuests = [], today = '' }: {
  onClose: () => void; onSaved: () => void
  horses?: DbHorse[]; allHorses?: DbHorse[]; groups?: GuestGroup[]; currentGuests?: Guest[]; today?: string
}) {
  const [form, setForm] = useState({ name: '', room_number: '', check_in_date: '', check_out_date: '', age: '', weight: '', height: '', riding_level: '', gender: '', notes: '', horse_request: '', repeat_guest: 'no' as 'yes' | 'no' })
  const [assignHorseName, setAssignHorseName] = useState('')
  const [assignHorseType, setAssignHorseType] = useState('primary')
  const [assignGroupId, setAssignGroupId] = useState<string | null>(null)
  const [assignGroupName, setAssignGroupName] = useState('')
  const [assignError, setAssignError] = useState<string | null>(null)
  const horseNames = horses.map(h => h.name)
  const modalHorseData = assignHorseName ? horses.find(h => h.name === assignHorseName) : null
  const modalRiderCount = assignHorseName
    ? currentGuests.filter(g => (g.horse_assignments || []).some(a => a.horse_name === assignHorseName && a.status === 'active' && !a.incompatible)).length
    : 0
  const modalWarnings = assignHorseName && modalHorseData && form.riding_level
    ? getHorseWarnings(
        { weight: form.weight ? parseInt(form.weight) : null, age: form.age ? parseInt(form.age) : null, ridingLevel: form.riding_level, existingNotAFitHorse: false },
        { level: modalHorseData.level, weight: modalHorseData.weight, takes_kids: modalHorseData.takes_kids, flags: modalHorseData.flags },
        modalRiderCount, today,
      )
    : []
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const [lastSaved, setLastSaved] = useState<string | null>(null)
  const [returningInfo, setReturningInfo] = useState<{ lastHorse: string; lastDate: string } | null>(null)
  const dragStartedInsideModal = useRef(false)
  const modalContentRef = useRef<HTMLDivElement>(null)
  const [saveBlocked, setSaveBlocked] = useState(false)
  const saveBlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      dragStartedInsideModal.current = !!modalContentRef.current?.contains(e.target as Node)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  async function checkReturning(name: string) {
    if (!name || name.length < 3) { setReturningInfo(null); return }
    try {
      const res = await fetch(`/api/assignment-history?check_returning=${encodeURIComponent(name)}`).then(r => r.json())
      if (res.isReturning && res.records?.[0]) {
        const rec = res.records[0]
          setReturningInfo({ lastHorse: rec.horse_name, lastDate: rec.assigned_date })
      } else { setReturningInfo(null) }
    } catch { setReturningInfo(null) }
  }

  function handleRepeatGuestToggle(val: 'yes' | 'no') {
    setForm(prev => ({ ...prev, repeat_guest: val }))
  }

  function blockSaveTemp() {
    setSaveBlocked(true)
    if (saveBlockTimerRef.current) clearTimeout(saveBlockTimerRef.current)
    saveBlockTimerRef.current = setTimeout(() => setSaveBlocked(false), 600)
  }

  async function save(addAnother: boolean) {
    if (!form.name || !form.riding_level) return
    setSaving(true)
    setSaveError(null)
    setAssignError(null)
    try {
      const res = await fetch('/api/guests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, age: form.age ? parseInt(form.age) : null, weight: form.weight ? parseInt(form.weight) : null, repeat_guest: form.repeat_guest === 'yes', group_id: assignGroupId || null }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Save failed')
      const guestId = data.guest?.id
      if (assignHorseName.trim() && guestId) {
        try {
          await fetch('/api/assignments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guest_id: guestId, horse_name: assignHorseName.trim(), assignment_type: assignHorseType, status: 'active', incompatible: false, requested_by_guest: false, source: 'manual' }) })
        } catch {
          setAssignError(`Guest saved but couldn't assign ${assignHorseName} — assign manually from the profile`)
        }
      }
      onSaved()
      if (addAnother) {
        setCount(c => c + 1); setLastSaved(form.name); setReturningInfo(null)
        setForm(prev => ({ name: '', room_number: '', check_in_date: prev.check_in_date, check_out_date: prev.check_out_date, age: '', weight: '', height: '', riding_level: '', gender: '', notes: '', horse_request: '', repeat_guest: 'no' }))
        setAssignHorseName(''); setAssignHorseType('primary'); setAssignGroupId(null); setAssignGroupName('')
        setTimeout(() => setLastSaved(null), 2000)
      } else { onClose() }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save guest — check your connection and try again')
    } finally { setSaving(false) }
  }

  const f = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm(prev => ({ ...prev, [field]: e.target.value }))

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }} onMouseUp={() => { if (dragStartedInsideModal.current) return }} onClick={e => { if (dragStartedInsideModal.current) { dragStartedInsideModal.current = false; return } if (e.target === e.currentTarget) onClose() }}>
      <div ref={modalContentRef} className="add-guest-modal" style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', padding: 22, width: '100%', maxWidth: 500, maxHeight: '90vh', overflowY: 'auto', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y', overscrollBehavior: 'contain' }} onMouseDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 17, fontWeight: 700 }}>Add Guest {count > 0 && <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>({count} added)</span>}</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--color-text-3)' }}>✕</button>
        </div>
        {lastSaved && <div style={{ background: 'var(--color-success-bg)', border: '1px solid var(--color-success-border)', borderRadius: 'var(--radius-sm)', padding: '8px 12px', marginBottom: 14, fontSize: 13, color: 'var(--color-success)', fontWeight: 500 }}>✓ {lastSaved} saved — enter next guest</div>}
        {saveError && <div style={{ background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 'var(--radius-sm)', padding: '8px 12px', marginBottom: 14, fontSize: 13, color: '#dc2626', fontWeight: 500 }}>⚠ {saveError}</div>}
        {assignError && <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 'var(--radius-sm)', padding: '8px 12px', marginBottom: 14, fontSize: 13, color: '#92400e', fontWeight: 500 }}>⚠ {assignError}</div>}
        {returningInfo && (
          <div style={{ background: '#ede9fe', border: '1px solid #c4b5fd', borderRadius: 'var(--radius-sm)', padding: '8px 12px', marginBottom: 14, fontSize: 13, color: '#6d28d9', fontWeight: 500 }}>
            🔄 Returning guest! Last rode {returningInfo.lastHorse} on {returningInfo.lastDate}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 11, paddingBottom: 80 }}>
          <div style={{ gridColumn: '1/-1' }}>
            <label>Full Name *</label>
            <input placeholder="e.g. Sharon Bryant" value={form.name} onChange={f('name')} onBlur={() => checkReturning(form.name)} autoFocus />
          </div>
          <div><label>Room Number</label><input placeholder="e.g. 25" value={form.room_number} onChange={f('room_number')} /></div>
          <div><label>Gender</label><select value={form.gender} onChange={f('gender')}><option value="">Select...</option><option value="Male">Male</option><option value="Female">Female</option></select></div>
          <div><label>Riding Level *</label><select value={form.riding_level} onChange={f('riding_level')}><option value="">Select...</option>{LEVELS.map(l => <option key={l.key} value={l.key}>{l.label}</option>)}</select></div>
          <div><label>Age</label><input type="number" placeholder="e.g. 42" value={form.age} onChange={f('age')} /></div>
          <div><label>Height</label><input placeholder="e.g. 5'9&quot;" value={form.height} onChange={f('height')} onBlur={e => setForm(prev => ({ ...prev, height: formatHeight(e.target.value) }))} /></div>
          <div><label>Weight (lbs)</label><input type="number" placeholder="e.g. 175" value={form.weight} onChange={f('weight')} /></div>
          <div><label>Check-in Date</label><input type="date" value={form.check_in_date} onChange={f('check_in_date')} onTouchStart={blockSaveTemp} /></div>
          <div><label>Check-out Date</label><input type="date" value={form.check_out_date} onChange={f('check_out_date')} onTouchStart={blockSaveTemp} /></div>
          <div style={{ gridColumn: '1/-1' }}><label>Notes</label><textarea rows={2} placeholder="Injuries, nervous rider, wants smooth horse..." value={form.notes} onChange={f('notes')} style={{ resize: 'vertical' }} /></div>
          <div style={{ gridColumn: '1/-1' }}>
            <label>Repeat guest?</label>
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              {(['no', 'yes'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleRepeatGuestToggle(val)}
                  style={{ padding: '5px 14px', borderRadius: 999, fontSize: 12, cursor: 'pointer', fontWeight: form.repeat_guest === val ? 600 : 400, border: `1px solid ${form.repeat_guest === val ? 'var(--color-accent)' : 'var(--color-border)'}`, background: form.repeat_guest === val ? 'var(--color-accent)' : 'var(--color-surface)', color: form.repeat_guest === val ? '#fff' : 'var(--color-text-2)' }}
                >
                  {val === 'yes' ? 'Yes' : 'No'}
                </button>
              ))}
            </div>
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <label>Horse Request</label>
            <HorseRequestAutocomplete value={form.horse_request} onChange={v => setForm(prev => ({ ...prev, horse_request: v }))} placeholder="e.g. Ringo" horses={allHorses ?? horses} />
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <label>Group (optional)</label>
            <GroupSelect groupId={assignGroupId} groupName={assignGroupName} onChange={(id, name) => { setAssignGroupId(id); setAssignGroupName(name) }} groups={groups} />
          </div>
          <div style={{ gridColumn: '1/-1' }}>
            <label>Assign horse now (optional)</label>
            <div style={{ display: 'flex', gap: 7, marginTop: 2 }}>
              <HorseAutocomplete value={assignHorseName} onChange={setAssignHorseName} placeholder="Horse name..." horses={horseNames} />
              <select value={assignHorseType} onChange={e => setAssignHorseType(e.target.value)} style={{ fontSize: 13, width: 120 }}>
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
                <option value="additional">Additional</option>
              </select>
            </div>
            {modalWarnings.length > 0 && (
              <div style={{ marginTop: 6, padding: '6px 10px', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 'var(--radius-sm)' }}>
                {modalWarnings.map((w, i) => <p key={i} style={{ fontSize: 11, color: '#92400e', margin: i > 0 ? '2px 0 0' : 0 }}>⚠ {w}</p>)}
              </div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 9, position: 'sticky', bottom: 0, background: 'var(--color-surface)', padding: '12px 16px', borderTop: '1px solid var(--color-border)', zIndex: 10, marginLeft: -22, marginRight: -22, marginBottom: -22 }}>
          <button type="button" onClick={() => save(false)} disabled={saving || !form.name || !form.riding_level || saveBlocked} style={{ flex: 1, padding: '10px 14px', borderRadius: 'var(--radius-md)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{saving ? 'Saving...' : 'Save Guest'}</button>
          <button type="button" onClick={() => save(true)} disabled={saving || !form.name || !form.riding_level || saveBlocked} style={{ flex: 1, padding: '10px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, fontWeight: 500, cursor: 'pointer', color: 'var(--color-text-2)' }}>Save + Add Another</button>
        </div>
      </div>
    </div>
  )
}

// Autocomplete uses position:fixed for its dropdown (escapes overflow:hidden scroll containers).
// Never conditionally unmount this component — that loses input focus.
function DraftHorseAutocomplete({ value, onChange, horses }: { value: string; onChange: (v: string) => void; horses: string[] }) {
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [show, setShow] = useState(false)
  const [dropPos, setDropPos] = useState({ top: 0, left: 0, width: 0 })
  const inputRef = useRef<HTMLInputElement>(null)

  function handleInput(v: string) {
    onChange(v)
    const hits = v.length >= 1 ? horses.filter(n => n.toLowerCase().includes(v.toLowerCase())).slice(0, 8) : []
    if (hits.length > 0 && inputRef.current) {
      const r = inputRef.current.getBoundingClientRect()
      setDropPos({ top: r.bottom + 2, left: r.left, width: r.width })
    }
    setSuggestions(hits); setShow(hits.length > 0)
  }

  return (
    <>
      <input ref={inputRef} value={value} onChange={e => handleInput(e.target.value)} onBlur={() => setTimeout(() => setShow(false), 150)} placeholder="Type horse name..." style={{ width: '100%', fontSize: 13 }} />
      {show && (
        <div style={{ position: 'fixed', top: dropPos.top, left: dropPos.left, width: dropPos.width, zIndex: 400, background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)', boxShadow: '0 4px 16px rgba(0,0,0,0.15)', maxHeight: 220, overflowY: 'auto' }}>
          {suggestions.map(name => <div key={name} onMouseDown={() => { onChange(name); setShow(false) }} style={{ padding: '7px 12px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid var(--color-border)' }}>🐴 {name}</div>)}
        </div>
      )}
    </>
  )
}

const GUEST_LEVELS = ['B', 'AB', 'I', 'AI', 'A']

function buildMatchExplanation({ guest, horse, guestLevelIdx, horseLevelIdx, levelDiff, matchQuality, nearWeight, isDouble, pastRide }: {
  guest: Guest
  horse: { level: string; weight: number | null; is_draft: boolean; rank_last: boolean; takes_kids: boolean } | null
  guestLevelIdx: number
  horseLevelIdx: number
  levelDiff: number | null
  matchQuality: 'exact' | 'adjacent' | 'mismatch'
  nearWeight: boolean
  isDouble: boolean
  pastRide: PastRideDetail | null
}): string {
  if (!horse) return ''
  const guestLevel = LEVEL_LABELS[guest.riding_level] || guest.riding_level
  const horseLevel = LEVEL_LABELS[horse.level] || horse.level

  let primary: string
  if (matchQuality === 'exact') {
    primary = `Riding levels match exactly — guest and horse are both ${guestLevel}.`
  } else if (matchQuality === 'adjacent') {
    const dir = guestLevelIdx > horseLevelIdx ? 'above' : 'below'
    primary = `Guest rides at ${guestLevel}, one level ${dir} this horse's ${horseLevel} base level.`
  } else {
    const diff = levelDiff ?? 2
    const dir = guestLevelIdx > horseLevelIdx ? 'above' : 'below'
    primary = `Guest is ${guestLevel} but horse is rated ${horseLevel} — ${diff} level${diff !== 1 ? 's' : ''} ${dir}.`
  }

  let secondary = ''
  if (horse.is_draft) {
    secondary = `Draft horse — no standard horse fits this guest's weight${guest.weight ? ` (${guest.weight} lbs)` : ''}.`
  } else if (horse.rank_last) {
    secondary = 'Last-resort horse — few other options were available for this guest.'
  } else if (nearWeight && horse.weight !== null && guest.weight) {
    const margin = horse.weight - guest.weight
    secondary = `Guest at ${guest.weight} lbs is only ${margin} lb${margin !== 1 ? 's' : ''} under this horse's weight limit.`
  } else if (isDouble) {
    secondary = 'This horse is already assigned to another guest this week.'
  } else if (pastRide?.loves) {
    secondary = 'Guest has ridden and loved this horse before.'
  } else if (horse.takes_kids && guest.age) {
    secondary = guest.age >= 16
      ? `Kids horse paired with an adult (age ${guest.age}) — likely the best fit given weight or level constraints.`
      : `Kids horse matched to a young rider (age ${guest.age}).`
  }

  return secondary ? `${primary} ${secondary}` : primary
}

function AssignAllDraft({ initialRows, onConfirm, onCancel, horseMap, pastRideMap, isViewer, boardAssignments }: {
  initialRows: DraftRow[]
  onConfirm: (rows: DraftRow[]) => Promise<void>
  onCancel: () => void
  horseMap: Record<string, { level: string; weight: number | null; is_draft: boolean; rank_last: boolean; takes_kids: boolean }>
  pastRideMap: Record<string, Record<string, PastRideDetail>>
  isViewer?: boolean
  boardAssignments: Map<string, { guestName: string; room: string }>
}) {
  const [rows, setRows] = useState<DraftRow[]>(initialRows)
  const [saving, setSaving] = useState(false)
  const [activeTooltip, setActiveTooltip] = useState<string | null>(null)
  const [aiExplanations, setAiExplanations] = useState<Record<string, string>>({})
  const [loadingExplanations, setLoadingExplanations] = useState<Set<string>>(new Set())
  const [doubleWarn, setDoubleWarn] = useState<{ guestId: string; horse: string; conflict: 'draft' | 'board'; conflictGuest: string; conflictRoom: string } | null>(null)
  const today = getTucsonToday()
  const tomorrow = getTucsonTomorrow()

  function updateHorse(guestId: string, horseName: string) {
    if (!horseName) {
      setRows(prev => prev.map(r => r.guest.id === guestId ? { ...r, suggestedHorse: null, needsReview: true, isDouble: false } : r))
      return
    }
    const key = horseName.toLowerCase()
    const isValidHorse = Object.keys(horseMap).some(k => k.toLowerCase() === key)
    if (isValidHorse) {
      const draftConflict = rows.find(r => r.guest.id !== guestId && r.suggestedHorse?.toLowerCase() === key)
      if (draftConflict) {
        setDoubleWarn({ guestId, horse: horseName, conflict: 'draft', conflictGuest: draftConflict.guest.name, conflictRoom: draftConflict.guest.room_number === '45' ? 'H' : draftConflict.guest.room_number })
        return
      }
      const boardConflict = boardAssignments.get(key)
      if (boardConflict) {
        setDoubleWarn({ guestId, horse: horseName, conflict: 'board', conflictGuest: boardConflict.guestName, conflictRoom: boardConflict.room })
        return
      }
    }
    setRows(prev => prev.map(r => r.guest.id === guestId ? { ...r, suggestedHorse: horseName || null, needsReview: !horseName, isDouble: false } : r))
  }
  function toggleFlag(guestId: string) {
    setRows(prev => prev.map(r => r.guest.id === guestId ? { ...r, flagged: !r.flagged } : r))
  }
  async function handleConfirm() { setSaving(true); await onConfirm(rows); setSaving(false) }

  async function fetchExplanation(guest: Guest, horseName: string, guestId: string) {
    setLoadingExplanations(prev => { const s = new Set(prev); s.add(guestId); return s })
    try {
      const res = await fetch('/api/assign-all/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guest: { age: guest.age, weight: guest.weight, height: guest.height, riding_level: guest.riding_level, gender: guest.gender, name: guest.name },
          horseName,
        }),
      })
      const data = await res.json()
      if (data.reason) setAiExplanations(prev => ({ ...prev, [guestId]: data.reason }))
    } catch {
      // templated fallback stays displayed
    } finally {
      setLoadingExplanations(prev => { const s = new Set(prev); s.delete(guestId); return s })
    }
  }

  const toSave = rows.filter(r => r.suggestedHorse && !r.flagged)
  const toSkip = rows.filter(r => !r.suggestedHorse || r.flagged)

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ background: 'var(--color-surface)', borderBottom: '1px solid var(--color-border)', padding: '16px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', flexShrink: 0 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 700 }}>Draft Assignments</h1>
          <p style={{ fontSize: 12, color: 'var(--color-text-3)', marginTop: 2 }}>{toSave.length} will be assigned{toSkip.length > 0 ? ` · ${toSkip.length} skipped` : ''} · Review each row, then confirm</p>
        </div>
        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          <button onClick={onCancel} style={{ padding: '8px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-surface)', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--color-text-2)' }}>Cancel</button>
          {!isViewer && <button onClick={handleConfirm} disabled={saving || toSave.length === 0} style={{ padding: '8px 18px', borderRadius: 'var(--radius-md)', border: 'none', background: toSave.length === 0 ? '#c4a47a' : 'var(--color-accent)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: saving || toSave.length === 0 ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
            {saving ? 'Saving...' : `Confirm ${toSave.length} Assignment${toSave.length !== 1 ? 's' : ''}`}
          </button>}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 24px' }} className="draft-list" onClick={() => setActiveTooltip(null)}>
        {rows.map(row => {
          const { guest, suggestedHorse, isDouble, needsReview, flagged, noHorseReason, from_request: fromRequest, requestNote } = row
          const horse = suggestedHorse ? horseMap[suggestedHorse] : null
          const guestLevelIdx = GUEST_LEVELS.indexOf(guest.riding_level)
          const horseLevelIdx = horse
            ? (horse.level === 'I/AI' ? guestLevelIdx : GUEST_LEVELS.indexOf(horse.level))
            : -1
          const levelDiff = horse && guestLevelIdx >= 0 && horseLevelIdx >= 0 ? Math.abs(guestLevelIdx - horseLevelIdx) : null
          const matchQuality = levelDiff === null ? null : levelDiff === 0 ? 'exact' : levelDiff === 1 ? 'adjacent' : 'mismatch'
          const nearWeight = !!(horse && horse.weight !== null && guest.weight && (horse.weight - guest.weight) <= 20)
          const horseCheckoutToday = !!(row.horseCheckoutToday)
          const checkingOutToday = guest.check_out_date === today
          const checkingOutTomorrow = !checkingOutToday && guest.check_out_date === tomorrow
          // Past ride info for this guest + suggested horse
          const pastRide = suggestedHorse ? pastRideMap[guest.name.toLowerCase()]?.[suggestedHorse] : null

          const bg = flagged ? 'var(--color-bg)' : needsReview ? 'var(--color-danger-bg)' : isDouble ? '#fef3c7' : 'var(--color-surface)'
          const border = flagged ? 'var(--color-border)' : needsReview ? 'var(--color-danger-border)' : isDouble ? '#fcd34d' : 'var(--color-border)'

          return (
            <div key={guest.id} style={{ display: 'grid', gridTemplateColumns: '1fr 24px 1fr 36px', gap: 10, alignItems: 'start', padding: '10px 14px', marginBottom: 7, background: bg, border: `1px solid ${border}`, borderRadius: 'var(--radius-md)', opacity: flagged ? 0.5 : 1 }} className="draft-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{guest.name}</div>
                <div style={{ fontSize: 11, color: 'var(--color-text-3)', marginTop: 1 }}>
                  Rm {guest.room_number}{guest.riding_level ? ` · ${guest.riding_level}` : ''}{guest.weight ? ` · ${guest.weight} lbs` : ''}{guest.height ? ` · ${guest.height}` : ''}{guest.age ? ` · Age ${guest.age}` : ''}
                </div>
                {(checkingOutToday || checkingOutTomorrow) && (
                  <div style={{ marginTop: 3 }}>
                    <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>Checkout {checkingOutToday ? 'today' : 'tomorrow'}</span>
                  </div>
                )}
              </div>

              <div style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: 14, paddingTop: 3 }}>→</div>

              <div>
                <DraftHorseAutocomplete value={suggestedHorse || ''} onChange={v => updateHorse(guest.id, v)} horses={Object.keys(horseMap)} />
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 5 }}>
                  {fromRequest && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-accent-bg)', color: 'var(--color-accent)', border: '1px solid var(--color-accent-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>Requested</span>}
                  {matchQuality === 'exact' && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); const next = activeTooltip === guest.id ? null : guest.id; setActiveTooltip(next); if (next && suggestedHorse && !aiExplanations[next] && !loadingExplanations.has(next)) fetchExplanation(guest, suggestedHorse, next) }} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-success-bg)', color: 'var(--color-success)', border: '1px solid var(--color-success-border)', fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}>🟢 Good match ⓘ</span>}
                  {matchQuality === 'adjacent' && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); const next = activeTooltip === guest.id ? null : guest.id; setActiveTooltip(next); if (next && suggestedHorse && !aiExplanations[next] && !loadingExplanations.has(next)) fetchExplanation(guest, suggestedHorse, next) }} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}>🟡 Adjacent ⓘ</span>}
                  {matchQuality === 'mismatch' && <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); const next = activeTooltip === guest.id ? null : guest.id; setActiveTooltip(next); if (next && suggestedHorse && !aiExplanations[next] && !loadingExplanations.has(next)) fetchExplanation(guest, suggestedHorse, next) }} style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)', fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }}>🔴 Mismatch ⓘ</span>}
                  {isDouble && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', fontWeight: 600, whiteSpace: 'nowrap' }}>×2 Double</span>}
                  {needsReview && !suggestedHorse && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-danger-bg)', color: 'var(--color-danger)', border: '1px solid var(--color-danger-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>{noHorseReason === 'triple_cap' ? '⛔ All horses at 2-rider limit' : 'Needs review'}</span>}
                  {nearWeight && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>⚖️ Near weight limit</span>}
                  {horseCheckoutToday && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>Horse checking out today</span>}
                  {pastRide && !pastRide.doesntWork && (
                    <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: pastRide.loves ? '#fff1f2' : 'var(--color-bg)', color: pastRide.loves ? '#9f1239' : 'var(--color-text-3)', border: `1px solid ${pastRide.loves ? '#fda4af' : 'var(--color-border)'}`, fontWeight: pastRide.loves ? 600 : 400, whiteSpace: 'nowrap' }}>
                      {pastRide.loves ? '❤️ Loves this horse' : 'Rode this horse before'}
                    </span>
                  )}
                  {flagged && <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 999, background: 'var(--color-warning-bg)', color: 'var(--color-warning)', border: '1px solid var(--color-warning-border)', fontWeight: 600, whiteSpace: 'nowrap' }}>🚩 Flagged — skip on save</span>}
                </div>
                {requestNote && !fromRequest && (
                  <div style={{ marginTop: 5, fontSize: 11, color: 'var(--color-text-3)', fontStyle: 'italic' }}>Request: {requestNote}</div>
                )}
                {activeTooltip === guest.id && matchQuality !== null && (
                  <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 6, padding: '7px 10px', background: '#1e293b', color: '#f1f5f9', borderRadius: 6, fontSize: 11, lineHeight: 1.5 }}>
                    {aiExplanations[guest.id] || buildMatchExplanation({ guest, horse, guestLevelIdx, horseLevelIdx, levelDiff, matchQuality, nearWeight, isDouble, pastRide })}
                    {loadingExplanations.has(guest.id) && !aiExplanations[guest.id] && <span style={{ opacity: 0.6 }}> Analyzing…</span>}
                  </div>
                )}
              </div>

              <button onClick={() => toggleFlag(guest.id)} title={flagged ? 'Unflag' : 'Flag — skip on save'} style={{ width: 32, height: 32, borderRadius: 'var(--radius-sm)', border: `1px solid ${flagged ? 'var(--color-warning-border)' : 'var(--color-border)'}`, background: flagged ? 'var(--color-warning-bg)' : 'var(--color-surface)', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🚩</button>
            </div>
          )
        })}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @media (max-width: 640px) {
          .draft-list { padding: 8px 12px !important; }
          .draft-row { grid-template-columns: 1fr 20px 1fr 32px !important; gap: 6px !important; }
        }
      ` }} />

      {doubleWarn && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: 16 }}>
          <div style={{ background: 'var(--color-surface)', borderRadius: 'var(--radius-lg)', padding: 24, width: '100%', maxWidth: 380 }}>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Already assigned</h3>
            <p style={{ fontSize: 13, color: 'var(--color-text-2)', marginBottom: 20 }}>
              <strong>{doubleWarn.horse}</strong> is already on <strong>{doubleWarn.conflictGuest}</strong>
              {doubleWarn.conflictRoom ? `, Rm ${doubleWarn.conflictRoom}` : ''}.
              {' '}{doubleWarn.conflict === 'draft' ? '(in this draft)' : '(on the board)'}
            </p>
            <div style={{ display: 'flex', gap: 9 }}>
              <button
                onClick={() => setDoubleWarn(null)}
                style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)', background: 'var(--color-bg)', fontSize: 13, cursor: 'pointer', color: 'var(--color-text-2)' }}
              >Change</button>
              <button
                onClick={() => {
                  const { guestId, horse } = doubleWarn
                  setRows(prev => prev.map(r => r.guest.id === guestId ? { ...r, suggestedHorse: horse, needsReview: false, isDouble: false } : r))
                  setDoubleWarn(null)
                }}
                style={{ flex: 1, padding: '9px 14px', borderRadius: 'var(--radius-md)', border: 'none', background: 'var(--color-accent)', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
              >Keep it doubled</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
