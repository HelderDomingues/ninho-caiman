import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import logoNormal from './img/logo-normal.png';

// Cadastro aberto para o público? Hoje não: as contas são criadas pelo admin.
// O código do fluxo continua aqui para reabrir depois.
const CADASTRO_ABERTO: boolean = false;

function traduz(msg: string) {
  const m: Record<string, string> = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar.',
    'User already registered': 'Este e-mail já tem conta. Entre.',
    'Password should be at least 6 characters': 'A senha precisa de pelo menos 6 caracteres.',
  };
  return m[msg] || msg;
}

function Login() {
  const [modo, setModo] = useState<'entrar' | 'cadastro'>('entrar');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setEnviando(true);
    setErro('');
    setMsg('');
    if (modo === 'cadastro') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: senha,
        options: { data: { nome: nome.trim() } },
      });
      if (error) setErro(traduz(error.message));
      else if (!data.session) setMsg('Conta criada. Confira seu e-mail para confirmar e depois entre.');
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (error) setErro(traduz(error.message));
    }
    setEnviando(false);
  };

  const trocar = () => {
    setModo(modo === 'entrar' ? 'cadastro' : 'entrar');
    setErro('');
    setMsg('');
  };

  return <div className="hx-root hx-auth-page" lang="pt-BR">
    <main className="hx-auth">
      <img className="hx-auth-logo" src={logoNormal} alt="Caiman Tech" />
      <h1>{modo === 'entrar' ? 'Entrar na sua conta' : 'Criar sua conta'}</h1>
      <p className="hx-cap">{modo === 'entrar'
        ? 'Use o e-mail e a senha da sua conta.'
        : 'Uma conta por pessoa. Você vê só as contas das quais participa.'}</p>
      {!supabase
        ? <p className="hx-auth-erro" role="alert">Faltam as chaves do Supabase. Copie `web/.env.example` para `web/.env.local` e preencha a URL e a chave publishable.</p>
        : <form className="hx-auth-form" onSubmit={enviar}>
          {modo === 'cadastro' && <label className="hx-field"><span>Nome</span><input className="file-field" type="text" autoComplete="name" required value={nome} onChange={(e) => setNome(e.target.value)} /></label>}
          <label className="hx-field"><span>E-mail</span><input className="file-field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="hx-field"><span>Senha</span><input className="file-field" type="password" autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} minLength={6} required value={senha} onChange={(e) => setSenha(e.target.value)} /></label>
          <button type="submit" className="hx-btn" data-variant="primary" disabled={enviando}>{enviando ? 'Aguarde...' : modo === 'entrar' ? 'Entrar' : 'Criar conta'}</button>
        </form>}
      {erro && <p className="hx-auth-erro" role="alert">{erro}</p>}
      {msg && <p className="hx-status" role="status">{msg}</p>}
      {CADASTRO_ABERTO && <button type="button" className="hx-btn hx-auth-toggle" data-variant="ghost" data-compact="true" onClick={trocar}>
        {modo === 'entrar' ? 'Ainda não tem conta? Criar conta' : 'Já tem conta? Entrar'}
      </button>}
    </main>
  </div>;
}

export function AuthGate({ children }: { children: (session: Session) => ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return;
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="hx-root hx-auth-page"><p className="hx-auth-load">Carregando...</p></div>;
  if (!session) return <Login />;
  return <>{children(session)}</>;
}
