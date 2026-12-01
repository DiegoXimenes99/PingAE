import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { ActivityIndicator, Alert, Animated, Image, KeyboardAvoidingView, LayoutAnimation, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import MapView, { Marker, Polygon, Region as MapRegion } from 'react-native-maps'
import * as Location from 'expo-location'
import { MaterialCommunityIcons } from '@expo/vector-icons'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './src/supabase'
import { categories, colors, occurrences } from './src/occurrences'

type Tab = 'map' | 'profile' | 'nearby' | 'history'
type Ping = {
  id: string; category: string; incident_type: string; incident_label: string; description: string
  latitude: number; longitude: number; area_geometry: { coordinates?: number[][][] } | null
  color: string; status: string; created_at: string; expires_at: string | null; last_reported_at: string
  upvotes: number; downvotes: number; myVote?: number
}
type Comment = { id: string; body: string; created_at: string }
type Coords = { latitude: number; longitude: number; accuracy?: number }
type ToastMessage = { title: string; body: string; id: number }
type CreateFailure = { message: string; diagnostic: string }

const rio: MapRegion = { latitude: -22.9068, longitude: -43.1729, latitudeDelta: 0.16, longitudeDelta: 0.16 }
const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#151722' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#A5A5B5' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#151722' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#303341' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#242733' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#414352' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#1A1C27' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#18241F' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#111925' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#252834' }] },
]
const categoryLabel = (id: string) => categories.find((item) => item.id === id)?.label ?? id
const occurrenceChoices = Object.entries(occurrences).flatMap(([category, items]) => items.map((item) => ({ ...item, category })))
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)
const hasPreciseLocation = (permission: Location.LocationPermissionResponse) => {
  if (!permission.granted) return false
  if (Platform.OS === 'ios') return permission.ios?.accuracy === 'full'
  if (Platform.OS === 'android') return permission.android?.accuracy === 'fine'
  return true
}
const friendlyError = (error: unknown) => {
  const source = typeof error === 'object' && error !== null ? error as { message?: string; code?: string } : {}
  const message = source.message ?? (error instanceof Error ? error.message : '')
  const code = source.code ?? ''
  if (/Invalid incident type/i.test(message)) return 'Essa ocorrência ainda não está sincronizada com o banco. Peça para atualizar a configuração do Supabase.'
  if (/Description must be at most/i.test(message)) return 'A observação passou do limite de 2.000 caracteres. Encurte o texto e tente novamente.'
  if (/Incident label must be/i.test(message)) return 'O tipo de ocorrência precisa ter um nome. Escolha uma opção ou escreva um nome válido.'
  if (/Invalid ping color/i.test(message)) return 'A cor escolhida está desatualizada. Feche e abra a criação do ping para atualizar as opções.'
  if (/Invalid coordinates/i.test(message)) return 'Não conseguimos validar sua localização. Atualize o GPS e tente publicar novamente.'
  if (/Invalid area geometry/i.test(message)) return 'O desenho da área não foi aceito. Apague o contorno e desenhe novamente com pelo menos três pontos.'
  if (code === 'PGRST202' || code === '42883') return 'O banco ainda não reconhece a função de criação de ping. Atualize o setup do Supabase.'
  if (code === '42P01' || code === 'PGRST205') return 'A tabela de pings não foi encontrada no Supabase. Confira se o arquivo setup_ping_rj.sql foi executado.'
  if (code === '42703') return 'O banco está com uma versão antiga das colunas de ping. Atualize o setup do Supabase.'
  if (code === '42501' || /permission denied|row-level security/i.test(message)) return 'Sua sessão não tem permissão para essa ação. Saia da conta e entre novamente.'
  if (/Authentication required/i.test(message)) return 'Sua sessão expirou. Entre novamente para publicar.'
  if (/already reported|matching active event/i.test(message)) return 'Você já relatou esse acontecimento ou ele mudou enquanto você criava o ping. Atualize o mapa e tente de novo.'
  if (/Only area pings|require a drawn area/i.test(message)) return 'Para publicar como Área, desenhe o contorno no mapa antes de enviar.'
  if (/Email not confirmed/i.test(message)) return 'Confirme seu e-mail antes de entrar. Confira também a caixa de spam.'
  if (/Invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos.'
  if (/network|fetch|timeout/i.test(message)) return 'Sem conexão com o Supabase agora. Confira a internet e tente novamente.'
  if (code === '23505') return 'Esse relato já foi enviado pela sua conta.'
  return 'Não conseguimos concluir agora. Confira sua conexão e tente novamente em instantes.'
}

function AppContent() {
  const [session, setSession] = useState<Session | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [tab, setTab] = useState<Tab>('map')
  const [pings, setPings] = useState<Ping[]>([])
  const [selected, setSelected] = useState<Ping | null>(null)
  const [confirmingSelected, setConfirmingSelected] = useState(false)
  const [comments, setComments] = useState<Comment[]>([])
  const [commentText, setCommentText] = useState('')
  const [region, setRegion] = useState<MapRegion>(rio)
  const [myLocation, setMyLocation] = useState<Coords | null>(null)
  const [locationPermission, setLocationPermission] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [mapError, setMapError] = useState<{ message: string; partial: boolean } | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [areaMode, setAreaMode] = useState(false)
  const [locating, setLocating] = useState(false)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const [createFailure, setCreateFailure] = useState<CreateFailure | null>(null)
  const [showCreateDiagnostic, setShowCreateDiagnostic] = useState(false)
  const [showHistoryOnMap, setShowHistoryOnMap] = useState(false)
  const [mapFilter, setMapFilter] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [mapSearch, setMapSearch] = useState('')
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [profileName, setProfileName] = useState('Pessoa da comunidade')
  const [authoredCount, setAuthoredCount] = useState(0)
  const [activeAuthoredPingCount, setActiveAuthoredPingCount] = useState(0)
  const [verifiedPingCount, setVerifiedPingCount] = useState(0)
  const [communityVoteCount, setCommunityVoteCount] = useState(0)
  const [profilePings, setProfilePings] = useState<{ created_at: string; status: string; confirmations: number }[]>([])
  const [reputationEvents, setReputationEvents] = useState<{ reason: string; delta: number; created_at: string }[]>([])
  const [todayReputationGain, setTodayReputationGain] = useState<number | null>(null)
  const [reputation, setReputation] = useState(0)
  const [achievements, setAchievements] = useState<{ title: string; description: string; earned: boolean; progress: number; target: number }[]>([])
  const [formCategory, setFormCategory] = useState('traffic')
  const [formType, setFormType] = useState('traffic_general')
  const [customIncidentLabel, setCustomIncidentLabel] = useState('')
  const [formDescription, setFormDescription] = useState('')
  const [formColor, setFormColor] = useState(colors[0])
  const [formCoords, setFormCoords] = useState<Coords | null>(null)
  const [areaPoints, setAreaPoints] = useState<Coords[]>([])

  function pushToast(message: Omit<ToastMessage, 'id'>) {
    setToasts((items) => [{ ...message, id: Date.now() }, ...items].slice(0, 3))
  }

  const dismissToast = useCallback((id: number) => setToasts((items) => items.filter((item) => item.id !== id)), [])

  useEffect(() => {
    if (!supabase) { setAuthReady(true); return }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    Location.getForegroundPermissionsAsync().then((permission) => setLocationPermission(hasPreciseLocation(permission))).catch(() => setLocationPermission(false))
  }, [])

  useEffect(() => {
    if (!session) { setIsAdmin(false); return }
    if (!session || !supabase) return
    setIsAdmin(false)
    supabase.rpc('my_app_role').then(({ data }) => setIsAdmin(data === 'admin'))
    refreshPings()
    supabase.rpc('my_profile_summary').then(({ data }) => {
      if (data?.display_name) setProfileName(data.display_name)
      setAuthoredCount(Number(data?.pings?.total ?? 0))
      setActiveAuthoredPingCount(Number(data?.pings?.pending ?? 0) + Number(data?.pings?.verified ?? 0) + Number(data?.pings?.disputed ?? 0))
      setVerifiedPingCount(Number(data?.pings?.verified ?? 0))
      setCommunityVoteCount(Number(data?.community_votes ?? 0))
      setProfilePings(Array.isArray(data?.pings?.items) ? data.pings.items : [])
      setReputationEvents(Array.isArray(data?.reputation_events) ? data.reputation_events : [])
      setReputation(Number(data?.reputation ?? 0))
      setAchievements(data?.achievements ?? [])
    })
  }, [session])

  useEffect(() => {
    if (tab !== 'profile' || !session || !supabase) return
    let active = true
    setTodayReputationGain(null)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    void supabase.from('reputation_events').select('delta,created_at').gte('created_at', today.toISOString()).order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (!active) return
        setTodayReputationGain(error ? null : (data ?? []).reduce((sum, event) => sum + Math.max(0, Number(event.delta)), 0))
      })
    return () => { active = false }
  }, [tab, session?.user.id])

  useEffect(() => {
    if (!session || tab !== 'map' || locationPermission === false) return
    void requestPreciseLocation()
  }, [session, tab, locationPermission])

  async function refreshPings() {
    if (!supabase) return false
    setRefreshing(true)
    try {
      const { error: purgeError } = await supabase.rpc('purge_expired_unvalidated_pings')
      if (purgeError && purgeError.code !== 'PGRST202' && purgeError.code !== '42883') throw purgeError
      const [pingResult, countResult, voteResult] = await Promise.all([
        supabase.from('pings').select('id,category,incident_type,incident_label,description,latitude,longitude,area_geometry,color,status,created_at,last_reported_at,expires_at').order('created_at', { ascending: false }).limit(500),
        supabase.from('ping_vote_counts').select('ping_id,confirmations,challenges'),
        supabase.rpc('my_ping_votes'),
      ])
      if (pingResult.error) throw pingResult.error
      const counts = new Map((countResult.data ?? []).map((row: any) => [row.ping_id, row]))
      const votes = new Map((voteResult.data ?? []).map((row: any) => [row.ping_id, row.value]))
      const previousCounts = new Map(pings.map((ping) => [ping.id, ping]))
      setPings((pingResult.data ?? []).map((row: any) => {
        const count: any = counts.get(row.id)
        const previous = previousCounts.get(row.id)
        return { ...row, color: row.color ?? colors[0], upvotes: count?.confirmations ?? previous?.upvotes ?? 0, downvotes: count?.challenges ?? previous?.downvotes ?? 0, myVote: votes.get(row.id) as number | undefined ?? previous?.myVote }
      }))
      setMapError(countResult.error || voteResult.error ? { message: 'Os pings chegaram, mas as avaliações não atualizaram. Tente novamente.', partial: true } : null)
      return true
    } catch (error) {
      console.warn('[PingAE] Não foi possível atualizar o mapa:', error)
      setMapError({ message: friendlyError(error), partial: false })
      return false
    } finally {
      setRefreshing(false)
    }
  }

  async function getPreciseCoordinates(): Promise<Coords | null> {
    const current = await Location.getForegroundPermissionsAsync()
    const result = current.granted ? current : await Location.requestForegroundPermissionsAsync()
    const preciseGranted = hasPreciseLocation(result)
    setLocationPermission(preciseGranted)
    if (!preciseGranted) {
      Alert.alert('Localização precisa necessária', 'Para centralizar o mapa e publicar o ping no local onde você está, permita a localização precisa nas configurações do aparelho.')
      return null
    }
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })
    return { latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracy: fix.coords.accuracy ?? undefined }
  }

  async function requestPreciseLocation() {
    try {
      const coords = await getPreciseCoordinates()
      if (!coords) return
      setMyLocation(coords)
      setRegion({ ...coords, latitudeDelta: 0.025, longitudeDelta: 0.025 })
    } catch {
      Alert.alert('Localização indisponível', 'Não conseguimos obter sua posição agora. Tente novamente em alguns instantes.')
    }
  }

  async function authenticate() {
    if (!supabase) { Alert.alert('Configuração necessária', 'Adicione a URL e a chave publicável do Supabase no arquivo mobile/.env.'); return }
    if (!email.trim() || password.length < 6) { Alert.alert('Confira os dados', 'Informe seu e-mail e uma senha com pelo menos 6 caracteres.'); return }
    setAuthBusy(true)
    try {
      const result = authMode === 'login'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName.trim() || 'Pessoa da comunidade' } } })
      if (result.error) { Alert.alert('Não foi possível entrar', friendlyError(result.error)); return }
      if (authMode === 'signup' && !result.data.session) Alert.alert('Confira seu e-mail', 'Enviamos um link de confirmação. Depois de confirmar, volte para entrar na sua conta.')
    } catch (error) {
      Alert.alert('Não foi possível conectar', friendlyError(error))
    } finally {
      setAuthBusy(false)
    }
  }

  const now = Date.now()
  const activePings = useMemo(() => pings.filter((ping) => ping.category === 'dangerous_place' || ping.expires_at === null || new Date(ping.expires_at).getTime() > now), [pings])
  const expiredPings = useMemo(() => pings.filter((ping) => ping.category !== 'dangerous_place' && ping.expires_at !== null && new Date(ping.expires_at).getTime() <= now), [pings])
  const visiblePings = useMemo(() => {
    const source = showHistoryOnMap ? pings : activePings
    const query = mapSearch.trim().toLocaleLowerCase('pt-BR')
    return source.filter((ping) => {
      const textMatches = !query || `${ping.incident_label} ${ping.description} ${categoryLabel(ping.category)}`.toLocaleLowerCase('pt-BR').includes(query)
      const categoryMatches = mapFilter === 'all' || ping.category === mapFilter
      return textMatches && categoryMatches
    })
  }, [showHistoryOnMap, pings, activePings, mapFilter, mapSearch])
  const nearbyPings = useMemo(() => [...activePings].sort((a, b) => distanceKm(a, myLocation ?? region) - distanceKm(b, myLocation ?? region)), [activePings, myLocation, region])

  async function openPing(ping: Ping) {
    setSelected(ping)
    setComments([])
    if (!supabase) return
    const { data, error } = await supabase.from('ping_comments').select('id,body,created_at').eq('ping_id', ping.id).order('created_at', { ascending: true }).limit(100)
    if (!error) setComments(data ?? [])
  }

  async function vote(ping: Ping, value: 1 | -1) {
    if (!supabase || !session) { Alert.alert('Entre na sua conta', 'Faça login para avaliar um ping.'); return }
    const next = ping.myVote === value ? 0 : value
    try {
      const { error } = await supabase.rpc('cast_ping_vote', { p_ping_id: ping.id, p_value: next })
      if (error) throw error
      const updatedPing = {
        ...ping,
        myVote: next === 0 ? undefined : next,
        upvotes: ping.upvotes + (next === 1 ? 1 : 0) - (ping.myVote === 1 ? 1 : 0),
        downvotes: ping.downvotes + (next === -1 ? 1 : 0) - (ping.myVote === -1 ? 1 : 0),
      }
      setPings((items) => items.map((item) => item.id === ping.id ? updatedPing : item))
      setSelected((item) => item?.id === ping.id ? updatedPing : item)
      if (next === 1) setRegion({ latitude: ping.latitude, longitude: ping.longitude, latitudeDelta: 0.025, longitudeDelta: 0.025 })
      await refreshPings()
      setPings((items) => items.map((item) => item.id === ping.id ? { ...item, myVote: next === 0 ? undefined : next } : item))
      setSelected((item) => item?.id === ping.id ? { ...item, myVote: next === 0 ? undefined : next } : item)
    } catch (error) {
      Alert.alert('Não foi possível registrar', friendlyError(error))
    }
  }

  async function confirmSelectedStillExists() {
    if (!supabase || !session || !selected || confirmingSelected) return
    setConfirmingSelected(true)
    try {
      const { error } = await supabase.rpc('confirm_ping_still_exists', { p_ping_id: selected.id })
      if (error) throw error
      await refreshPings()
      setSelected((current) => current?.id === selected.id ? { ...current, last_reported_at: new Date().toISOString() } : current)
      pushToast({ title: 'Confirmação registrada', body: 'A comunidade confirmou que este local continua sendo considerado perigoso.' })
    } catch (error) {
      Alert.alert('Não foi possível confirmar', friendlyError(error))
    } finally {
      setConfirmingSelected(false)
    }
  }
  async function sendComment() {
    const body = commentText.trim()
    if (!supabase || !session || !selected || !body) return
    const { error } = await supabase.from('ping_comments').insert({ ping_id: selected.id, author_id: session.user.id, body })
    if (error) { Alert.alert('Não foi possível enviar', friendlyError(error)); return }
    setCommentText('')
    const { data } = await supabase.from('ping_comments').select('id,body,created_at').eq('ping_id', selected.id).order('created_at', { ascending: true }).limit(100)
    setComments(data ?? [])
  }

  async function deleteSelectedPing() {
    if (!supabase || !selected || !isAdmin) return
    const client = supabase
    Alert.alert('Excluir ping?', 'Esta ação remove o ping e os dados associados, inclusive do histórico. Não pode ser desfeita.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: async () => {
        const { error } = await client.from('pings').delete().eq('id', selected.id)
        if (error) { Alert.alert('Não foi possível excluir', friendlyError(error)); return }
        setPings((items) => items.filter((item) => item.id !== selected.id))
        setSelected(null)
        pushToast({ title: 'Ping excluído', body: 'O registro foi removido.' })
      } },
    ])
  }

  async function startCreate() {
    setLocating(true)
    let coords: Coords | null = null
    try {
      coords = await getPreciseCoordinates()
    } catch {
      Alert.alert('Localização indisponível', 'Não conseguimos obter sua posição agora. Confira o GPS do aparelho e tente novamente.')
    } finally {
      setLocating(false)
    }
    if (!coords) return
    setMyLocation(coords)
    setRegion({ ...coords, latitudeDelta: 0.025, longitudeDelta: 0.025 })
    setFormCategory('traffic'); setFormType('traffic_general'); setFormDescription(''); setFormColor(colors[0]); setAreaPoints([])
    setCustomIncidentLabel('')
    setFormCoords(coords)
    setAreaMode(false)
    setCreateOpen(true)
  }

  async function submitPing() {
    if (!supabase || !session) { Alert.alert('Entre na sua conta', 'Faça login para criar um ping.'); return }
    if (formCategory === 'area' && areaPoints.length < 3) { Alert.alert('Desenhe a área', 'Toque em pelo menos três pontos do mapa para marcar a região.'); return }
    if (formType === 'custom_other' && !customIncidentLabel.trim()) { Alert.alert('Descreva a ocorrência', 'Escreva o nome do tipo de ocorrência.'); return }
    setLoading(true)
    setCreateFailure(null)
    setShowCreateDiagnostic(false)
    let newPing: Ping | null = null
    try {
      let currentLocation = formCoords
      if (formCategory !== 'area') {
        currentLocation = await getPreciseCoordinates()
        if (!currentLocation) return
        setMyLocation(currentLocation)
        setRegion({ ...currentLocation, latitudeDelta: 0.025, longitudeDelta: 0.025 })
      }
      const areaGeometry = formCategory === 'area' ? { type: 'Polygon', coordinates: [[...areaPoints.map((point) => [point.longitude, point.latitude]), [areaPoints[0].longitude, areaPoints[0].latitude]]] } : null
      const incidentCoords = formCategory === 'area' ? areaCenter(areaPoints) : currentLocation
      if (!incidentCoords) throw new Error('Não foi possível obter a localização atual.')
      const incident = occurrences[formCategory]?.find((item) => item.id === formType)
      const customType = `custom_${customIncidentLabel.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 55) || 'outros'}`
      const eventType = formType === 'custom_other' ? customType : formType
      const eventLabel = formType === 'custom_other' ? customIncidentLabel.trim() : incident?.label ?? 'Ocorrência comunitária'
      const { data, error } = await supabase.rpc('submit_ping_report', {
        p_category: formCategory,
        p_event_type: eventType,
        p_event_label: eventLabel,
        p_description: formDescription.trim(),
        p_color: formColor,
        p_latitude: incidentCoords.latitude,
        p_longitude: incidentCoords.longitude,
        p_area_geometry: areaGeometry,
        p_existing_ping_id: null,
      })
      if (error) throw error
      const saved = Array.isArray(data) ? data[0] : data
      if (!saved?.ping_id) throw new Error('O Supabase não retornou o identificador do ping criado.')
      const createdAt = new Date().toISOString()
      newPing = { id: saved.ping_id, category: formCategory, incident_type: eventType, incident_label: eventLabel, description: formDescription.trim(), latitude: incidentCoords.latitude, longitude: incidentCoords.longitude, area_geometry: areaGeometry, color: formColor, status: saved.status ?? 'pending', created_at: createdAt, last_reported_at: createdAt, expires_at: saved.expires_at, upvotes: 0, downvotes: 0, myVote: undefined }
    } catch (error) {
      const source = typeof error === 'object' && error !== null ? error as { message?: string; code?: string; details?: string; hint?: string } : {}
      const diagnostic = [source.code, source.message, source.details, source.hint].filter(Boolean).join(' · ') || String(error)
      console.error('[PingAE] Falha ao publicar ping:', diagnostic)
      setCreateFailure({ message: friendlyError(error), diagnostic })
      return
    } finally {
      setLoading(false)
    }
    if (!newPing) return
    setCreateOpen(false)
    setAreaMode(false)
    setTab('map')
    setPings((items) => [newPing!, ...items.filter((ping) => ping.id !== newPing!.id)])
    await refreshPings()
    setPings((items) => items.some((ping) => ping.id === newPing!.id) ? items : [newPing!, ...items])
    pushToast({ title: 'Ping publicado!', body: 'Ele já está no mapa e pode receber avaliações da comunidade.' })
  }

  if (!authReady) return <LoadingScreen />
  if (!session) return <AuthScreen mode={authMode} setMode={setAuthMode} email={email} setEmail={setEmail} password={password} setPassword={setPassword} displayName={displayName} setDisplayName={setDisplayName} busy={authBusy} submit={authenticate} configured={Boolean(supabase)} />

  const handleMapPress = (event: any) => {
    const coordinate = event.nativeEvent.coordinate as Coords
    if (areaMode) { setAreaPoints((points) => [...points, coordinate]); setFormCoords(pointsOrCenter(areaPoints, coordinate)); return }
  }

  return (
    <SafeAreaView style={styles.app}>
      <StatusBar barStyle="light-content" />
      <View style={styles.content}>
        {tab === 'map' && <View style={styles.mapWrap}>
          <MapView style={StyleSheet.absoluteFill} customMapStyle={darkMapStyle} initialRegion={region} region={region} onRegionChangeComplete={setRegion} onPress={handleMapPress} showsUserLocation={Boolean(myLocation)} showsMyLocationButton={false} toolbarEnabled={false}>
            {visiblePings.map((ping) => {
              const expired = ping.category !== 'dangerous_place' && ping.expires_at !== null && new Date(ping.expires_at).getTime() <= now
              const faded = expired || (ping.status !== 'verified' && ping.myVote !== 1)
              const coords = polygonCoords(ping.area_geometry)
              return <Fragment key={ping.id}>
                {coords.length >= 3 && <Polygon coordinates={coords} fillColor={`${ping.color}${faded ? '33' : '66'}`} strokeColor={`${ping.color}${faded ? '66' : 'FF'}`} strokeWidth={faded ? 2 : 3} />}
                <Marker coordinate={{ latitude: ping.latitude, longitude: ping.longitude }} onPress={() => openPing(ping)} tracksViewChanges={selected?.id === ping.id}>
                  <View style={[styles.marker, { backgroundColor: `${ping.color}${faded ? '44' : 'FF'}`, borderColor: ping.color, opacity: faded ? 0.2 : 1 }]}><Text style={styles.markerText}>●</Text></View>
                </Marker>
              </Fragment>
            })}
            {areaMode && areaPoints.map((point, index) => <Marker key={`${point.latitude}-${index}`} coordinate={point} anchor={{ x: 0.5, y: 0.5 }}><View style={styles.areaPoint}><Text style={styles.areaPointText}>{index + 1}</Text></View></Marker>)}
            {areaMode && formCoords && <Marker coordinate={formCoords} pinColor="#292A28" />}
          </MapView>
          <View style={styles.mapTop}>
            <View style={styles.mapHeaderRow}><Image source={require('./assets/pingae-mark.png')} style={styles.mapLogo} resizeMode="contain" accessibilityLabel="PingAE" /><View style={styles.searchWrap}><MaterialCommunityIcons name="magnify" size={20} color="#A5A5B5" /><TextInput value={mapSearch} onChangeText={setMapSearch} placeholder="Buscar ocorrência ou lugar" placeholderTextColor="#888898" style={styles.mapSearchInput} returnKeyType="search" /></View></View>
            <SoftPressable accessibilityRole="button" accessibilityLabel="Escolher categoria para filtrar pings" accessibilityState={{ expanded: filterOpen }} onPress={() => setFilterOpen(true)} style={filterStyles.filterButton}><MaterialCommunityIcons name="filter-variant" size={18} color="#FF6B9A" /><Text numberOfLines={1} style={filterStyles.filterButtonText}>{mapFilter === 'all' ? 'Todas as categorias' : categoryLabel(mapFilter)}</Text><MaterialCommunityIcons name="chevron-down" size={18} color="#A5A5B5" /></SoftPressable>
          </View>
          <View style={styles.mapActionDock} accessibilityLabel="Atalhos do mapa">
            <SoftPressable accessibilityRole="button" accessibilityLabel="Centralizar na minha localização" style={styles.mapActionButton} onPress={requestPreciseLocation}><MaterialCommunityIcons name="crosshairs-gps" size={23} color="#FFFFFF" /></SoftPressable>
            <SoftPressable accessibilityRole="button" accessibilityLabel="Aumentar zoom do mapa" style={styles.mapActionButton} onPress={() => setRegion((current) => ({ ...current, latitudeDelta: Math.max(0.002, current.latitudeDelta * 0.55), longitudeDelta: Math.max(0.002, current.longitudeDelta * 0.55) }))}><MaterialCommunityIcons name="plus" size={25} color="#FFFFFF" /></SoftPressable>
            <SoftPressable accessibilityRole="button" accessibilityLabel="Diminuir zoom do mapa" style={styles.mapActionButton} onPress={() => setRegion((current) => ({ ...current, latitudeDelta: Math.min(60, current.latitudeDelta * 1.8), longitudeDelta: Math.min(60, current.longitudeDelta * 1.8) }))}><MaterialCommunityIcons name="minus" size={25} color="#FFFFFF" /></SoftPressable>
          </View>
          {locationPermission === false && <View style={styles.locationNotice}><Text style={styles.locationNoticeText}>Ative a localização precisa para centrar o mapa em você e ordenar os pings próximos.</Text><SoftPressable style={styles.noticeButton} onPress={requestPreciseLocation}><Text style={styles.noticeButtonText}>Permitir</Text></SoftPressable></View>}
          {refreshing && <View style={styles.refreshBadge}><ActivityIndicator color="#292A28" size="small" /><Text style={styles.muted}>Atualizando mapa</Text></View>}
          {mapError && <View style={styles.mapErrorCard}><MaterialCommunityIcons name={mapError.partial ? 'alert-circle-outline' : 'cloud-alert-outline'} size={21} color="#292A28" /><View style={styles.mapErrorCopy}><Text style={styles.mapErrorTitle}>{mapError.partial ? 'Atualização parcial' : 'Mapa desatualizado'}</Text><Text style={styles.mapErrorText}>{mapError.message}</Text></View><SoftPressable accessibilityRole="button" accessibilityLabel="Tentar atualizar o mapa" onPress={() => refreshPings()} style={styles.mapRetryButton}><Text style={styles.mapRetryText}>Tentar</Text></SoftPressable></View>}
          {areaMode && <View style={styles.mapInstruction}><Text style={styles.mapInstructionText}>{`Toque no mapa para desenhar a área (${areaPoints.length} pontos)`}</Text><SoftPressable style={styles.smallAction} onPress={() => { setAreaMode(false); setCreateOpen(true) }}><Text style={styles.smallActionText}>Concluir</Text></SoftPressable></View>}
          {areaMode && <View style={styles.areaControls}><SoftPressable style={styles.smallAction} onPress={() => setAreaPoints((points) => points.slice(0, -1))}><Text style={styles.smallActionText}>Desfazer ponto</Text></SoftPressable><SoftPressable style={styles.smallAction} onPress={() => { setAreaMode(false); setCreateOpen(true) }}><Text style={styles.smallActionText}>Finalizar desenho</Text></SoftPressable></View>}
        </View>}
        {tab === 'nearby' && <PingList title="Pings por perto" subtitle={myLocation ? 'Ordenados a partir da sua localização atual' : 'Ordenados a partir do centro do mapa'} data={nearbyPings} empty="Não há pings ativos por perto." onSelect={openPing} onRefresh={refreshPings} />}
        {tab === 'history' && <HistoryScreen data={expiredPings} showOnMap={showHistoryOnMap} setShowOnMap={setShowHistoryOnMap} onBack={() => setTab('map')} onSelect={(ping) => { setTab('map'); openPing(ping) }} />}
        {tab === 'profile' && <ProfileScreen name={profileName} email={session.user.email ?? ''} authored={authoredCount} active={activeAuthoredPingCount} verified={verifiedPingCount} communityVotes={communityVoteCount} reputation={reputation} profilePings={profilePings} reputationEvents={reputationEvents} todayReputationGain={todayReputationGain} achievements={achievements} onBack={() => setTab('map')} onSignOut={async () => { await supabase?.auth.signOut() }} />}
      </View>
      <BottomNavigation active={tab} onChange={setTab} onCreate={startCreate} creating={locating} />
      <Modal visible={createOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setCreateOpen(false)}>
        <SafeAreaView style={[styles.modalPage, { backgroundColor: '#F4F1E9' }]}><View style={styles.modalHeader}><View><Image source={require('./assets/pingae-mark.png')} style={styles.formLogo} resizeMode="contain" /><Text style={styles.eyebrow}>NOVO PING · NO LOCAL ONDE VOCÊ ESTÁ</Text><Text style={[styles.modalTitle, { color: '#191A17' }]}>O que aconteceu?</Text></View><SoftPressable style={styles.closeButton} accessibilityLabel="Fechar" onPress={() => setCreateOpen(false)} android_ripple={{ color: '#D8D1C5', borderless: true }}><MaterialCommunityIcons name="close" size={23} color="#FFFFFF" /></SoftPressable></View>
          {createFailure && <View style={styles.createFailure}><View style={styles.failureHeading}><MaterialCommunityIcons name="alert-circle-outline" size={21} color="#A13F35" /><Text style={styles.failureTitle}>Não foi possível publicar</Text><SoftPressable accessibilityRole="button" accessibilityLabel="Fechar aviso" onPress={() => setCreateFailure(null)} style={styles.detailCloseButton}><MaterialCommunityIcons name="close" size={18} color="#FFFFFF" /></SoftPressable></View><Text style={styles.failureText}>{createFailure.message}</Text><SoftPressable onPress={() => setShowCreateDiagnostic((value) => !value)} style={styles.diagnosticButton}><Text style={styles.diagnosticButtonText}>{showCreateDiagnostic ? 'Ocultar detalhes' : 'Ver detalhes para suporte'}</Text></SoftPressable>{showCreateDiagnostic && <Text selectable style={styles.failureDetails}>{createFailure.diagnostic}</Text>}</View>}
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Tipo de ocorrência</Text><View style={styles.occurrenceList}>{occurrenceChoices.map((item) => <SoftPressable key={item.id} onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setFormCategory(item.category); setFormType(item.id); setCreateFailure(null) }} style={[styles.occurrenceChoice, formType === item.id && styles.occurrenceSelected]}><View style={{ flex: 1 }}><Text style={[styles.occurrenceText, formType === item.id && styles.occurrenceTextSelected]}>{item.label}</Text><Text style={[styles.occurrenceCategory, formType === item.id && styles.occurrenceCategorySelected]}>{categoryLabel(item.category)}</Text></View><MaterialCommunityIcons name={formType === item.id ? 'radiobox-marked' : 'radiobox-blank'} size={20} color={formType === item.id ? '#FFFFFF' : '#777777'} /></SoftPressable>)}</View>{formType === 'custom_other' && <TextInput value={customIncidentLabel} onChangeText={setCustomIncidentLabel} maxLength={80} placeholder="Escreva o tipo de ocorrência" placeholderTextColor="#999999" style={[styles.input, { marginTop: 8 }]} />}
            <Text style={styles.fieldLabel}>Observação <Text style={styles.optional}>(opcional)</Text></Text><TextInput value={formDescription} onChangeText={setFormDescription} multiline maxLength={2000} placeholder="Conte algo que ajude a comunidade" placeholderTextColor="#999999" style={[styles.input, styles.descriptionInput]} />
            <Text style={styles.fieldLabel}>Sua localização agora</Text><View style={styles.locationCard}><View style={styles.gpsIcon}><MaterialCommunityIcons name="crosshairs-gps" size={19} color="#292A28" /></View><View style={styles.locationTextWrap}><Text style={styles.locationLabel}>Ponto detectado pelo GPS</Text><Text style={styles.locationCoords}>{formCoords ? `${formCoords.latitude.toFixed(5)}, ${formCoords.longitude.toFixed(5)}` : 'Obtendo posição precisa…'}</Text><Text style={styles.locationAccuracy}>{formCoords?.accuracy ? `Precisão estimada: ±${Math.round(formCoords.accuracy)} m` : 'Posição usada ao publicar'}</Text></View><SoftPressable accessibilityLabel="Atualizar posição do GPS" style={styles.locationRefresh} onPress={async () => { try { const current = await getPreciseCoordinates(); if (current) { setFormCoords(current); setMyLocation(current); setRegion({ ...current, latitudeDelta: 0.025, longitudeDelta: 0.025 }) } } catch { Alert.alert('Localização indisponível', 'Confira o GPS e tente novamente.') } }}><MaterialCommunityIcons name="refresh" size={20} color="#FFFFFF" /></SoftPressable></View>
            {formCategory === 'area' && <View style={styles.areaFormCard}><View style={{ flex: 1 }}><Text style={styles.areaFormTitle}>Ocorrência em uma área</Text><Text style={styles.areaFormHint}>Desenhe o contorno perto de você. O mapa abre na sua posição.</Text></View><SoftPressable style={styles.areaDrawButton} onPress={() => { setCreateOpen(false); setTab('map'); setAreaMode(true) }} android_ripple={{ color: '#DDD8CF' }}><MaterialCommunityIcons name="vector-polyline" size={18} color="#FFFFFF" /><Text style={styles.areaDrawText}>{areaPoints.length >= 3 ? 'Editar contorno' : 'Desenhar'}</Text></SoftPressable></View>}
            <Text style={styles.fieldLabel}>Cor do ping</Text><View style={styles.colorRow}>{colors.map((color) => <SoftPressable key={color} accessibilityLabel={`Cor ${color}`} onPress={() => setFormColor(color)} style={[styles.colorDot, { backgroundColor: color }, formColor === color && styles.colorDotSelected]} />)}</View>
            <Text style={styles.formHint}>Ao publicar, sua coordenada aparece como local do acontecimento no ping. Ela não vira endereço no seu perfil.</Text>
          </ScrollView>
          <View style={[styles.createFooter, { backgroundColor: '#F4F1E9' }]}><SoftPressable disabled={loading || !formCoords} onPress={submitPing} android_ripple={{ color: '#454641' }} style={[styles.primaryButton, (loading || !formCoords) && styles.disabledButton]}>{loading ? <ActivityIndicator color="#FFFDF7" /> : <><MaterialCommunityIcons name="send" size={19} color="#FFFFFF" /><Text style={styles.primaryButtonText}>Publicar ping</Text></>}</SoftPressable></View>
        </SafeAreaView>
      </Modal>
      <Modal visible={Boolean(selected)} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <View style={styles.sheetBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setSelected(null)} /><View style={[styles.detailSheet, { backgroundColor: '#171722' }]}><View style={styles.sheetHandle} /><ScrollView keyboardShouldPersistTaps="handled">
          {selected && <><View style={styles.detailTop}><View style={[styles.detailIcon, { backgroundColor: `${selected.color}20` }]}><MaterialCommunityIcons name="map-marker-alert-outline" size={23} color={selected.color} /></View><View style={styles.detailHeading}><Text style={[styles.eyebrow, detailStyles.eyebrow]}>{categoryLabel(selected.category)} · {selected.incident_label}</Text><Text style={[styles.detailTitle, { color: '#FFFFFF' }]}>{selected.incident_label}</Text></View><SoftPressable onPress={() => setSelected(null)} accessibilityLabel="Fechar ping" style={[styles.detailCloseButton, detailStyles.closeButton]}><MaterialCommunityIcons name="close" size={23} color="#FFFFFF" /></SoftPressable></View>
            {!!selected.description && <Text style={[styles.detailDescription, detailStyles.body]}>{selected.description}</Text>}
            <View style={[styles.statusCard, detailStyles.statusCard]}><View style={styles.statusHeader}><Text style={[styles.fieldLabel, detailStyles.fieldLabel]}>Validação da comunidade</Text><StatusBadge accent label={selected.status === 'verified' ? 'Confirmado' : selected.category !== 'dangerous_place' && selected.expires_at !== null && new Date(selected.expires_at).getTime() <= Date.now() ? 'Histórico' : 'Em análise'} live={selected.status !== 'verified' && (selected.category === 'dangerous_place' || selected.expires_at === null || new Date(selected.expires_at).getTime() > Date.now())} /></View><Text style={[styles.statusHint, detailStyles.body]}>Novos relatos e avaliações de contas diferentes ajudam a definir o status. Um voto sozinho não comprova o acontecimento.{selected.category === 'dangerous_place' ? ' Este ping não expira automaticamente; novos relatos e confirmações mantêm a informação atualizada.' : ''}</Text></View>
            {selected.category === 'dangerous_place' && Date.now() - new Date(selected.last_reported_at).getTime() >= 7 * 24 * 60 * 60 * 1000 && <SoftPressable accessibilityRole="button" disabled={confirmingSelected} onPress={confirmSelectedStillExists} style={[styles.primaryButton, { marginTop: 10 }]}><MaterialCommunityIcons name="check-circle-outline" size={19} color="#FFFFFF" /><Text style={styles.primaryButtonText}>{confirmingSelected ? 'Registrando...' : 'Confirmar que ainda existe'}</Text></SoftPressable>}
            {isAdmin && <SoftPressable accessibilityRole="button" onPress={deleteSelectedPing} style={[styles.primaryButton, { marginTop: 14, backgroundColor: '#8F352E' }]}><MaterialCommunityIcons name="delete-outline" size={19} color="#FFFFFF" /><Text style={styles.primaryButtonText}>Excluir ping (admin)</Text></SoftPressable>}
            <Text style={[styles.voteTitle, detailStyles.voteTitle]}>Você viu isso por aí?</Text><View style={styles.voteRow}><SoftPressable accessibilityRole="button" accessibilityState={{ selected: selected.myVote === 1 }} onPress={() => vote(selected, 1)} style={[styles.voteButton, styles.upVote, detailStyles.voteButton, selected.myVote === 1 && detailStyles.voteSelected]}><MaterialCommunityIcons name={selected.myVote === 1 ? 'thumb-up' : 'thumb-up-outline'} size={20} color="#FFFFFF" /><Text style={styles.voteButtonText}>Confirmar</Text><CountBadge value={selected.upvotes} /></SoftPressable><SoftPressable accessibilityRole="button" accessibilityState={{ selected: selected.myVote === -1 }} onPress={() => vote(selected, -1)} style={[styles.voteButton, styles.downVote, detailStyles.voteButton, selected.myVote === -1 && detailStyles.voteSelected]}><MaterialCommunityIcons name={selected.myVote === -1 ? 'thumb-down' : 'thumb-down-outline'} size={20} color="#FFFFFF" /><Text style={styles.voteButtonText}>Contestar</Text><CountBadge value={selected.downvotes} /></SoftPressable></View>
            <Text style={[styles.voteTitle, detailStyles.voteTitle]}>Conversa da comunidade</Text>{comments.map((comment) => <View key={comment.id} style={[styles.comment, detailStyles.comment]}><Text style={[styles.commentAuthor, detailStyles.commentAuthor]}>Comunidade · {new Date(comment.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</Text><Text style={[styles.commentBody, detailStyles.commentBody]}>{comment.body}</Text></View>)}
            <View style={styles.commentForm}><TextInput value={commentText} onChangeText={setCommentText} maxLength={1500} placeholder="Escreva uma informação útil" placeholderTextColor="#999999" style={[styles.commentInput, detailStyles.commentInput]} /><SoftPressable accessibilityRole="button" accessibilityLabel="Enviar comentário" onPress={sendComment} style={[styles.sendButton, detailStyles.sendButton]}><MaterialCommunityIcons name="send" size={19} color="#FFFFFF" /></SoftPressable></View>
          </>}
        </ScrollView></View></View>
      </Modal>
      <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
        <View style={filterStyles.backdrop}><Pressable style={StyleSheet.absoluteFill} onPress={() => setFilterOpen(false)} /><View style={filterStyles.sheet}><View style={filterStyles.handle} /><View style={filterStyles.sheetHeading}><View><Text style={filterStyles.sheetTitle}>Filtrar pings</Text><Text style={filterStyles.sheetSubtitle}>Escolha uma categoria para ver no mapa</Text></View><SoftPressable accessibilityLabel="Fechar filtros" onPress={() => setFilterOpen(false)} style={filterStyles.closeButton}><MaterialCommunityIcons name="close" size={20} color="#FFFFFF" /></SoftPressable></View><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={filterStyles.options}>
          {[{ id: 'all', label: 'Todas as categorias' }, ...categories].map((item) => { const active = mapFilter === item.id; return <SoftPressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => { LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setMapFilter(item.id); setFilterOpen(false) }} style={[filterStyles.option, active && filterStyles.optionActive]}><View style={[filterStyles.optionIcon, active && filterStyles.optionIconActive]}><MaterialCommunityIcons name={item.id === 'all' ? 'map-marker-multiple-outline' : item.id === 'traffic' ? 'traffic-light' : item.id === 'services' ? 'wrench-outline' : item.id === 'safety' ? 'shield-alert-outline' : item.id === 'community' ? 'account-group-outline' : item.id === 'dangerous_place' ? 'alert-outline' : 'vector-polygon'} size={20} color={active ? '#FF6B9A' : '#A5A5B5'} /></View><Text style={[filterStyles.optionText, active && filterStyles.optionTextActive]}>{item.label}</Text><MaterialCommunityIcons name={active ? 'check-circle' : 'circle-outline'} size={21} color={active ? '#E81755' : '#666675'} /></SoftPressable> })}
        </ScrollView></View></View>
      </Modal>
      <ToastStack messages={toasts} onDismiss={dismissToast} />
    </SafeAreaView>
  )
}

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>
}

