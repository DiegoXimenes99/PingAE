import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { Activity, ArrowDown, BarChart3, Bell, Check, Compass, Filter, Layers2, LocateFixed, MapPin, Plus, SlidersHorizontal, Sparkles, Undo2, UserRound, X } from 'lucide-react'
import LoginGate from './components/LoginGate'
import BrandLogo from './components/BrandLogo'
import MapView from './components/MapView'
import PingCard from './components/PingCard'
import PingDetail from './components/PingDetail'
import AnalyticsPanel from './components/AnalyticsPanel'
import TagSearchInput from './components/TagSearchInput'
import OccurrencePicker from './components/OccurrencePicker'
import RegionGate from './components/RegionGate'
import Toast, { type ToastItem } from './components/Toast'
import CategoryTagFilter from './components/CategoryTagFilter'
import PingSuccess from './components/PingSuccess'
import ThemeToggle from './components/ThemeToggle'
import ConfirmDialog from './components/ConfirmDialog'
import { findRegion } from './data/regions'
import { supabase } from './lib/supabase'
import { reportAppError } from './lib/appErrors'
import { addComment as addCommentToDb, castVote as castVoteInDb, deletePing as deletePingInDb, findSimilarPings, loadPings, submitPingReport, confirmPingStillExists as confirmPingStillExistsInDb, type SimilarPing } from './lib/pings'
import { incidentTypeLabel, occurrenceOptions, pingCategoryOptions, resolveOccurrence } from './lib/pingTypes'
import { normalizeSearchText } from './lib/searchText'
import { DEFAULT_PING_COLOR, PING_COLORS } from './lib/pingColors'
import type { User } from '@supabase/supabase-js'
import ProfilePanel, { type ProfileNotification, type ProfileSummary } from './components/ProfilePanel'
import Avatar from './components/Avatar'
import type { AppRole, Ping, Region } from './types'

