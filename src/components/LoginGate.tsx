import { useState, type FormEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { ArrowRight, CheckCircle2, Eye, EyeOff, Mail } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import MapBackdrop from './MapBackdrop'
import BrandLogo from './BrandLogo'
import ThemeToggle from './ThemeToggle'

interface Props { onAuthenticated: (user: User) => void; darkMode: boolean; onThemeToggle: (event: ReactMouseEvent<HTMLButtonElement>) => void }

function authErrorMessage(error: unknown, action: 'login' | 'signup' | 'recovery' | 'resend') {
  const details = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown } : {}
  const code = typeof details.code === 'string' ? details.code.toLowerCase() : ''
  const message = typeof details.message === 'string' ? details.message.toLowerCase() : ''
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) return 'Seu e-mail ainda n\u00e3o foi confirmado. Confira sua caixa de entrada ou pe\u00e7a um novo link abaixo.'
  if (code === 'invalid_credentials' || message.includes('invalid login credentials')) return 'E-mail ou senha n\u00e3o conferem. Confira os dados ou crie uma conta.'
  if (code === 'user_already_exists' || code === 'email_exists' || message.includes('user already registered')) return 'N\u00e3o foi poss\u00edvel criar a conta com esses dados. Se voc\u00ea j\u00e1 tem cadastro, entre ou recupere sua senha.'
  if (code === 'weak_password' || message.includes('password should be') || message.includes('password is too')) return 'Escolha uma senha com pelo menos 8 caracteres.'
  if (code === 'invalid_email' || code === 'email_address_invalid' || message.includes('invalid email')) return 'Digite um endere\u00e7o de e-mail v\u00e1lido.'
  if (code.includes('rate_limit') || code === 'too_many_requests' || message.includes('rate limit')) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.'
  if (message.includes('fetch') || message.includes('network') || message.includes('failed to fetch')) return 'N\u00e3o foi poss\u00edvel conectar agora. Verifique sua internet e tente novamente.'
  if (action === 'recovery') return 'N\u00e3o foi poss\u00edvel enviar o link agora. Confira o e-mail e tente novamente.'
  if (action === 'resend') return 'N\u00e3o foi poss\u00edvel reenviar o e-mail agora. Tente novamente em alguns minutos.'
  return action === 'signup' ? 'N\u00e3o foi poss\u00edvel criar sua conta agora. Confira os dados e tente novamente.' : 'N\u00e3o foi poss\u00edvel entrar agora. Confira os dados e tente novamente.'
}