function distanceKm(a: Coords, b: Coords) {
  const radians = (value: number) => value * Math.PI / 180
  const dLat = radians(a.latitude - b.latitude), dLon = radians(a.longitude - b.longitude)
  const val = Math.sin(dLat / 2) ** 2 + Math.cos(radians(b.latitude)) * Math.cos(radians(a.latitude)) * Math.sin(dLon / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(val), Math.sqrt(1 - val))
}

function polygonCoords(area: Ping['area_geometry']): Coords[] {
  return area?.coordinates?.[0]?.map(([longitude, latitude]) => ({ latitude, longitude })) ?? []
}

function pointsOrCenter(points: Coords[], latest: Coords) {
  return points.length ? points[0] : latest
}

function areaCenter(points: Coords[]): Coords {
  return { latitude: points.reduce((sum, point) => sum + point.latitude, 0) / points.length, longitude: points.reduce((sum, point) => sum + point.longitude, 0) / points.length }
}

function LoadingScreen() {
  return <SafeAreaView style={styles.loading}><ActivityIndicator size="large" color="#292A28" /><Text style={styles.muted}>Abrindo o PingAE…</Text></SafeAreaView>
}

function SoftPressable(props: Omit<ComponentProps<typeof Pressable>, 'style'> & { style?: StyleProp<ViewStyle> }) {
  const scale = useRef(new Animated.Value(1)).current
  return <AnimatedPressable {...props}
    onPressIn={(event) => {
      Animated.spring(scale, { toValue: 0.95, useNativeDriver: true, speed: 32, bounciness: 3 }).start()
      props.onPressIn?.(event)
    }}
    onPressOut={(event) => {
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 24, bounciness: 5 }).start()
      props.onPressOut?.(event)
    }}
    style={[props.style, { transform: [{ scale }] }]} />
}