type CommunityLayerKey = 'active' | 'history' | 'participation' | 'areas'
interface CommunityLayers { active: boolean; history: boolean; participation: boolean; areas: boolean }
interface PendingConfirmation {
  title: string
  description: string
  confirmLabel: string
  tone: 'danger' | 'primary'
  onConfirm: () => void | Promise<void>
}
const initialRegionLabel = localStorage.getItem('pingrj.region')
localStorage.removeItem('pingrj.demoRole')
const distanceKm = (a: [number, number], b: [number, number]) => {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const dLat = radians(b[0] - a[0])
  const dLng = radians(b[1] - a[1])
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a[0])) * Math.cos(radians(b[0])) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('pingae.theme') === 'dark' || document.documentElement.classList.contains('dark'))
  const toggleTheme = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    const nextDark = !darkMode
    const root = document.documentElement
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.detail === 0 ? bounds.left + bounds.width / 2 : event.clientX
    const y = event.detail === 0 ? bounds.top + bounds.height / 2 : event.clientY
    root.style.setProperty('--theme-toggle-x', `${x}px`)
    root.style.setProperty('--theme-toggle-y', `${y}px`)
    const update = () => {
      root.classList.toggle('dark', nextDark)
      root.style.colorScheme = nextDark ? 'dark' : 'light'
      try { localStorage.setItem('pingae.theme', nextDark ? 'dark' : 'light') } catch {}
      document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', nextDark ? '#111410' : '#f7f5ef')
      flushSync(() => setDarkMode(nextDark))
    }
    const transitionDocument = document as Document & { startViewTransition?: (callback: () => void) => unknown }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !transitionDocument.startViewTransition) update()
    else transitionDocument.startViewTransition(update)
  }, [darkMode])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light'
    try { localStorage.setItem('pingae.theme', darkMode ? 'dark' : 'light') } catch {}
  }, [darkMode])
  const [role, setRole] = useState<AppRole | null>(null)
  const [showStartupSplash, setShowStartupSplash] = useState(true)
  const [authUserId, setAuthUserId] = useState<string | null>(null)
  const [accountName, setAccountName] = useState('')
  const [profileSummary, setProfileSummary] = useState<ProfileSummary | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [analyticsOpen, setAnalyticsOpen] = useState(false)
  const focusReturnRef = useRef<HTMLElement | null>(null)
  const mapLayerButtonRef = useRef<HTMLButtonElement | null>(null)
  const [authChecking, setAuthChecking] = useState(Boolean(supabase))
  const [region, setRegion] = useState<Region | null>(!supabase && initialRegionLabel ? findRegion(initialRegionLabel) ?? null : null)
  const [pings, setPings] = useState<Ping[]>([])
  const [selected, setSelected] = useState<Ping | null>(null)
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['Todos'])
  const [query, setQuery] = useState('')
  const [searchTags, setSearchTags] = useState<string[]>([])
  const [listOpen, setListOpen] = useState(true)
  const [mapRecenterToken, setMapRecenterToken] = useState(0)
  const [mapFocus, setMapFocus] = useState<[number, number] | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [pingSuccess, setPingSuccess] = useState<{ id: number; message: string } | null>(null)
  const [notifications, setNotifications] = useState<ProfileNotification[]>([])
  const [notificationsReady, setNotificationsReady] = useState(false)
  const [notificationsSetupMissing, setNotificationsSetupMissing] = useState(false)
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null)
  const [activeNav, setActiveNav] = useState('mapa')
  const [mobileFilters, setMobileFilters] = useState(false)
  const [newPingOpen, setNewPingOpen] = useState(false)
  const [pickingLocation, setPickingLocation] = useState(false)
  const [drawingArea, setDrawingArea] = useState(false)
  const [locationMode, setLocationMode] = useState<'point' | 'area'>('point')
  const [areaDraft, setAreaDraft] = useState<[number, number][]>([])
  const [draftLocation, setDraftLocation] = useState<[number, number] | null>(null)
  const [occurrenceText, setOccurrenceText] = useState('')
  const [pingColor, setPingColor] = useState<string>(DEFAULT_PING_COLOR)
  const [draftDescription, setDraftDescription] = useState('')
  const [similarPings, setSimilarPings] = useState<SimilarPing[] | null>(null)
  const [submittingPing, setSubmittingPing] = useState(false)
  const [confirmingStillExistsId, setConfirmingStillExistsId] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const [communityLayersOpen, setCommunityLayersOpen] = useState(false)
  const [communityLayers, setCommunityLayers] = useState<CommunityLayers>({ active: true, history: false, participation: false, areas: true })
  useEffect(() => {
    const timer = window.setTimeout(() => setShowStartupSplash(false), 1900)
    return () => window.clearTimeout(timer)
  }, [])
  const nearbyPings = useMemo(() => region ? pings.filter((ping) => distanceKm(region.coordinates, ping.coordinates) <= 7) : [], [pings, region])
  const regionPings = useMemo(() => nearbyPings
    .filter((ping) => showHistory ? ping.status === 'Expirado' : ping.status !== 'Expirado')
    .sort((a, b) => distanceKm(region!.coordinates, a.coordinates) - distanceKm(region!.coordinates, b.coordinates)
      || Date.parse(b.createdAt ?? b.lastReportedAt) - Date.parse(a.createdAt ?? a.lastReportedAt)), [nearbyPings, region, showHistory])
  const searchSuggestions = useMemo(() => [...new Set([
    'Trânsito', 'Serviços', 'Segurança', 'Local perigoso', 'Área',
    ...nearbyPings.flatMap((ping) => [incidentTypeLabel(ping.incidentType, ping.incidentLabel), ping.neighborhood]),
  ])].sort((a, b) => a.localeCompare(b, 'pt-BR')), [nearbyPings])
  const pingFilterOptions = useMemo(() => {
    const labels = [
      ...pingCategoryOptions,
      ...occurrenceOptions.map((option) => option.label),
      ...nearbyPings.map((ping) => incidentTypeLabel(ping.incidentType, ping.incidentLabel)),
    ]
    const unique = [...new Map(labels.map((label) => [normalizeSearchText(label), label])).values()]
    return ['Todos', ...unique]
  }, [nearbyPings])
  const filteredPings = useMemo(() => {
    const terms = [...searchTags, query].map((term) => normalizeSearchText(term.trim())).filter(Boolean)
    const activeFilters = selectedCategories.filter((filter) => filter !== 'Todos')
    return regionPings.filter((ping) => {
      if (activeFilters.length) {
        const incidentLabel = normalizeSearchText(incidentTypeLabel(ping.incidentType, ping.incidentLabel))
        const matchesFilter = activeFilters.some((filter) => filter === ping.category || normalizeSearchText(filter) === incidentLabel)
        if (!matchesFilter) return false
      }
      const searchable = normalizeSearchText(`${ping.description} ${ping.neighborhood} ${ping.category} ${incidentTypeLabel(ping.incidentType, ping.incidentLabel)}`)
      return terms.every((term) => searchable.includes(term))
    })
  }, [regionPings, selectedCategories, query, searchTags])
  const mapPings = useMemo(() => pings
    .filter((ping) => ping.status === 'Expirado' ? communityLayers.history : communityLayers.active), [pings, communityLayers.active, communityLayers.history])
  const center = useMemo<[number, number]>(() => mapFocus ?? region?.coordinates ?? [-22.9068, -43.1817], [region, mapFocus])

  const showToast = useCallback((text: string) => {
    const item = { id: Date.now() + Math.random(), text }
    setToasts((current) => [item, ...current].slice(0, 3))
  }, [])
  const dismissToast = (id: number) => setToasts((current) => current.filter((item) => item.id !== id))
  const closePingSuccess = useCallback(() => setPingSuccess(null), [])
  const toggleCommunityLayer = (layer: CommunityLayerKey) => setCommunityLayers((current) => ({ ...current, [layer]: !current[layer] }))
  const openProfile = async (trigger?: HTMLElement) => {
    if (!supabase || !authUserId) return
    focusReturnRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setAnalyticsOpen(false)
    setActiveNav('perfil')
    const { data, error } = await supabase.rpc('my_profile_summary')
    if (error) {
      reportAppError('Carregar seu perfil', error.code === 'PGRST202' || error.code === '42883'
        ? new Error('A função de resumo do perfil não existe no Supabase. Em um banco novo, execute supabase/setup_ping_rj.sql uma vez. Em um banco existente, execute apenas o bloco 202611270006 dentro desse arquivo e tente novamente.')
        : error)
      return
    }
    if (!data) {
      reportAppError('Carregar seu perfil', new Error('Seu perfil não foi encontrado no banco. Confira o bloco 202611270003 dentro de supabase/setup_ping_rj.sql.'))
      return
    }
    if (!Array.isArray((data as { achievements?: unknown }).achievements)) {
      reportAppError('Atualizar perfil', new Error('O resumo ainda não inclui as conquistas. Execute apenas o bloco 202611270009 dentro de supabase/setup_ping_rj.sql e tente novamente.'))
      return
    }
    setProfileSummary(data as ProfileSummary)
    setProfileOpen(true)
  }
  const signOut = async () => {
    if (!supabase) return
    const { error } = await supabase.auth.signOut()
    if (error) { reportAppError('Sair da conta', error); return }
    setProfileOpen(false)
    setProfileSummary(null)
    setActiveNav('mapa')
  }

  const openNewPing = (trigger?: HTMLElement) => {
    if (!profileOpen) focusReturnRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setAnalyticsOpen(false)
    setProfileOpen(false)
    setSelected(null)
    setPickingLocation(false)
    setDrawingArea(false)
    setLocationMode('point')
    setAreaDraft([])
    setDraftLocation(null)
    setOccurrenceText('')
    setSimilarPings(null)
    setNewPingOpen(true)
  }
  const closeNewPing = () => {
    setNewPingOpen(false)
    window.setTimeout(() => { if (focusReturnRef.current?.isConnected) focusReturnRef.current.focus() }, 0)
  }
  const onAuthenticated = async (user: User) => {
    if (!supabase) return
    const { data: currentSession } = await supabase.auth.getSession()
    if (currentSession.session?.user.id !== user.id) return
    setAuthUserId(user.id)
    setAccountName(String(user.user_metadata?.display_name ?? user.email?.split('@')[0] ?? 'Pessoa da comunidade'))
    const [roleResult, profileResult] = await Promise.all([
      supabase.rpc('my_app_role'),
      supabase.from('profiles').select('reference_municipality,reference_neighborhood,reference_area').eq('id', user.id).maybeSingle(),
    ])
    const { data: latestSession } = await supabase.auth.getSession()
    if (latestSession.session?.user.id !== user.id) return
    if (roleResult.error || profileResult.error) {
      setRole('usuario')
      setAuthChecking(false)
      reportAppError('Carregar perfil do usuário', roleResult.error ?? profileResult.error)
      return
    }
    setRole(roleResult.data === 'admin' ? 'admin' : 'usuario')
    const profile = profileResult.data
    const profileRegion = profile?.reference_neighborhood && profile.reference_municipality
      ? findRegion(`${profile.reference_neighborhood}, ${profile.reference_municipality}`)
      : null
    setRegion(profileRegion ?? null)
    if (profileRegion) localStorage.setItem('pingrj.region', profileRegion.label)
    setAuthChecking(false)
  }
  const chooseRegion = (nextRegion: Region) => {
    setMapFocus(null)
    setRegion(nextRegion)
    localStorage.setItem('pingrj.region', nextRegion.label)
    if (supabase && authUserId) {
      void supabase.from('profiles').update({ reference_municipality: nextRegion.municipality, reference_neighborhood: nextRegion.neighborhood, reference_area: nextRegion.administrativeRegion }).eq('id', authUserId)
        .then(({ error }) => { if (error) reportAppError('Salvar região de referência', error) })
    }
    showToast(`Mapa centrado em ${nextRegion.neighborhood}`)
  }
  useEffect(() => {
    if (!supabase) return
    let alive = true
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return
      if (error || !data.session) { setRole(null); setAuthUserId(null); setAccountName(''); setRegion(null); setAuthChecking(false); return }
      void onAuthenticated(data.session.user)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) { setRole(null); setAuthUserId(null); setAccountName(''); setRegion(null); setPings([]); setAuthChecking(false); return }
      setAuthUserId(session.user.id)
      setAccountName(String(session.user.user_metadata?.display_name ?? session.user.email?.split('@')[0] ?? 'Pessoa da comunidade'))
      window.setTimeout(() => { if (alive) void onAuthenticated(session.user) }, 0)
    })
    return () => { alive = false; subscription.unsubscribe() }
  }, [])
  useEffect(() => {
    if (!supabase || !authUserId) {
      setNotifications([])
      setNotificationsReady(false)
      setNotificationsSetupMissing(false)
      return
    }

    let active = true
    const channel = supabase.channel(`user-notifications-${authUserId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${authUserId}` }, (payload) => {
        const notification = payload.new as ProfileNotification
        setNotifications((current) => [notification, ...current.filter((item) => item.id !== notification.id)].slice(0, 30))
        if (notification.kind === 'ping_confirmed') showToast(`${notification.title}. ${notification.message}`)
      })
      .subscribe()

    void supabase.from('user_notifications').select('id,user_id,ping_id,kind,title,message,created_at')
      .eq('user_id', authUserId).order('created_at', { ascending: false }).limit(30)
      .then(({ data, error }) => {
        if (!active) return
        setNotificationsReady(true)
        if (error) {
          if (error.code === '42P01' || error.code === 'PGRST205') setNotificationsSetupMissing(true)
          else reportAppError('Carregar notificações', error)
          return
        }
        setNotificationsSetupMissing(false)
        setNotifications((current) => {
          const merged = new Map<string, ProfileNotification>()
          for (const item of [...current, ...((data ?? []) as ProfileNotification[])]) merged.set(item.id, item)
          return [...merged.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 30)
        })
      })

    return () => { active = false; void supabase?.removeChannel(channel) }
  }, [authUserId, showToast])
  useEffect(() => {
    if (!supabase || !authUserId) { setPings([]); return }
    let alive = true
    void loadPings().then((items) => { if (alive) setPings(items) }).catch((error) => { if (alive) reportAppError('Carregar pings do Supabase', error) })
    return () => { alive = false }
  }, [authUserId])
  useEffect(() => {
    if (!supabase || !authUserId) return
    const timer = window.setInterval(() => {
      void loadPings().then(setPings).catch((error) => reportAppError('Atualizar validade dos pings', error))
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [authUserId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (confirmation) return
      if (!role || !region) return
      if (typeof event.key !== 'string' || !event.key) return
      if (event.key === 'Escape') {
        const hasOpenLayer = profileOpen || analyticsOpen || newPingOpen || Boolean(selected) || drawingArea || pickingLocation || toasts.length > 0 || Boolean(pingSuccess) || mobileFilters || communityLayersOpen
        if (!hasOpenLayer) return
        event.preventDefault()
        if (drawingArea) { setAreaDraft([]); setDraftLocation(null) }
        setProfileOpen(false)
        setAnalyticsOpen(false)
        setNewPingOpen(false)
        setSelected(null)
        setDrawingArea(false)
        setPickingLocation(false)
        setMobileFilters(false)
        setCommunityLayersOpen(false)
        setToasts([])
        setPingSuccess(null)
        setListOpen(true)
        setActiveNav('mapa')
        if (communityLayersOpen && !profileOpen && !newPingOpen && !selected) window.setTimeout(() => mapLayerButtonRef.current?.focus(), 0)
        else window.setTimeout(() => { if (focusReturnRef.current?.isConnected) focusReturnRef.current.focus() }, 0)
        return
      }
      if (drawingArea && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        setAreaDraft((points) => points.slice(0, -1))
        return
      }
      const target = event.target instanceof HTMLElement ? event.target : null
      const editing = Boolean(target?.isContentEditable || target?.closest('input, textarea, select, [contenteditable="true"]'))
      if (event.key.toLowerCase() === 'n' && !editing && !newPingOpen && !drawingArea && !pickingLocation && !communityLayersOpen && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        openNewPing(target ?? undefined)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [role, region, profileOpen, analyticsOpen, newPingOpen, selected, drawingArea, pickingLocation, toasts.length, pingSuccess, mobileFilters, confirmation, communityLayersOpen])
  useEffect(() => {
    if (confirmation || (!profileOpen && !analyticsOpen && !newPingOpen)) return
    const selector = profileOpen ? '.profile-panel' : newPingOpen ? '.new-ping-modal' : '.analytics-panel'
    const dialog = document.querySelector<HTMLElement>(selector)
    const getFocusable = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') ?? [])]
    getFocusable()[0]?.focus()
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', trapTab)
    return () => document.removeEventListener('keydown', trapTab)
  }, [profileOpen, analyticsOpen, newPingOpen, confirmation])
  const vote = async (pingId: string, nextVote: 'up' | 'down') => {
    const ping = pings.find((item) => item.id === pingId)
    if (!supabase || !authUserId || !ping) { reportAppError('Salvar voto', new Error('Sua sessão não está conectada ao Supabase. Entre novamente e tente votar.')); return }
    const selectedVote = ping.myVote === nextVote ? undefined : nextVote
    try {
      await castVoteInDb(pingId, selectedVote)
      const updated = await loadPings()
      setPings(updated)
      setSelected((current) => current?.id === pingId ? updated.find((item) => item.id === pingId) ?? null : current)
      const updatedPing = updated.find((item) => item.id === pingId)
      if (selectedVote === 'up') {
        setMapFocus(ping.coordinates)
        setMapRecenterToken((token) => token + 1)
      }
      if (selectedVote === 'up') showToast(updatedPing?.status === 'Confirmado'
        ? 'Sua confirma\u00e7\u00e3o foi registrada. O ping foi validado e agora aparece para todos.'
        : 'Sua confirma\u00e7\u00e3o foi registrada. O ping agora aparece no seu mapa e continua em avalia\u00e7\u00e3o para a comunidade.')
      else if (selectedVote === 'down') showToast('Sua contesta\u00e7\u00e3o foi registrada.')
      else if (ping.myVote === 'up') showToast('Sua confirma\u00e7\u00e3o foi removida. O ping continuar\u00e1 no mapa se a comunidade o validar.')
      else showToast('Sua contesta\u00e7\u00e3o foi removida.')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      reportAppError('Salvar voto', message.includes('Authors cannot vote on their own pings')
        ? new Error('O Supabase ainda está com a regra antiga de autovoto. Execute apenas o bloco 202611270005 em supabase/setup_ping_rj.sql e tente novamente. Detalhe: ' + message)
        : error)
    }
  }
  const confirmStillExists = async (pingId: string) => {
    setConfirmingStillExistsId(pingId)
    try {
      await confirmPingStillExistsInDb(pingId)
      const updated = await loadPings()
      setPings(updated)
      setSelected((current) => current?.id === pingId ? updated.find((ping) => ping.id === pingId) ?? null : current)
      showToast('Confirma??o registrada. O prazo deste ping foi renovado por 30 dias.')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('already confirmed')) showToast('Voc? j? confirmou este ping recentemente. Outra pessoa pode confirmar agora.')
      else if (message.includes('confirmation is not due')) showToast('Este ping ainda n?o precisa de uma nova confirma??o.')
      else reportAppError('Confirmar ocorr?ncia', error)
    } finally {
      setConfirmingStillExistsId(null)
    }
  }
  const dismissNotification = async (notificationId: string) => {
    if (!supabase || !authUserId) return
    const { error } = await supabase.from('user_notifications').delete().eq('id', notificationId).eq('user_id', authUserId)
    if (error) { reportAppError('Dispensar notificação', error); return }
    setNotifications((current) => current.filter((item) => item.id !== notificationId))
  }
  const deletePing = async (pingId: string) => {
    const ping = pings.find((item) => item.id === pingId)
    if (!ping || (!ping.isMine && role !== 'admin')) {
      reportAppError('Excluir ping', new Error('Somente quem criou este ping ou uma conta administradora pode excluí-lo.'))
      return
    }
    setConfirmation({
      title: 'Excluir este ping?',
      description: 'Os votos e a conversa associados também serão removidos. Esta ação não pode ser desfeita.',
      confirmLabel: 'Excluir ping',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await deletePingInDb(pingId)
          setPings((current) => current.filter((item) => item.id !== pingId))
          setSelected((current) => current?.id === pingId ? null : current)
          if (profileOpen && supabase) {
            const { data, error } = await supabase.rpc('my_profile_summary')
            if (error) throw error
            if (data) setProfileSummary(data as ProfileSummary)
          }
          showToast('Ping excluído.')
        } catch (error) {
          reportAppError('Excluir ping', error)
        }
      },
    })
  }
  const moderatePing = async (pingId: string, status: 'pending' | 'verified' | 'disputed') => {
    const client = supabase
    if (!client || role !== 'admin') {
      reportAppError('Moderar ping', new Error('Apenas uma conta administradora pode moderar ocorrências.'))
      return
    }
    const action = status === 'verified' ? 'Validar ping' : status === 'disputed' ? 'Marcar como contestado' : 'Reabrir análise'
    setConfirmation({
      title: `${action}?`,
      description: 'A alteração ficará registrada no histórico da conta administradora.',
      confirmLabel: action,
      tone: 'primary',
      onConfirm: async () => {
        try {
          const { error } = await client.rpc('moderate_ping', {
            p_ping_id: pingId,
            p_status: status,
            p_note: `Status alterado para ${status} pelo painel administrativo.`,
          })
          if (error) throw error
          const updated = await loadPings()
          setPings(updated)
          setSelected((current) => current?.id === pingId ? updated.find((item) => item.id === pingId) ?? null : current)
          showToast(status === 'verified' ? 'Ping validado pela administração.' : status === 'disputed' ? 'Ping marcado como contestado.' : 'Ping reaberto para análise.')
        } catch (error) {
          reportAppError('Moderar ping', error)
        }
      },
    })
  }
  const comment = async (pingId: string, text: string) => {
    const ping = pings.find((item) => item.id === pingId)
    if (!supabase || !authUserId || !ping) { reportAppError('Salvar comentário', new Error('Sua sessão não está conectada ao Supabase. Entre novamente e tente comentar.')); return }
    try {
      await addCommentToDb(pingId, text)
      const updated = await loadPings()
      setPings(updated)
      setSelected((current) => current?.id === pingId ? updated.find((item) => item.id === pingId) ?? null : current)
      showToast('Mensagem salva no Supabase.')
    } catch (error) { reportAppError('Salvar comentário', error) }
  }
  const pickPingLocation = (coordinates: [number, number]) => {
    setDraftLocation(coordinates)
    setPickingLocation(false)
    setNewPingOpen(true)
  }
  const completeArea = (points: [number, number][]) => {
    const first = points[0]
    const last = points[points.length - 1]
    const closed = first[0] === last[0] && first[1] === last[1] ? points : [...points, first]
    const openPoints = closed.slice(0, -1)
    const latitudes = openPoints.map(([latitude]) => latitude)
    const longitudes = openPoints.map(([, longitude]) => longitude)
    if (Math.max(...latitudes) - Math.min(...latitudes) > .5 || Math.max(...longitudes) - Math.min(...longitudes) > .5) {
      showToast('A área deve caber em um recorte local de até 0,5° por lado. Ajuste o desenho.')
      return
    }
    const centerPoint: [number, number] = [openPoints.reduce((sum, point) => sum + point[0], 0) / openPoints.length, openPoints.reduce((sum, point) => sum + point[1], 0) / openPoints.length]
    setAreaDraft(closed)
    setDraftLocation(centerPoint)
    setDrawingArea(false)
    setNewPingOpen(true)
  }
  const addAreaPoint = (point: [number, number]) => {
    if (areaDraft.length >= 25) { showToast('Uma área pode ter até 25 pontos.'); return }
    setAreaDraft((points) => [...points, point])
  }
  const startLocationSelection = () => {
    setDraftLocation(null)
    if (locationMode === 'area') {
      setAreaDraft([])
      setDrawingArea(true)
      setPickingLocation(false)
    } else {
      setAreaDraft([])
      setPickingLocation(true)
      setDrawingArea(false)
    }
    setNewPingOpen(false)
  }
  const cancelAreaDrawing = () => { setDrawingArea(false); setAreaDraft([]); setNewPingOpen(true) }
  const publishPing = async (existingPingId: string | null) => {
    const occurrence = resolveOccurrence(occurrenceText)
    if (!draftLocation || !occurrenceText.trim() || ((locationMode === 'area' || occurrence.category === 'Área') && areaDraft.length < 4)) return
    if (!supabase || !authUserId) { reportAppError('Criar ping', new Error('Sua sessão não está conectada ao Supabase. Entre novamente e tente publicar.')); return }
    setSubmittingPing(true)
    try {
      const result = await submitPingReport({
        category: occurrence.category, incidentType: occurrence.id, incidentLabel: occurrence.label, description: draftDescription.trim(),
        coordinates: draftLocation, areaCoordinates: locationMode === 'area' ? areaDraft : undefined, existingPingId, color: pingColor,
      })
      setNewPingOpen(false); setListOpen(true); setShowHistory(false); setDraftDescription(''); setDraftLocation(null); setAreaDraft([]); setLocationMode('point'); setOccurrenceText(''); setSimilarPings(null)
      if (result.grouped) showToast('Relato associado ao acontecimento próximo e contabilizado na validação.')
      else setPingSuccess({ id: Date.now(), message: 'O ping já está no mapa e pode receber avaliações da comunidade.' })
      try {
        const updated = await loadPings()
        setPings(updated)
        setSelected(updated.find((ping) => ping.id === result.id) ?? null)
      } catch (error) {
        reportAppError('Ping salvo, mas não foi possível atualizar a lista', error)
      }
    } catch (error) {
      reportAppError('Criar ping no Supabase', error)
    } finally {
      setSubmittingPing(false)
    }
  }
  const createPing = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const occurrence = resolveOccurrence(occurrenceText)
    if (!draftLocation || !occurrenceText.trim() || ((locationMode === 'area' || occurrence.category === 'Área') && areaDraft.length < 4) || submittingPing) return
    if (!supabase || !authUserId) { reportAppError('Criar ping', new Error('Sua sessão não está conectada ao Supabase. Entre novamente e tente publicar.')); return }
    setSubmittingPing(true)
    try {
      const matches = await findSimilarPings({ category: occurrence.category, incidentType: occurrence.id, coordinates: draftLocation, isArea: locationMode === 'area' })
      if (matches.length) {
        setSimilarPings(matches)
        return
      }
    } catch (error) {
      reportAppError('Verificar relatos próximos', error)
      return
    } finally {
      setSubmittingPing(false)
    }
    await publishPing(null)
  }

  if (showStartupSplash || authChecking) return <main className="auth-loading" aria-busy="true" aria-label="Carregando PingAE"><ThemeToggle dark={darkMode} onToggle={toggleTheme} className="theme-toggle-floating"/><BrandLogo className="loading-brand-logo"/><p>{authChecking ? 'Conectando ao PingAE…' : 'Preparando seu mapa…'}</p></main>
  if (!role) return <LoginGate onAuthenticated={onAuthenticated} darkMode={darkMode} onThemeToggle={toggleTheme}/>
  if (!region) return <RegionGate onChoose={chooseRegion} userName={role === 'admin' ? 'Admin' : 'Pessoa da comunidade'} darkMode={darkMode} onThemeToggle={toggleTheme}/>

  return <main className="app-shell">
    {analyticsOpen && <AnalyticsPanel pings={nearbyPings} regionLabel={`${region.neighborhood} · ${region.municipality}`} onClose={() => { setAnalyticsOpen(false); setActiveNav('mapa'); setListOpen(true); window.setTimeout(() => { if (focusReturnRef.current?.isConnected) focusReturnRef.current.focus() }, 0) }}/>}
    <MapView center={center} recenterToken={mapRecenterToken} pings={mapPings} selectedId={selected?.id} onSelect={(ping) => setSelected(ping)} pickingLocation={pickingLocation} drawingArea={drawingArea} areaDraft={areaDraft} onMapPick={pickPingLocation} onAreaPoint={addAreaPoint} showAreaOutlines={communityLayers.areas} showCommunityActivity={communityLayers.participation}/>
    <div className="map-wash" aria-hidden="true"/>
    <header className="map-topbar"><div className="top-brand" aria-label="PingAE"><BrandLogo className="top-brand-logo" alt="PingAE"/></div><button type="button" className="region-pill" onClick={() => { setMapFocus(null); setRegion(null); setSelected(null) }}><MapPin size={15}/><span><small>SUA REGIÃO</small><strong>{region.neighborhood}<i> · {region.municipality}</i></strong></span><ArrowDown size={14}/></button><TagSearchInput id="map-search-input" className="map-search" label="Buscar pings" placeholder="Buscar no mapa…" tags={searchTags} value={query} suggestions={searchSuggestions} onTagsChange={setSearchTags} onValueChange={setQuery}/><div className="top-actions"><button type="button" className="icon-button analytics-open-button" aria-label="Abrir dados da comunidade" title="Dados da comunidade" onClick={(event) => { focusReturnRef.current = event.currentTarget; setActiveNav('dados'); setSelected(null); setListOpen(true); setAnalyticsOpen(true) }}><BarChart3 size={18}/></button><ThemeToggle dark={darkMode} onToggle={toggleTheme}/><button type="button" className="icon-button notification-button" aria-label={`Notifica\u00e7\u00f5es, ${notifications.length} salvas`} onClick={(event) => void openProfile(event.currentTarget)}><Bell size={18}/>{notifications.length > 0 && <i aria-hidden="true"/>}</button><button type="button" className="user-avatar" aria-label={`Abrir perfil de ${accountName}`} onClick={(event) => void openProfile(event.currentTarget)}><Avatar name={accountName} size="sm" presence/></button></div></header>
    <div className="mobile-map-controls"><TagSearchInput id="map-search-mobile-input" className="mobile-search-button" label="Buscar pings por título, descrição ou ocorrência" placeholder="Buscar um ping ou lugar" tags={searchTags} value={query} suggestions={searchSuggestions} onTagsChange={setSearchTags} onValueChange={setQuery}/><button type="button" className="mobile-filters-button" aria-label="Abrir filtros de pings" aria-expanded={mobileFilters} onClick={() => setMobileFilters(!mobileFilters)}><SlidersHorizontal size={19}/></button></div>
    <div className={`map-tools ${pickingLocation || drawingArea ? 'picking-point' : ''}`}><button type="button"  aria-label={`Voltar para ${region.neighborhood}`} title={`Voltar para ${region.neighborhood}`} onClick={() => { setMapFocus(null); setMapRecenterToken((token) => token + 1) }}><LocateFixed size={19}/></button><button ref={mapLayerButtonRef} type="button" aria-label="Camadas do mapa" aria-expanded={communityLayersOpen} aria-controls="community-layer-panel" onClick={() => setCommunityLayersOpen(!communityLayersOpen)}><Layers2 size={19}/></button><button type="button" aria-label="Legenda do mapa" title="Legenda do mapa" onClick={() => showToast('Cada ping usa a cor escolhida pela pessoa que o publicou. Marcadores agrupados mostram quantos est?o pr?ximos.')}><Compass size={19}/></button><section className="community-layer-panel" id="community-layer-panel" aria-label="Camadas comunitárias" hidden={!communityLayersOpen}><header><div><strong>Camadas do mapa</strong><small>Escolha o que quer visualizar</small></div><button type="button" className="community-layer-close" aria-label="Fechar camadas" onClick={() => { setCommunityLayersOpen(false); mapLayerButtonRef.current?.focus() }}><X size={17}/></button></header><label className="community-layer-option"><span><strong>Pings atuais</strong><small>Ocorrências dentro do prazo</small></span><input type="checkbox" checked={communityLayers.active} onChange={() => toggleCommunityLayer('active')}/></label><label className="community-layer-option"><span><strong>Histórico</strong><small>Pings que já expiraram</small></span><input type="checkbox" checked={communityLayers.history} onChange={() => toggleCommunityLayer('history')}/></label><label className="community-layer-option"><span><strong>Participação comunitária</strong><small>Círculos maiores indicam mais pessoas avaliando</small></span><input type="checkbox" checked={communityLayers.participation} onChange={() => toggleCommunityLayer('participation')}/></label><label className="community-layer-option"><span><strong>Areas no mapa</strong><small>Inclui raios automaticos e desenhos enviados</small></span><input type="checkbox" checked={communityLayers.areas} onChange={() => toggleCommunityLayer('areas')}/></label></section></div>
    {pickingLocation && <div className="pick-location-banner"><MapPin size={16}/><span>Toque no mapa para marcar onde o acontecimento ocorreu</span><button type="button" onClick={() => { setPickingLocation(false); setNewPingOpen(true) }} aria-label="Voltar ao formulário"><X size={15}/></button></div>}
    {drawingArea && <div className="area-draw-banner" role="status" aria-live="polite"><strong>Desenhando contorno da área</strong><span>{areaDraft.length} pontos · toque no mapa para adicionar. Use Ctrl+Z para voltar um ponto.</span><div className="area-draw-actions">{areaDraft.length > 0 && <button type="button" className="area-undo" aria-keyshortcuts="Control+Z" onClick={() => setAreaDraft((points) => points.slice(0, -1))}><Undo2 size={17}/>Desfazer último ponto <kbd>Ctrl+Z</kbd></button>}<button type="button" className="area-finish" disabled={areaDraft.length < 3} onClick={() => completeArea(areaDraft)}>Concluir área</button><button type="button" className="area-cancel" aria-keyshortcuts="Escape" onClick={cancelAreaDrawing}>Cancelar</button></div></div>}
    <section className={`ping-dock ${listOpen ? 'dock-open' : 'dock-collapsed'}`}>
      <button type="button" className="dock-grab" aria-label={listOpen ? 'Recolher pings' : 'Expandir pings'} onClick={() => setListOpen(!listOpen)}><span/></button>
      <header className="dock-header"><div><p className="eyebrow"><span className="live-dot"/> {showHistory ? 'HISTÓRICO DE PINGS' : 'PINGS DA COMUNIDADE'}</p><h1>{showHistory ? 'Relatos anteriores' : 'Perto de você'} <span>{filteredPings.length}</span></h1><p className="dock-summary"><Activity size={14}/> {showHistory ? 'Informações sem atualização recente' : filteredPings.length ? 'Ocorrências atuais e em verificação' : 'Aguardando a primeira contribuição'} <i>·</i> {region.neighborhood}</p></div><div className="dock-header-actions"><button type="button" className="dock-history-toggle" onClick={() => { const nextHistory = !showHistory; setShowHistory(nextHistory); setCommunityLayers((current) => ({ ...current, active: !nextHistory, history: nextHistory })) }}>{showHistory ? 'Atuais' : 'Histórico'}</button><button type="button" className="dock-filter" aria-label="Filtros" aria-expanded={mobileFilters} onClick={() => setMobileFilters(!mobileFilters)}><Filter size={17}/></button></div></header>
      <div className={`category-filters ${mobileFilters ? 'filters-expanded' : 'filters-collapsed'}`}><CategoryTagFilter categories={pingFilterOptions} selected={selectedCategories} open={mobileFilters} onOpenChange={setMobileFilters} onChange={setSelectedCategories}/></div>
      <div className="ping-list">{filteredPings.map((ping) => <PingCard key={ping.id} ping={ping} selected={selected?.id === ping.id} onClick={() => { setSelected(ping); setListOpen(false) }} onVote={vote}/>)}{!filteredPings.length && <p className="empty-list">Ainda não há pings nesta região. Você pode iniciar a conversa.</p>}</div>
      <div className="dock-actions"><button type="button" className="create-ping-button" aria-keyshortcuts="N" title="Atalho: N cria um ping; Esc fecha os painéis" onClick={(event) => openNewPing(event.currentTarget)}><Plus size={21}/><span>Criar um ping</span><kbd>N</kbd></button></div>
    </section>
    {selected && <div className="desktop-detail"><PingDetail ping={pings.find((ping) => ping.id === selected.id) ?? selected} onConfirmStillExists={confirmStillExists} confirmingStillExists={confirmingStillExistsId === selected.id} onClose={() => setSelected(null)} onVote={vote} onComment={comment} onDelete={deletePing} isAdmin={role === 'admin'} onModerate={moderatePing}/></div>}
    {selected && <div className="mobile-detail"><PingDetail mobile ping={pings.find((ping) => ping.id === selected.id) ?? selected} onConfirmStillExists={confirmStillExists} confirmingStillExists={confirmingStillExistsId === selected.id} onClose={() => { setSelected(null); setListOpen(true) }} onVote={vote} onComment={comment} onDelete={deletePing} isAdmin={role === 'admin'} onModerate={moderatePing}/></div>}
    <nav className="bottom-nav" aria-label="Navegacao principal"><button className={activeNav === 'mapa' ? 'nav-active' : ''} onClick={() => { setActiveNav('mapa'); setAnalyticsOpen(false); setSelected(null); setListOpen(true) }}><MapPin size={20}/><span>Mapa</span></button><button className={activeNav === 'dados' ? 'nav-active' : ''} aria-label="Abrir dados da comunidade" onClick={(event) => { focusReturnRef.current = event.currentTarget; setActiveNav('dados'); setSelected(null); setListOpen(true); setAnalyticsOpen(true) }}><BarChart3 size={20}/><span>Dados</span></button><button className="nav-create" aria-keyshortcuts="N" onClick={(event) => openNewPing(event.currentTarget)} aria-label="Criar ping"><Plus size={24}/></button><button className={activeNav === 'atividade' ? 'nav-active' : ''} onClick={(event) => { setActiveNav('atividade'); void openProfile(event.currentTarget) }}><Activity size={20}/><span>Atividade</span></button><button className={activeNav === 'perfil' ? 'nav-active' : ''} onClick={(event) => void openProfile(event.currentTarget)}><UserRound size={20}/><span>Perfil</span></button></nav>
    {profileOpen && profileSummary && <ProfilePanel summary={profileSummary} notifications={notifications} notificationsReady={notificationsReady} notificationsSetupMissing={notificationsSetupMissing} onDismissNotification={(id) => void dismissNotification(id)} onDelete={deletePing} onSignOut={signOut} onClose={() => { setProfileOpen(false); setActiveNav('mapa'); window.setTimeout(() => { if (focusReturnRef.current?.isConnected) focusReturnRef.current.focus() }, 0) }}/>}
    {pingSuccess && <PingSuccess key={pingSuccess.id} message={pingSuccess.message} onClose={closePingSuccess}/>}
    <div className="map-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
    {toasts.length > 0 && <section className="toast-stack" aria-label="Notificações recentes" aria-live="polite">{toasts.map((item) => <Toast key={item.id} item={item} onClose={() => dismissToast(item.id)}/>)}</section>}
    {confirmation && <ConfirmDialog
      title={confirmation.title}
      description={confirmation.description}
      confirmLabel={confirmation.confirmLabel}
      tone={confirmation.tone}
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { const action = confirmation.onConfirm; setConfirmation(null); void action() }}
    />}
    {newPingOpen && <div className="modal-backdrop" onClick={closeNewPing}><form className="new-ping-modal" role="dialog" aria-modal="true" aria-labelledby="create-ping-title" onSubmit={createPing} onClick={(event) => event.stopPropagation()}>
      <button type="button" className="modal-close" aria-keyshortcuts="Escape" onClick={closeNewPing} aria-label="Fechar"><X size={18}/></button>
      <div className="modal-icon"><Sparkles size={20}/></div><p className="eyebrow">CONTE O QUE ESTÁ ACONTECENDO</p><h2 id="create-ping-title">Criar um ping</h2>
      <p>Escolha se o acontecimento fica em um ponto ou ocupa uma área do mapa.</p>
      <div className="ping-geometry-options" role="group" aria-label="Formato da localização">
        <button type="button" className={locationMode === 'point' ? 'geometry-option-active' : ''} aria-pressed={locationMode === 'point'} disabled={resolveOccurrence(occurrenceText).category === 'Área'} onClick={() => { setLocationMode('point'); setAreaDraft([]); setDraftLocation(null) }}><MapPin size={17}/><span><strong>Ponto</strong><small>Um local específico</small></span></button>
        <button type="button" className={locationMode === 'area' ? 'geometry-option-active' : ''} aria-pressed={locationMode === 'area'} onClick={() => { setLocationMode('area'); setAreaDraft([]); setDraftLocation(null) }}><span className="geometry-area-icon">▧</span><span><strong>Desenhar área</strong><small>Contorno livre no mapa</small></span></button>
      </div>
      <button type="button" className={`location-choice ${draftLocation ? 'location-chosen' : ''}`} onClick={startLocationSelection}><MapPin size={16}/><span>{locationMode === 'area' ? areaDraft.length >= 4 ? 'Área pronta · tocar para redesenhar' : 'Abrir mapa e desenhar área' : draftLocation ? `Ponto marcado · ${draftLocation[0].toFixed(3)}, ${draftLocation[1].toFixed(3)}` : 'Abrir mapa e marcar ponto'}</span><ArrowDown size={15}/></button>
      {locationMode === 'area' && <p className="geometry-help">Toque no mapa para marcar o contorno. O desenho fica visível antes de publicar.</p>}
      <label>O que está acontecendo?<OccurrencePicker value={occurrenceText} onChange={(value) => { const resolved = resolveOccurrence(value); setOccurrenceText(value); setSimilarPings(null); if (resolved.category === 'Área') { setLocationMode('area'); setAreaDraft([]); setDraftLocation(null) } }}/><small className="occurrence-hint">Selecione uma ocorrência ou escreva outra. Você pode marcar um ponto ou desenhar uma área.</small></label>
      <fieldset className="ping-color-fieldset"><legend>Cor do ping no mapa</legend><div role="radiogroup" aria-label="Cor do ping" className="ping-color-options">{PING_COLORS.map((option) => <button key={option.value} type="button" role="radio" aria-checked={pingColor === option.value} aria-label={option.label} title={option.label} className={pingColor === option.value ? 'ping-color-selected' : ''} onClick={() => setPingColor(option.value)}><span style={{ backgroundColor: option.value }}>{pingColor === option.value && <Check size={14}/>}</span></button>)}</div><small>Ao associar o relato a um ping existente, a cor original é mantida.</small></fieldset>
      {similarPings && <section className="similar-ping-matches" aria-live="polite"><strong>Encontramos relatos recentes do mesmo tipo nas proximidades</strong><p>É o mesmo acontecimento? Ao associar, seu relato entra na validação e atualiza a data do evento.</p>{similarPings.map((match) => <article key={match.id}><div><b>{incidentTypeLabel(match.incident_type, match.incident_label)}</b><small>{incidentTypeLabel(match.incident_type, match.incident_label)} · {match.distance_m} m · atualizado {Math.max(0, Math.floor((Date.now() - new Date(match.last_reported_at).getTime()) / 60_000))} min atrás</small></div><button type="button" disabled={submittingPing} onClick={() => void publishPing(match.id)}>É este evento</button></article>)}<button type="button" className="similar-new-event" disabled={submittingPing} onClick={() => void publishPing(null)}>É outro acontecimento · publicar separado</button></section>}
      <label><span>Observação <small>(opcional)</small></span><textarea maxLength={2000} value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} placeholder="Adicione um detalhe, se quiser…" rows={3}/></label>
      <button className="email-login" type="submit" disabled={submittingPing || Boolean(similarPings) || !occurrenceText.trim() || !draftLocation || ((locationMode === 'area' || resolveOccurrence(occurrenceText).category === 'Área') && areaDraft.length < 4)}>{submittingPing ? 'Verificando…' : similarPings ? 'Escolha acima' : 'Verificar relatos próximos'} <ArrowDown size={16}/></button><small className="modal-footnote">A validade é automática e varia conforme o tipo. Relatos vencidos ficam no histórico.</small>
    </form></div>}
  </main>
}