export default function LoginGate({ onAuthenticated, darkMode, onThemeToggle }: Props) {
  const [showPassword, setShowPassword] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [signupPendingConfirmation, setSignupPendingConfirmation] = useState(false)
  const [needsConfirmation, setNeedsConfirmation] = useState(false)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setNotice('')
    setNeedsConfirmation(false)
    if (!supabase) { setNotice('O acesso est\u00e1 temporariamente indispon\u00edvel. Tente novamente mais tarde.'); return }
    setBusy(true)
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo: window.location.origin } })
        if (error) throw error
        if (data.user && data.user.identities?.length === 0) {
          setPassword('')
          setMode('login')
          setSignupPendingConfirmation(false)
          setNotice('N\u00e3o foi poss\u00edvel criar a conta com esses dados. Se voc\u00ea j\u00e1 tem cadastro, entre ou recupere sua senha.')
          return
        }
        if (data.user && data.session) {
          const { error: signOutError } = await supabase.auth.signOut()
          if (signOutError) throw signOutError
        }
        setPassword('')
        setMode('login')
        setNotice(data.session ? 'Conta criada. Agora entre com seu e-mail e senha.' : '')
        setSignupPendingConfirmation(Boolean(data.user && !data.session))
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        onAuthenticated(data.user)
      }
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      setNeedsConfirmation(code === 'email_not_confirmed')
      setNotice(authErrorMessage(error, mode))
    } finally { setBusy(false) }
  }

  const recoverPassword = async () => {
    if (!supabase || !email) { setNotice('Digite seu e-mail para receber o link de recupera\u00e7\u00e3o.'); return }
    setBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
      setNotice(error ? authErrorMessage(error, 'recovery') : 'Se este e-mail estiver cadastrado, enviaremos um link de recupera\u00e7\u00e3o.')
    } catch (error) {
      setNotice(authErrorMessage(error, 'recovery'))
    } finally { setBusy(false) }
  }

  const resendConfirmation = async () => {
    if (!supabase) { setNotice('O acesso est\u00e1 temporariamente indispon\u00edvel. Tente novamente mais tarde.'); return }
    setBusy(true)
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: window.location.origin } })
      setNotice(error ? authErrorMessage(error, 'resend') : 'Se houver um cadastro aguardando confirma\u00e7\u00e3o, enviaremos outro e-mail. Confira tamb\u00e9m o spam.')
    } catch (error) {
      setNotice(authErrorMessage(error, 'resend'))
    } finally { setBusy(false) }
  }

  return <main className="login-screen">
    <ThemeToggle dark={darkMode} onToggle={onThemeToggle} className="theme-toggle-floating"/>
    <MapBackdrop darkMode={darkMode}/>
    <div className="login-map-art" aria-hidden="true"><span className="map-river"/><span className="map-road road-one"/><span className="map-road road-two"/><span className="map-green green-one"/><span className="map-green green-two"/></div>
    <div className="login-layout">
      <section className="login-story">
        <div className="login-headline"><h1>O que acontece<br/>perto <em>de você?</em></h1><p>Informação local, construída por quem vive a cidade. Veja o mapa, compartilhe um ping e ajude sua comunidade.</p></div>
      </section>
      <section className="login-card">
        <div className="login-card-head">{signupPendingConfirmation ? <div className="login-symbol"><Mail size={21}/></div> : <BrandLogo className="login-card-brand-logo" alt="PingAE"/>}<p className="eyebrow">SUA CIDADE, EM TEMPO REAL</p><h2>{signupPendingConfirmation ? 'Confirme seu e-mail' : mode === 'signup' ? 'Crie sua conta' : 'Entre no PingAE'}</h2><p>{signupPendingConfirmation ? 'Só falta confirmar o cadastro para entrar.' : mode === 'signup' ? 'Comece a participar da sua comunidade.' : 'Entre para acompanhar e contribuir.'}</p></div>
        {signupPendingConfirmation ? <section className="signup-confirmation" aria-live="polite"><CheckCircle2 size={29}/><p>Enviamos um link de confirmação para</p><strong>{email}</strong><p>Abra o e-mail e confirme seu cadastro. Depois, volte aqui e toque abaixo para entrar.</p><button type="button" className="email-login" onClick={() => { setSignupPendingConfirmation(false); setMode('login'); setNotice('Confirmação concluída? Entre com seu e-mail e senha.') }}>Confirmei, entrar <ArrowRight size={17}/></button><button type="button" className="auth-mode-toggle" disabled={busy} onClick={() => void resendConfirmation()}>{busy ? 'Enviando…' : 'Reenviar e-mail de confirmação'}</button></section> : <form className="login-form" onSubmit={submit}>
          {mode === 'signup' && <label className="field-label">Como quer aparecer?<input required minLength={2} maxLength={80} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Seu nome" autoComplete="name"/></label>}
          <label className="field-label">E-mail<input required value={email} onChange={(event) => setEmail(event.target.value)} type="email" placeholder="voce@email.com" autoComplete="email"/></label>
          <label className="field-label">Senha<span className="password-field"><input required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? 'text' : 'password'} placeholder={mode === 'signup' ? 'Mínimo de 8 caracteres' : 'Sua senha'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}/><button type="button" aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></span></label>
          {mode === 'login' && <button type="button" className="forgot-password" onClick={recoverPassword}>Esqueci minha senha</button>}
          <button type="submit" className="email-login" disabled={busy}>{busy ? 'Aguarde…' : mode === 'signup' ? 'Criar conta' : 'Entrar com e-mail'} <ArrowRight size={17}/></button>
        </form>}
        {notice && <p className="login-notice" role="status">{notice}</p>}
        {needsConfirmation && !signupPendingConfirmation && <button type="button" className="auth-mode-toggle" disabled={busy} onClick={() => void resendConfirmation()}>{busy ? 'Enviando...' : 'Reenviar e-mail de confirma\u00e7\u00e3o'}</button>}
        {!signupPendingConfirmation && <button type="button" className="auth-mode-toggle" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setNotice(''); setNeedsConfirmation(false) }}>{mode === 'login' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}</button>}
      </section>
    </div>
    <div className="login-footer"><span>© 2026 PingAE</span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a><span>Feito para quem faz a cidade</span></div>
  </main>
}