function AuthScreen(props: { mode: 'login' | 'signup'; setMode: (mode: 'login' | 'signup') => void; email: string; setEmail: (value: string) => void; password: string; setPassword: (value: string) => void; displayName: string; setDisplayName: (value: string) => void; busy: boolean; submit: () => void; configured: boolean }) {
  const [showPassword, setShowPassword] = useState(false)
  return <SafeAreaView style={styles.authPage}><KeyboardAvoidingView style={styles.authKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={Platform.OS === 'ios' ? 12 : 0}><ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}><View style={styles.authBrand}><Image source={require('./assets/pingae-mark.png')} style={styles.authLogo} resizeMode="contain" /><Text style={styles.authTag}>SUA CIDADE, EM TEMPO REAL</Text></View><Text style={styles.authTitle}>{props.mode === 'login' ? 'Entre na sua conta' : 'Crie sua conta'}</Text><Text style={styles.authSubtitle}>Veja o mapa, compartilhe um ping e ajude sua comunidade.</Text>
    {!props.configured && <View style={styles.configNotice}><Text style={styles.configNoticeText}>Configure mobile/.env com a URL e a chave publicável do Supabase antes de entrar.</Text></View>}
    {props.mode === 'signup' && <><Text style={styles.fieldLabel}>Como quer aparecer?</Text><TextInput value={props.displayName} onChangeText={props.setDisplayName} placeholder="Seu nome" placeholderTextColor="#999999" style={styles.input} /></>}
    <Text style={styles.fieldLabel}>E-mail</Text><TextInput value={props.email} onChangeText={props.setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="voce@email.com" placeholderTextColor="#999999" style={styles.input} />
    <Text style={styles.fieldLabel}>Senha</Text><View style={styles.passwordField}><TextInput value={props.password} onChangeText={props.setPassword} secureTextEntry={!showPassword} autoComplete={props.mode === 'login' ? 'current-password' : 'new-password'} placeholder="Sua senha" placeholderTextColor="#999999" style={styles.passwordInput} /><SoftPressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'} onPress={() => setShowPassword((visible) => !visible)} style={styles.passwordToggle} hitSlop={8}><MaterialCommunityIcons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={21} color="#FFFFFF" /></SoftPressable></View>
    <SoftPressable accessibilityRole="button" disabled={props.busy} onPress={props.submit} style={[styles.authSubmitButton, props.busy && styles.disabledButton]}>{props.busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>{props.mode === 'login' ? 'Entrar com e-mail' : 'Criar conta'}</Text>}</SoftPressable>
    <SoftPressable style={styles.authSwitch} onPress={() => props.setMode(props.mode === 'login' ? 'signup' : 'login')}><Text style={styles.authSwitchText}>{props.mode === 'login' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}</Text></SoftPressable>
    <View style={styles.privacyNote}><MaterialCommunityIcons name="shield-check-outline" size={18} color="#292A28" /><Text style={styles.privacyText}>Ao publicar um ping, sua posição atual marca o acontecimento no mapa. Ela não aparece como endereço no seu perfil.</Text></View>
  </ScrollView></KeyboardAvoidingView></SafeAreaView>
}

function BottomNavigation(props: { active: Tab; onChange: (tab: Tab) => void; onCreate: () => void; creating: boolean }) {
  const items: { key: Tab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
    { key: 'map', label: 'Mapa', icon: 'map-outline' },
    { key: 'nearby', label: 'Por perto', icon: 'account-group-outline' },
    { key: 'history', label: 'Histórico', icon: 'chart-box-outline' },
    { key: 'profile', label: 'Perfil', icon: 'cog-outline' },
  ]
  const selectTab = (next: Tab) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut)
    props.onChange(next)
  }
  return <View style={styles.navBar}><View style={styles.navSide}>{items.slice(0, 2).map((item) => <NavItem key={item.key} item={item} active={props.active === item.key} onPress={() => selectTab(item.key)} />)}</View><SoftPressable accessibilityRole="button" accessibilityLabel="Criar um ping no local onde estou" accessibilityState={{ disabled: props.creating }} disabled={props.creating} style={styles.createAction} onPress={props.onCreate}>{props.creating ? <ActivityIndicator color="#FFFFFF" size="small" /> : <MaterialCommunityIcons name="plus" size={31} color="#FFFFFF" />}</SoftPressable><View style={styles.navSide}>{items.slice(2).map((item) => <NavItem key={item.key} item={item} active={props.active === item.key} onPress={() => selectTab(item.key)} />)}</View></View>
}

function NavItem(props: { item: { key: Tab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }; active: boolean; onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!props.active) return
    Animated.sequence([Animated.spring(scale, { toValue: 1.12, useNativeDriver: true, speed: 28, bounciness: 6 }), Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 28, bounciness: 5 })]).start()
  }, [props.active, scale])
  return <SoftPressable accessibilityRole="tab" accessibilityState={{ selected: props.active }} onPress={props.onPress} style={[styles.navItem, props.active && styles.navItemActive]}><Animated.View style={[styles.navIconWrap, props.active && styles.navIconActive, { transform: [{ scale }] }]}><MaterialCommunityIcons name={props.item.icon} size={23} color={props.active ? '#FF6B9A' : '#9292A3'} /></Animated.View><Text style={[styles.navLabel, props.active && styles.navLabelActive]}>{props.item.label}</Text></SoftPressable>
}

function StatusBadge({ label, live, accent = false }: { label: string; live: boolean; accent?: boolean }) {
  const pulse = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!live) { pulse.setValue(1); return }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.55, duration: 650, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
    ]))
    animation.start()
    return () => animation.stop()
  }, [live, pulse])
  return <View style={[styles.statusBadge, accent && detailStyles.statusBadge]}><Animated.View style={[styles.statusBadgeDot, { opacity: pulse }]} /><Text style={styles.statusBadgeText}>{label}</Text></View>
}

function CountBadge({ value }: { value: number }) {
  const scale = useRef(new Animated.Value(1)).current
  const previous = useRef(value)
  useEffect(() => {
    if (previous.current === value) return
    previous.current = value
    scale.setValue(0.8)
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 26, bounciness: 7 }).start()
  }, [scale, value])
  return <Animated.View style={[styles.voteCountBadge, { transform: [{ scale }] }]}><Text style={styles.voteCountText}>{value}</Text></Animated.View>
}

function ToastStack({ messages, onDismiss }: { messages: ToastMessage[]; onDismiss: (id: number) => void }) {
  if (!messages.length) return null
  return <View pointerEvents="box-none" style={toastStyles.toastStack}>{messages.slice(0, 3).map((message, index) => <ToastCard key={message.id} message={message} index={index} onDismiss={onDismiss} />)}</View>
}

function ToastCard({ message, index, onDismiss }: { message: ToastMessage; index: number; onDismiss: (id: number) => void }) {
  const progress = useRef(new Animated.Value(0)).current
  const fill = useRef(new Animated.Value(0)).current
  const [trackWidth, setTrackWidth] = useState(0)
  useEffect(() => {
    Animated.spring(progress, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 4 }).start()
    Animated.timing(fill, { toValue: 1, duration: 4200, useNativeDriver: false }).start()
    const timeout = setTimeout(() => {
      Animated.timing(progress, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => { if (finished) onDismiss(message.id) })
    }, 4200)
    return () => { clearTimeout(timeout); fill.stopAnimation() }
  }, [message.id, onDismiss, progress, fill])
  const stackOffset = index * 10
  return <Animated.View pointerEvents={index === 0 ? 'auto' : 'none'} style={[styles.toast, { zIndex: 3 - index, opacity: index === 0 ? progress : 0.58, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-16 + stackOffset, stackOffset] }) }, { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1 - index * 0.035] }) }] }]}>
    <View style={styles.toastCheck}><MaterialCommunityIcons name="check" size={20} color="#FFFFFF" /></View><View style={styles.toastCopy}><Text style={styles.toastTitle}>{message.title}</Text><Text style={styles.toastBody}>{message.body}</Text></View><SoftPressable accessibilityRole="button" accessibilityLabel="Fechar notificação" onPress={() => onDismiss(message.id)} style={styles.toastClose}><MaterialCommunityIcons name="close" size={17} color="#FFFFFF" /></SoftPressable>
  <View pointerEvents="none" onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)} style={toastStyles.progressTrack}><Animated.View style={[toastStyles.progressFill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: [0, trackWidth] }) }]} /></View>
  </Animated.View>
}

function PingList(props: { title: string; subtitle: string; data: Ping[]; empty: string; onSelect: (ping: Ping) => void; onRefresh: () => void }) {
  return <SafeAreaView style={styles.listPage}><View style={styles.screenHeader}><View style={styles.listHeaderRow}><View style={{ flex: 1 }}><Text style={styles.eyebrow}>PINGAE · COMUNIDADE</Text><Text style={styles.screenTitle}>{props.title}</Text></View><SoftPressable accessibilityLabel="Atualizar pings" onPress={props.onRefresh} style={styles.locationButton}><MaterialCommunityIcons name="refresh" size={21} color="#FFFFFF" /></SoftPressable></View><Text style={styles.screenSubtitle}>{props.subtitle}</Text></View><ScrollView contentContainerStyle={styles.pingListContent}>{props.data.length ? props.data.map((ping) => <SoftPressable key={ping.id} style={styles.pingCard} onPress={() => props.onSelect(ping)}><View style={[styles.pingColor, { backgroundColor: ping.color }]} /><View style={styles.pingCardBody}><Text style={styles.pingCategory}>{categoryLabel(ping.category)} · {relativeTime(ping.last_reported_at)}</Text><Text style={styles.pingCardTitle}>{ping.incident_label}</Text>{ping.description ? <Text numberOfLines={2} style={styles.pingDescription}>{ping.description}</Text> : null}<Text style={styles.pingCoords}>{ping.latitude.toFixed(3)}, {ping.longitude.toFixed(3)}</Text></View><View style={styles.pingCounts}><Text style={styles.countUp}>↑ {ping.upvotes}</Text><Text style={styles.countDown}>↓ {ping.downvotes}</Text></View></SoftPressable>) : <Text style={styles.emptyText}>{props.empty}</Text>}</ScrollView></SafeAreaView>
}

function HistoryScreen(props: { data: Ping[]; showOnMap: boolean; setShowOnMap: (value: boolean) => void; onBack: () => void; onSelect: (ping: Ping) => void }) {
  return <SafeAreaView style={styles.listPage}><View style={styles.screenHeader}><View style={styles.pageTitleRow}><View><Text style={styles.eyebrow}>REGISTROS ENCERRADOS</Text><Text style={styles.screenTitle}>Histórico</Text></View><SoftPressable accessibilityRole="button" accessibilityLabel="Voltar ao mapa" onPress={props.onBack} style={styles.backToMapButton}><MaterialCommunityIcons name="arrow-left" size={22} color="#FFFFFF" /></SoftPressable></View><Text style={styles.screenSubtitle}>Pings que passaram do prazo continuam consultáveis.</Text><View style={styles.toggleRow}><View style={{ flex: 1 }}><Text style={styles.toggleTitle}>Mostrar no mapa</Text><Text style={styles.toggleSub}>Exibe também os pings antigos</Text></View><Switch value={props.showOnMap} onValueChange={props.setShowOnMap} trackColor={{ false: '#D9D3C7', true: '#969696' }} thumbColor={props.showOnMap ? '#292A28' : '#FFFDF7'} accessibilityLabel="Mostrar pings antigos no mapa" /></View></View><ScrollView contentContainerStyle={styles.pingListContent}>{props.data.length ? props.data.map((ping) => <SoftPressable key={ping.id} style={[styles.pingCard, styles.oldCard]} onPress={() => props.onSelect(ping)}><View style={[styles.pingColor, { backgroundColor: ping.color, opacity: 0.45 }]} /><View style={styles.pingCardBody}><Text style={styles.pingCategory}>{categoryLabel(ping.category)} · expirado</Text><Text style={styles.pingCardTitle}>{ping.incident_label}</Text><Text style={styles.pingCoords}>{ping.latitude.toFixed(3)}, {ping.longitude.toFixed(3)}</Text></View></SoftPressable>) : <Text style={styles.emptyText}>Ainda não há pings no histórico.</Text>}</ScrollView></SafeAreaView>
}

function ProfileScreen(props: { name: string; email: string; authored: number; active: number; verified: number; communityVotes: number; reputation: number; profilePings: { created_at: string; status: string; confirmations: number }[]; reputationEvents: { reason: string; delta: number; created_at: string }[]; todayReputationGain: number | null; achievements: { title: string; description: string; earned: boolean; progress: number; target: number }[]; onBack: () => void; onSignOut: () => void }) {
  const xp = Math.max(0, Math.round(props.reputation)) + props.authored * 10 + props.verified * 15 + props.communityVotes * 5
  const level = Math.floor(xp / 100) + 1
  const currentLevelXp = xp % 100
  const rank = level >= 20 ? 'Liderança comunitária' : level >= 10 ? 'Referência local' : level >= 5 ? 'Agente comunitário' : level >= 2 ? 'Colaborador' : 'Observador'
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const todayPings = props.profilePings.filter((ping) => new Date(ping.created_at).getTime() >= today.getTime()).length
  const progress = currentLevelXp / 100
  const xpFill = useRef(new Animated.Value(0)).current
  useEffect(() => { Animated.spring(xpFill, { toValue: progress, useNativeDriver: false, speed: 18, bounciness: 3 }).start() }, [progress, xpFill])
  const missions = [
    { id: 'ping-today', title: 'Avise sua comunidade', description: 'Publique um PING hoje.', icon: 'map-marker-plus-outline' as const, value: Math.min(todayPings, 1), target: 1, reward: '+10 XP por PING publicado' },
    { id: 'reputation-today', title: 'Ganhe confiança', description: 'Conquiste 1 ponto de reputação hoje.', icon: 'shield-check-outline' as const, value: props.todayReputationGain === null ? 0 : Math.min(props.todayReputationGain, 1), target: 1, reward: '+1 XP por ponto de reputação' },
  ]
  return <SafeAreaView style={profileStyles.page}><ScrollView contentContainerStyle={profileStyles.content} showsVerticalScrollIndicator={false}>
    <View style={profileStyles.header}><View><Text style={profileStyles.kicker}>SUA JORNADA NO PING</Text><Text style={profileStyles.title}>Perfil</Text></View><SoftPressable accessibilityRole="button" accessibilityLabel="Voltar ao mapa" onPress={props.onBack} style={profileStyles.back}><MaterialCommunityIcons name="arrow-left" size={21} color="#FFFFFF" /></SoftPressable></View>
    <View style={profileStyles.identityCard}><View style={profileStyles.avatar}><Text style={profileStyles.avatarText}>{props.name.slice(0, 1).toLocaleUpperCase('pt-BR')}</Text></View><View style={profileStyles.identityCopy}><Text numberOfLines={1} style={profileStyles.name}>{props.name}</Text><Text numberOfLines={1} style={profileStyles.email}>{props.email}</Text><View style={profileStyles.rankPill}><MaterialCommunityIcons name="medal-outline" size={14} color="#FF6B9A" /><Text style={profileStyles.rankText}>{rank}</Text></View></View></View>
    <View style={profileStyles.levelCard}><View style={profileStyles.levelTop}><View><Text style={profileStyles.sectionKicker}>NÍVEL {level}</Text><Text style={profileStyles.levelTitle}>{rank}</Text></View><View style={profileStyles.xpPill}><MaterialCommunityIcons name="lightning-bolt" size={16} color="#FF6B9A" /><Text style={profileStyles.xpTotal}>{xp} XP</Text></View></View><View style={profileStyles.progressLabels}><Text style={profileStyles.progressLabel}>Progresso para o próximo nível</Text><Text style={profileStyles.progressValue}>{currentLevelXp} / 100 XP</Text></View><View style={profileStyles.progressTrack}><Animated.View style={[profileStyles.progressFill, { width: xpFill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} /></View><Text style={profileStyles.nextLevel}>Faltam {100 - currentLevelXp} XP para o nível {level + 1}</Text></View>
    <View style={profileStyles.statsGrid}>{[{ label: 'Reputação', value: String(Math.round(props.reputation)), icon: 'star-four-points' as const }, { label: 'PINGs publicados', value: String(props.authored), icon: 'map-marker-check-outline' as const }, { label: 'Ativos', value: String(props.active), icon: 'map-marker-radius-outline' as const }, { label: 'Votos na comunidade', value: String(props.communityVotes), icon: 'account-voice' as const }].map((item) => <View key={item.label} style={profileStyles.statCard}><MaterialCommunityIcons name={item.icon} size={18} color="#FF6B9A" /><Text style={profileStyles.statValue}>{item.value}</Text><Text numberOfLines={1} style={profileStyles.statLabel}>{item.label}</Text></View>)}</View>
    <View style={profileStyles.sectionHeader}><View><Text style={profileStyles.sectionTitle}>Missões de hoje</Text><Text style={profileStyles.sectionHint}>Pequenas ações que fortalecem seu bairro</Text></View><MaterialCommunityIcons name="calendar-check-outline" size={21} color="#FF6B9A" /></View>
    {missions.map((mission) => { const complete = mission.value >= mission.target; const missionProgress = mission.value / mission.target; return <View key={mission.id} style={profileStyles.missionCard}><View style={[profileStyles.missionIcon, complete && profileStyles.missionIconComplete]}><MaterialCommunityIcons name={complete ? 'check' : mission.icon} size={20} color={complete ? '#FFFFFF' : '#FF6B9A'} /></View><View style={profileStyles.missionCopy}><View style={profileStyles.missionTitleRow}><Text style={profileStyles.missionTitle}>{mission.title}</Text><Text style={profileStyles.missionCount}>{mission.value}/{mission.target}</Text></View><Text style={profileStyles.missionDescription}>{mission.description}</Text><View style={profileStyles.missionTrack}><View style={[profileStyles.missionFill, { width: `${Math.round(missionProgress * 100)}%`, backgroundColor: complete ? '#E81755' : '#8F2346' }]} /></View><Text style={profileStyles.missionReward}>{complete ? 'Concluída hoje · ' : 'Recompensa · '}{mission.reward}</Text></View></View> })}
    <View style={profileStyles.sectionHeader}><View><Text style={profileStyles.sectionTitle}>Conquistas</Text><Text style={profileStyles.sectionHint}>{props.achievements.filter((item) => item.earned).length} de {props.achievements.length} desbloqueadas</Text></View><MaterialCommunityIcons name="trophy-outline" size={22} color="#FF6B9A" /></View>
    {props.achievements.map((achievement) => { const achievementProgress = achievement.target ? Math.min(1, achievement.progress / achievement.target) : Number(achievement.earned); return <View key={achievement.title} style={[profileStyles.achievementCard, achievement.earned && profileStyles.achievementEarned]}><View style={[profileStyles.achievementIcon, achievement.earned && profileStyles.achievementIconEarned]}><MaterialCommunityIcons name={achievement.earned ? 'medal' : 'medal-outline'} size={21} color={achievement.earned ? '#FF6B9A' : '#737384'} /></View><View style={profileStyles.achievementCopy}><View style={profileStyles.missionTitleRow}><Text style={profileStyles.achievementTitle}>{achievement.title}</Text><Text style={profileStyles.achievementProgress}>{achievement.earned ? 'Desbloqueada' : `${achievement.progress}/${achievement.target}`}</Text></View><Text style={profileStyles.achievementDescription}>{achievement.description}</Text>{!achievement.earned && <View style={profileStyles.missionTrack}><View style={[profileStyles.missionFill, { width: `${Math.round(achievementProgress * 100)}%` }]} /></View>}</View></View> })}
    {props.reputationEvents.length > 0 && <><View style={profileStyles.sectionHeader}><View><Text style={profileStyles.sectionTitle}>Histórico de reputação</Text><Text style={profileStyles.sectionHint}>Atualizações registradas na sua conta</Text></View><MaterialCommunityIcons name="history" size={21} color="#FF6B9A" /></View>{props.reputationEvents.slice(0, 5).map((event, index) => <View key={`${event.created_at}-${index}`} style={profileStyles.historyRow}><View style={profileStyles.historyDot} /><View style={profileStyles.historyCopy}><Text style={profileStyles.historyReason}>{event.reason}</Text><Text style={profileStyles.historyDate}>{new Date(event.created_at).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })}</Text></View><Text style={[profileStyles.historyDelta, event.delta < 0 && profileStyles.historyNegative]}>{event.delta > 0 ? '+' : ''}{Number(event.delta).toFixed(0)}</Text></View>)}</>}
    <Text style={profileStyles.xpNote}>XP calculado com reputação, PINGs publicados e corroborados e votos na comunidade. Cada nível exige 100 XP.</Text>
    <View style={profileStyles.privacyCard}><MaterialCommunityIcons name="shield-lock-outline" size={18} color="#FF6B9A" /><Text style={profileStyles.privacyText}>SUA LOCALIZAÇÃO NUNCA vai aparecer no perfil.</Text></View>
    <SoftPressable accessibilityRole="button" onPress={props.onSignOut} style={profileStyles.signOut}><MaterialCommunityIcons name="logout" size={18} color="#FFFFFF" /><Text style={profileStyles.signOutText}>Sair da conta</Text></SoftPressable>
  </ScrollView></SafeAreaView>
}
function StatCard(props: { label: string; value: string }) {
  return <View style={styles.statCard}><Text style={styles.statValue}>{props.value}</Text><Text style={styles.statLabel}>{props.label}</Text></View>
}

function relativeTime(timestamp: string) {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 60000))
  if (mins < 1) return 'agora'
  if (mins < 60) return `há ${mins} min`
  if (mins < 1440) return `há ${Math.floor(mins / 60)} h`
  return `há ${Math.floor(mins / 1440)} d`
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#0D0D16' }, content: { flex: 1 }, mapWrap: { flex: 1, overflow: 'hidden', backgroundColor: '#0D0D16' },
  mapTop: { position: 'absolute', zIndex: 4, top: Platform.OS === 'android' ? 8 : 10, left: 14, right: 14, gap: 8 },
  mapHeaderRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9 }, mapLogo: { width: 90, height: 50 }, searchWrap: { flex: 1, height: 43, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', backgroundColor: 'rgba(23,23,34,0.96)', flexDirection: 'row', alignItems: 'center', gap: 8 }, mapSearchInput: { flex: 1, height: 43, color: '#FFFFFF', fontSize: 13 }, mapFilters: { gap: 7, paddingRight: 14 }, mapFilter: { minHeight: 35, paddingHorizontal: 13, borderRadius: 20, backgroundColor: 'rgba(23,23,34,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }, mapFilterSelected: { backgroundColor: '#E81755', borderColor: '#E81755' }, mapFilterText: { color: '#A5A5B5', fontSize: 12, fontWeight: '700' }, mapFilterTextSelected: { color: '#FFFFFF' },
  brand: { backgroundColor: 'transparent', padding: 0 }, formLogo: { width: 84, height: 49, marginBottom: 6 }, brandName: { fontSize: 20, fontWeight: '900', color: '#181916', letterSpacing: -0.8 }, brandSub: { fontSize: 10, color: '#737373', marginTop: 1 },
  locationButton: { height: 50, width: 50, borderRadius: 16, backgroundColor: '#E81755', alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#E81755', shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 3 } }, mapActionDock: { position: 'absolute', zIndex: 3, top: 128, right: 14, gap: 5, padding: 5, borderRadius: 16, backgroundColor: 'rgba(23,23,34,0.96)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', elevation: 8, shadowColor: '#000000', shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }, mapActionButton: { height: 42, width: 42, borderRadius: 13, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  locationNotice: { position: 'absolute', top: 82, left: 16, right: 16, borderRadius: 16, padding: 12, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 10, elevation: 3 }, locationNoticeText: { flex: 1, color: '#555555', fontSize: 13, lineHeight: 18 }, noticeButton: { backgroundColor: '#292A28', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 }, noticeButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  refreshBadge: { position: 'absolute', top: 76, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 }, mapErrorCard: { position: 'absolute', left: 14, right: 14, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 12, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D8D8D8', elevation: 5, shadowColor: '#171815', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }, mapErrorCopy: { flex: 1 }, mapErrorTitle: { color: '#171815', fontSize: 13, fontWeight: '900' }, mapErrorText: { color: '#555555', fontSize: 11, lineHeight: 15, marginTop: 2 }, mapRetryButton: { minHeight: 42, paddingHorizontal: 15, borderRadius: 13, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' }, mapRetryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' }, marker: { width: 38, height: 38, borderRadius: 15, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', shadowColor: '#1E201C', shadowOpacity: 0.24, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 4 }, markerText: { color: '#FFFDF7', fontSize: 17, fontWeight: '900' }, areaPoint: { width: 25, height: 25, borderRadius: 13, backgroundColor: '#292A28', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFDF7' }, areaPointText: { color: '#FFFDF7', fontSize: 12, fontWeight: '800' },
  mapInstruction: { position: 'absolute', top: 84, left: 16, right: 16, backgroundColor: '#292A28', borderRadius: 15, paddingVertical: 12, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, mapInstructionText: { color: '#FFFDF7', fontSize: 14, fontWeight: '600', flex: 1, paddingRight: 10 }, doneText: { color: '#FFFDF7', fontWeight: '800' }, areaControls: { position: 'absolute', top: 139, right: 16, gap: 8 }, smallAction: { minHeight: 43, backgroundColor: '#171815', paddingVertical: 10, paddingHorizontal: 15, borderRadius: 14, elevation: 4 }, smallActionText: { fontWeight: '800', color: '#FFFFFF', fontSize: 12 },
  navBar: { minHeight: 78, position: 'relative', overflow: 'visible', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 5, paddingTop: 4, paddingBottom: Platform.OS === 'ios' ? 4 : 7, backgroundColor: '#0D0D16', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' }, navSide: { flex: 1, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }, navItem: { flex: 0, width: 62, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 58, borderRadius: 17 }, navItemActive: { backgroundColor: 'transparent' }, navIconWrap: { minWidth: 45, height: 31, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, navIconActive: { backgroundColor: 'rgba(232,23,85,0.12)' }, navLabel: { color: '#9292A3', fontSize: 9, fontWeight: '600' }, navLabelActive: { color: '#FF6B9A', fontWeight: '800' }, createAction: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#E81755', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 0, marginHorizontal: 5, marginTop: 0, borderWidth: 2, borderColor: '#0D0D16', elevation: 12, zIndex: 5, shadowColor: '#E81755', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, transform: [{ translateY: -13 }] }, createActionLabel: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '900' },
  pageTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, backToMapButton: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center', elevation: 3, shadowColor: '#171815', shadowOpacity: 0.12, shadowRadius: 5, shadowOffset: { width: 0, height: 2 } },
  listPage: { flex: 1, backgroundColor: '#F4F4F4' }, screenHeader: { paddingHorizontal: 22, paddingTop: 20, paddingBottom: 16 }, listHeaderRow: { flexDirection: 'row', alignItems: 'center' }, eyebrow: { color: '#737373', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 }, screenTitle: { marginTop: 7, color: '#191A17', fontSize: 30, fontWeight: '900', letterSpacing: -1.2 }, screenSubtitle: { marginTop: 5, color: '#737373', fontSize: 14, lineHeight: 20 }, pingListContent: { paddingHorizontal: 16, paddingBottom: 20, gap: 10 }, pingCard: { backgroundColor: '#FFFFFF', borderRadius: 19, padding: 15, flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: '#E6E6E6' }, oldCard: { opacity: 0.8 }, pingColor: { width: 11, height: 42, borderRadius: 6 }, pingCardBody: { flex: 1 }, pingCategory: { color: '#737373', fontSize: 11, fontWeight: '700' }, pingCardTitle: { marginTop: 4, color: '#20211D', fontSize: 16, fontWeight: '800' }, pingDescription: { marginTop: 4, color: '#737373', fontSize: 13, lineHeight: 18 }, pingCoords: { marginTop: 7, color: '#969696', fontSize: 11 }, pingCounts: { alignItems: 'flex-end', gap: 5 }, countUp: { color: '#292A28', fontWeight: '800', fontSize: 13 }, countDown: { color: '#8A8A8A', fontWeight: '700', fontSize: 13 }, emptyText: { paddingVertical: 50, paddingHorizontal: 20, textAlign: 'center', color: '#737373', fontSize: 15, lineHeight: 22 },
  toggleRow: { backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, marginTop: 15, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E6E6E6' }, toggleTitle: { color: '#282923', fontWeight: '800', fontSize: 14 }, toggleSub: { color: '#737373', fontSize: 12, marginTop: 3 }, profileCard: { marginHorizontal: 18, backgroundColor: '#FFFFFF', borderRadius: 22, alignItems: 'center', padding: 22, borderWidth: 1, borderColor: '#E6E6E6' }, avatar: { width: 68, height: 68, borderRadius: 25, backgroundColor: '#E9E9E9', alignItems: 'center', justifyContent: 'center' }, avatarText: { color: '#292A28', fontWeight: '900', fontSize: 28 }, profileName: { marginTop: 12, fontSize: 20, color: '#20211D', fontWeight: '900' }, profileEmail: { marginTop: 4, fontSize: 13, color: '#737373' }, statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 18, marginTop: 14 }, statCard: { width: '48%', flexGrow: 1, minHeight: 82, borderRadius: 17, backgroundColor: '#FFFFFF', padding: 14, borderWidth: 1, borderColor: '#E6E6E6', justifyContent: 'center' }, statValue: { color: '#20211D', fontWeight: '900', fontSize: 18 }, statLabel: { color: '#737373', fontSize: 12, marginTop: 4 }, achievementCard: { marginHorizontal: 18, marginTop: 8, borderRadius: 15, borderWidth: 1, borderColor: '#E6E6E6', backgroundColor: '#FFFFFF', padding: 13, flexDirection: 'row', gap: 10, alignItems: 'center' }, achievementTitle: { fontSize: 13, fontWeight: '900', color: '#292A28' }, achievementText: { marginTop: 3, fontSize: 11, lineHeight: 16, color: '#737373' }, privacyCard: { margin: 18, flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 16, backgroundColor: '#E9E9E9' }, privacyText: { color: '#5E5E5E', fontSize: 12, lineHeight: 17, flex: 1 }, signOutButton: { marginHorizontal: 18, marginTop: 3, minHeight: 54, borderRadius: 16, borderWidth: 1, borderColor: '#171815', backgroundColor: '#171815', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, signOutText: { color: '#FFFFFF', fontWeight: '800' },
  createFailure: { marginHorizontal: 18, marginBottom: 4, padding: 13, backgroundColor: '#FFF0ED', borderColor: '#E9C5BE', borderWidth: 1, borderRadius: 16, gap: 7 }, failureHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 }, failureTitle: { flex: 1, color: '#8F352E', fontSize: 14, fontWeight: '900' }, failureText: { color: '#623B36', fontSize: 13, lineHeight: 19 }, diagnosticButton: { alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#171815' }, diagnosticButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' }, failureDetails: { padding: 10, borderRadius: 10, backgroundColor: '#F8E4DF', color: '#5A3430', fontSize: 11, lineHeight: 16 },
  modalPage: { flex: 1, backgroundColor: '#F4F4F4' }, modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 14 }, modalTitle: { marginTop: 5, fontSize: 26, fontWeight: '900', letterSpacing: -0.7, color: '#191A17' }, closeButton: { width: 42, height: 42, borderRadius: 15, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, formContent: { paddingHorizontal: 20, paddingBottom: 20 }, fieldLabel: { marginTop: 15, marginBottom: 8, color: '#454545', fontSize: 13, fontWeight: '800' }, optional: { color: '#888888', fontWeight: '500' }, chips: { gap: 7, paddingVertical: 2 }, chip: { minHeight: 42, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#292A28', overflow: 'hidden' }, chipActive: { backgroundColor: '#292A28', borderColor: '#292A28' }, chipText: { color: '#545454', fontWeight: '700', fontSize: 12 }, chipTextActive: { color: '#FFFDF7' }, occurrenceList: { gap: 7 }, occurrenceChoice: { minHeight: 45, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: '#E6E6E6', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden' }, occurrenceSelected: { borderColor: '#171815', backgroundColor: '#171815' }, occurrenceText: { color: '#4B4A43', fontSize: 13, fontWeight: '600' }, occurrenceTextSelected: { color: '#FFFFFF', fontWeight: '800' }, occurrenceCategory: { color: '#818181', fontSize: 10, fontWeight: '600', marginTop: 3 }, occurrenceCategorySelected: { color: '#D8D8D8' }, input: { minHeight: 50, borderWidth: 1, borderColor: '#DCDCDC', borderRadius: 14, backgroundColor: '#FFFFFF', color: '#20211D', paddingHorizontal: 14, fontSize: 15 }, passwordField: { minHeight: 52, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#DCDCDC', borderRadius: 14, backgroundColor: '#FFFFFF', paddingRight: 5 }, passwordInput: { flex: 1, minHeight: 50, paddingHorizontal: 14, color: '#20211D', fontSize: 15 }, passwordToggle: { width: 43, height: 43, borderRadius: 12, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' }, descriptionInput: { minHeight: 100, textAlignVertical: 'top', paddingTop: 13 }, locationCard: { minHeight: 74, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, backgroundColor: '#E9E9E9', flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#D9D9D9' }, gpsIcon: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#DCE8DB', alignItems: 'center', justifyContent: 'center' }, locationTextWrap: { flex: 1 }, locationLabel: { color: '#454545', fontSize: 11, fontWeight: '800' }, locationCoords: { color: '#545454', fontSize: 12, fontWeight: '700', marginTop: 3 }, locationAccuracy: { color: '#747474', fontSize: 10, marginTop: 2 }, locationRefresh: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 3 }, areaFormCard: { marginTop: 12, padding: 13, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6E6E6', flexDirection: 'row', alignItems: 'center', gap: 8 }, areaFormTitle: { color: '#292A28', fontSize: 13, fontWeight: '800' }, areaFormHint: { color: '#737373', fontSize: 11, lineHeight: 15, marginTop: 4 }, areaDrawButton: { minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: '#171815', flexDirection: 'row', alignItems: 'center', gap: 5, overflow: 'hidden' }, areaDrawText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' }, formActions: { gap: 8 }, secondaryButton: { minHeight: 45, borderRadius: 13, backgroundColor: '#E9E9E9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, secondaryButtonText: { color: '#292A28', fontWeight: '800', fontSize: 13 }, colorRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }, colorDot: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: '#F4F4F4' }, colorDotSelected: { borderColor: '#171815', transform: [{ scale: 1.15 }] }, createFooter: { paddingHorizontal: 20, paddingTop: 9, paddingBottom: 8, backgroundColor: '#F4F4F4', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E5E5E5' }, primaryButton: { minHeight: 54, marginTop: 0, borderRadius: 17, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, overflow: 'hidden', shadowColor: '#171815', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 }, authSubmitButton: { minHeight: 56, width: '100%', marginTop: 19, borderRadius: 16, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 4, shadowColor: '#171815', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }, buttonPressed: { transform: [{ scale: 0.985 }], opacity: 0.92 }, disabledButton: { opacity: 0.55 }, primaryButtonText: { color: '#FFFDF7', fontSize: 15, fontWeight: '900' }, formHint: { textAlign: 'center', marginTop: 12, color: '#737373', fontSize: 11, lineHeight: 16 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(24,25,21,0.24)' }, detailSheet: { maxHeight: '88%', minHeight: '45%', backgroundColor: '#F4F4F4', borderTopLeftRadius: 25, borderTopRightRadius: 25, paddingHorizontal: 18, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 18 : 12 }, sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 4, backgroundColor: '#D0D0D0', marginBottom: 16 }, detailTop: { flexDirection: 'row', alignItems: 'center', gap: 11 }, detailIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, detailHeading: { flex: 1 }, detailCloseButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' }, detailTitle: { marginTop: 3, color: '#20211D', fontSize: 19, fontWeight: '900' }, detailDescription: { marginTop: 12, color: '#696969', fontSize: 14, lineHeight: 21 }, statusCard: { marginTop: 15, padding: 14, borderRadius: 16, backgroundColor: '#EEEEEE', borderWidth: 1, borderColor: '#E2E2E2' }, statusHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, statusBadge: { minHeight: 31, paddingHorizontal: 11, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: '#171815' }, statusBadgeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF' }, statusBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' }, statusHint: { color: '#696969', fontSize: 12, lineHeight: 18, marginTop: 6 }, voteTitle: { marginTop: 18, marginBottom: 8, color: '#292A28', fontSize: 15, fontWeight: '900' }, voteRow: { flexDirection: 'row', gap: 8 }, voteButton: { flex: 1, minHeight: 58, paddingHorizontal: 8, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, backgroundColor: '#171815', borderColor: '#171815', elevation: 4, shadowColor: '#171815', shadowOpacity: 0.18, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } }, upVote: { backgroundColor: '#171815', borderColor: '#171815' }, downVote: { backgroundColor: '#171815', borderColor: '#171815' }, voteSelected: { backgroundColor: '#303030', borderColor: '#FFFFFF', borderWidth: 2 }, downVoteSelected: { backgroundColor: '#303030', borderColor: '#FFFFFF', borderWidth: 2 }, voteButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' }, voteCountBadge: { minWidth: 25, height: 25, paddingHorizontal: 6, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }, voteCountText: { color: '#171815', fontSize: 12, fontWeight: '900' }, comment: { padding: 12, marginBottom: 7, backgroundColor: '#FFFFFF', borderRadius: 13 }, commentAuthor: { color: '#858585', fontSize: 10, fontWeight: '700' }, commentBody: { color: '#414141', fontSize: 13, marginTop: 4, lineHeight: 19 }, commentForm: { flexDirection: 'row', gap: 8, marginTop: 7, marginBottom: 8 }, commentInput: { flex: 1, minHeight: 46, borderRadius: 13, paddingHorizontal: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DEDEDE', color: '#20211D' }, sendButton: { width: 50, minHeight: 48, borderRadius: 14, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' },
  loading: { flex: 1, backgroundColor: '#F4F4F4', justifyContent: 'center', alignItems: 'center', gap: 12 }, muted: { color: '#737373', fontSize: 12 }, authPage: { flex: 1, backgroundColor: '#F4F4F4' }, authKeyboard: { flex: 1 }, authContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 25, paddingVertical: 24 }, authBrand: { alignItems: 'center', marginBottom: 22 }, authLogo: { width: 150, height: 86 }, authTag: { color: '#838383', fontSize: 9, fontWeight: '900', letterSpacing: 1.7, marginTop: 5 }, authTitle: { textAlign: 'center', color: '#191A17', fontWeight: '900', fontSize: 27, letterSpacing: -0.8 }, authSubtitle: { textAlign: 'center', color: '#737373', fontSize: 14, lineHeight: 20, marginTop: 7, marginBottom: 17 }, configNotice: { padding: 12, backgroundColor: '#FFF2D8', borderRadius: 12, marginBottom: 10 }, configNoticeText: { color: '#70551C', fontSize: 12, lineHeight: 18 }, authSwitch: { alignItems: 'center', padding: 15 }, authSwitchText: { color: '#292A28', fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' }, privacyNote: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, marginTop: 8, borderRadius: 14, backgroundColor: '#E9E9E9' },
  toastStack: { position: 'absolute', zIndex: 20, top: Platform.OS === 'ios' ? 10 : 18, left: 14, right: 14, height: 108 }, toast: { position: 'absolute', top: 0, left: 0, right: 0, minHeight: 74, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: '#D8D8D8', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 12, shadowColor: '#1E201C', shadowOpacity: 0.16, shadowRadius: 15, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, toastCheck: { width: 40, height: 40, borderRadius: 15, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' }, toastCopy: { flex: 1 }, toastClose: { width: 34, height: 34, borderRadius: 11, backgroundColor: '#171815', alignItems: 'center', justifyContent: 'center' }, toastTitle: { color: '#20211D', fontSize: 14, fontWeight: '900' }, toastBody: { marginTop: 3, color: '#737373', fontSize: 12, lineHeight: 16 },
})




const toastStyles = StyleSheet.create({
  toastStack: { position: "absolute", zIndex: 20, left: 14, right: 14, bottom: 86, height: 112 },
  progressTrack: { position: "absolute", left: 14, right: 14, bottom: 7, height: 3, borderRadius: 3, overflow: "hidden", backgroundColor: "rgba(13,13,22,0.12)" },
  progressFill: { height: 3, borderRadius: 3, backgroundColor: "#E81755" },
})


const filterStyles = StyleSheet.create({
  filterButton: { alignSelf: "stretch", width: "100%", minHeight: 42, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(23,23,34,0.96)" },
  filterButtonText: { flex: 1, color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.52)" },
  sheet: { maxHeight: "76%", paddingHorizontal: 18, paddingTop: 10, paddingBottom: Platform.OS === "ios" ? 30 : 20, borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: "#171722", borderWidth: 1, borderColor: "rgba(255,255,255,0.08)" },
  handle: { alignSelf: "center", width: 38, height: 4, borderRadius: 3, marginBottom: 18, backgroundColor: "#4A4A59" },
  sheetHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 15 },
  sheetTitle: { color: "#FFFFFF", fontSize: 21, fontWeight: "900" },
  sheetSubtitle: { marginTop: 4, color: "#A5A5B5", fontSize: 12 },
  closeButton: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "#292936" },
  options: { gap: 8, paddingBottom: 8 },
  option: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 11, borderRadius: 16, borderWidth: 1, borderColor: "rgba(255,255,255,0.07)", backgroundColor: "#1D1D29" },
  optionActive: { borderColor: "rgba(232,23,85,0.7)", backgroundColor: "rgba(232,23,85,0.12)" },
  optionIcon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "#292936" },
  optionIconActive: { backgroundColor: "rgba(232,23,85,0.18)" },
  optionText: { flex: 1, color: "#E6E6EE", fontSize: 14, fontWeight: "700" },
  optionTextActive: { color: "#FFFFFF" },
})


const detailStyles = StyleSheet.create({
  eyebrow: { color: "#FF6B9A" },
  body: { color: "#C4C4D1" },
  fieldLabel: { color: "#F2F2F5" },
  statusCard: { backgroundColor: "#20202C", borderColor: "#353545" },
  statusBadge: { backgroundColor: "#E81755" },
  voteTitle: { color: "#FFFFFF" },
  voteButton: { backgroundColor: "#252532", borderColor: "#393947" },
  voteSelected: { backgroundColor: "#E81755", borderColor: "#FF6B9A" },
  comment: { backgroundColor: "#20202C" },
  commentAuthor: { color: "#A5A5B5" },
  commentBody: { color: "#F2F2F5" },
  commentInput: { backgroundColor: "#F4F1E9", color: "#191A17", borderColor: "#454553" },
  sendButton: { backgroundColor: "#E81755" },
  closeButton: { backgroundColor: "#30303D" },
})


const profileStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#0D0D16" },
  content: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 34 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 17 },
  kicker: { color: "#FF6B9A", fontSize: 10, fontWeight: "900", letterSpacing: 1.4 },
  title: { color: "#FFFFFF", fontSize: 29, fontWeight: "900", letterSpacing: -0.8, marginTop: 3 },
  back: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#1B1B27", borderWidth: 1, borderColor: "#30303F", alignItems: "center", justifyContent: "center" },
  identityCard: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 22, backgroundColor: "#171722", borderWidth: 1, borderColor: "#292936" },
  avatar: { width: 62, height: 62, borderRadius: 22, backgroundColor: "#3A1727", borderWidth: 1, borderColor: "rgba(255,107,154,0.45)", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#FF6B9A", fontSize: 27, fontWeight: "900" },
  identityCopy: { flex: 1, minWidth: 0 }, name: { color: "#FFFFFF", fontSize: 17, fontWeight: "900" }, email: { color: "#A5A5B5", fontSize: 12, marginTop: 4 },
  rankPill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, marginTop: 9, paddingVertical: 5, paddingHorizontal: 9, borderRadius: 10, backgroundColor: "rgba(232,23,85,0.12)" }, rankText: { color: "#FF6B9A", fontSize: 10, fontWeight: "800" },
  levelCard: { marginTop: 13, padding: 17, borderRadius: 22, backgroundColor: "#191923", borderWidth: 1, borderColor: "rgba(232,23,85,0.36)" }, levelTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, sectionKicker: { color: "#FF6B9A", fontSize: 10, fontWeight: "900", letterSpacing: 1.2 }, levelTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "900", marginTop: 4 }, xpPill: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 11, borderRadius: 12, backgroundColor: "rgba(232,23,85,0.16)" }, xpTotal: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" },
  progressLabels: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 18, marginBottom: 8 }, progressLabel: { color: "#A5A5B5", fontSize: 11, flex: 1 }, progressValue: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" }, progressTrack: { height: 8, borderRadius: 5, backgroundColor: "#30303D", overflow: "hidden" }, progressFill: { height: 8, borderRadius: 5, backgroundColor: "#E81755" }, nextLevel: { color: "#858595", fontSize: 10, marginTop: 8 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 9, marginTop: 13 }, statCard: { width: "48%", minHeight: 87, padding: 12, borderRadius: 17, backgroundColor: "#171722", borderWidth: 1, borderColor: "#292936" }, statValue: { color: "#FFFFFF", fontSize: 21, fontWeight: "900", marginTop: 4 }, statLabel: { color: "#A5A5B5", fontSize: 10, marginTop: 2 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 24, marginBottom: 11 }, sectionTitle: { color: "#FFFFFF", fontSize: 17, fontWeight: "900" }, sectionHint: { color: "#8E8E9E", fontSize: 11, marginTop: 3 },
  missionCard: { flexDirection: "row", alignItems: "flex-start", gap: 11, padding: 13, marginBottom: 9, borderRadius: 17, backgroundColor: "#171722", borderWidth: 1, borderColor: "#292936" }, missionIcon: { width: 39, height: 39, borderRadius: 13, backgroundColor: "#30202B", alignItems: "center", justifyContent: "center" }, missionIconComplete: { backgroundColor: "#E81755" }, missionCopy: { flex: 1 }, missionTitleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 7 }, missionTitle: { flex: 1, color: "#FFFFFF", fontSize: 13, fontWeight: "800" }, missionCount: { color: "#FF6B9A", fontSize: 11, fontWeight: "900" }, missionDescription: { color: "#A5A5B5", fontSize: 11, lineHeight: 16, marginTop: 4 }, missionTrack: { height: 5, borderRadius: 4, backgroundColor: "#30303D", overflow: "hidden", marginTop: 9 }, missionFill: { height: 5, borderRadius: 4, backgroundColor: "#E81755" }, missionReward: { color: "#FF6B9A", fontSize: 10, fontWeight: "700", marginTop: 7 },
  achievementCard: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, marginBottom: 8, borderRadius: 16, backgroundColor: "#171722", borderWidth: 1, borderColor: "#292936" }, achievementEarned: { borderColor: "rgba(232,23,85,0.32)" }, achievementIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: "#252531", alignItems: "center", justifyContent: "center" }, achievementIconEarned: { backgroundColor: "rgba(232,23,85,0.16)" }, achievementCopy: { flex: 1 }, achievementTitle: { flex: 1, color: "#F5F5FA", fontSize: 12, fontWeight: "800" }, achievementProgress: { color: "#FF6B9A", fontSize: 9, fontWeight: "800" }, achievementDescription: { color: "#A5A5B5", fontSize: 10, lineHeight: 15, marginTop: 4 },
  historyRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#292936" }, historyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#E81755" }, historyCopy: { flex: 1 }, historyReason: { color: "#E6E6EE", fontSize: 11, fontWeight: "700" }, historyDate: { color: "#858595", fontSize: 9, marginTop: 3 }, historyDelta: { color: "#FF6B9A", fontSize: 12, fontWeight: "900" }, historyNegative: { color: "#F28B8B" },
  xpNote: { color: "#777788", fontSize: 10, lineHeight: 15, marginTop: 17 }, privacyCard: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 17, padding: 12, borderRadius: 14, backgroundColor: "#171722" }, privacyText: { flex: 1, color: "#A5A5B5", fontSize: 10, lineHeight: 15 }, signOut: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 13, borderRadius: 15, backgroundColor: "#25202A", borderWidth: 1, borderColor: "#3A2933" }, signOutText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
})
