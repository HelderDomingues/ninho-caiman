import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, SyntheticEvent } from 'react';
import { supabase } from './supabase';
import { FileButton } from './ui';
import { formatarTamanho, validarLogo } from './logoValidacao';
import type { TipoImagemLogo } from './logoValidacao';
import { urlAssinadaLogo } from './logoUrl';
import './logoCampo.css';

type LogoCampoProps = {
  label: string;
  path: string;
  accountId: string;
  descricao?: string;
  logoClara?: boolean;
  disabled?: boolean;
  resetKey: number;
  onUpload: (file: File, tipo: TipoImagemLogo, extensao: TipoImagemLogo) => Promise<string | null>;
  onPathChange: (path: string) => void;
  onScheduleDelete: (path: string) => void;
};

type Previa = {
  url: string | null;
  nome: string;
  tamanho: number | null;
  largura: number | null;
  altura: number | null;
};

const FORMATOS = 'Formatos: PNG, WebP ou JPG. Até 2 MB. Ideal: WebP ou PNG com fundo transparente.';
const ACEITOS = '.png,.webp,.jpg,.jpeg,.svg,image/png,image/webp,image/jpeg,image/svg+xml';

async function decodificarImagem(file: File) {
  if (typeof createImageBitmap === 'function') {
    const imagem = await createImageBitmap(file);
    const dimensoes = { largura: imagem.width, altura: imagem.height };
    imagem.close();
    return dimensoes;
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<{ largura: number; altura: number }>((resolve, reject) => {
      const imagem = new Image();
      imagem.onload = () => resolve({ largura: imagem.naturalWidth, altura: imagem.naturalHeight });
      imagem.onerror = () => reject(new Error('decode'));
      imagem.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoCampo({
  label, path, accountId, descricao, logoClara = false, disabled = false, resetKey,
  onUpload, onPathChange, onScheduleDelete,
}: LogoCampoProps) {
  const input = useRef<HTMLInputElement>(null);
  const [previaLocal, setPreviaLocal] = useState<Previa | null>(null);
  const [previaSalva, setPreviaSalva] = useState<Previa | null>(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const nomeSalvo = path.split('/').pop() || '';

  useEffect(() => {
    let atual = true;
    setPreviaSalva(null);
    setCarregandoPrevia(!!path);
    if (!path) return () => { atual = false; };

    const carregarPrevia = async () => {
      const url = await urlAssinadaLogo(supabase, path, 60 * 60);
      let tamanho: number | null = null;
      if (supabase) {
        try {
          const { data } = await supabase.storage.from('marca').list(accountId, {
            limit: 100,
            search: nomeSalvo,
          });
          const arquivo = data?.find(item => item.name === nomeSalvo && item.id);
          const bytes = Number(arquivo?.metadata?.size);
          if (Number.isFinite(bytes)) tamanho = bytes;
        } catch {
          // A prévia assinada ainda pode funcionar se a listagem falhar.
        }
      }
      if (atual) {
        setPreviaSalva({ url, nome: nomeSalvo, tamanho, largura: null, altura: null });
        setCarregandoPrevia(false);
      }
    };

    void carregarPrevia();
    return () => { atual = false; };
  }, [accountId, nomeSalvo, path]);

  useEffect(() => {
    setPreviaLocal(null);
    setErro('');
    setAviso('');
  }, [resetKey]);

  useEffect(() => () => {
    if (previaLocal?.url) URL.revokeObjectURL(previaLocal.url);
  }, [previaLocal]);

  const escolher = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErro('');
    setAviso('');
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      setErro('Não foi possível ler o arquivo. Escolha outro arquivo de imagem.');
      return;
    }
    const validacao = validarLogo({ nome: file.name, tamanho: file.size, bytes });
    if (validacao.ok === false) {
      setErro(validacao.erro);
      return;
    }

    let tamanhoImagem: { largura: number; altura: number };
    try {
      tamanhoImagem = await decodificarImagem(file);
    } catch {
      setErro('Não foi possível abrir a imagem. O arquivo pode estar vazio ou corrompido.');
      return;
    }
    if (tamanhoImagem.largura !== validacao.largura || tamanhoImagem.altura !== validacao.altura) {
      setErro('Não foi possível confirmar as dimensões da imagem. Escolha outro arquivo.');
      return;
    }

    setAviso(validacao.avisos[0] || '');
    setPreviaLocal({
      url: URL.createObjectURL(file), nome: file.name, tamanho: file.size,
      largura: validacao.largura, altura: validacao.altura,
    });
    setEnviando(true);
    try {
      const erroUpload = await onUpload(file, validacao.tipo, validacao.extensao);
      if (erroUpload) {
        setPreviaLocal(null);
        setErro(erroUpload);
      }
    } catch {
      setPreviaLocal(null);
      setErro('Não foi possível enviar. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  };

  const remover = () => {
    if (path) onScheduleDelete(path);
    onPathChange('');
    setPreviaLocal(null);
    setErro('');
    setAviso('');
  };

  const imagemCarregada = (event: SyntheticEvent<HTMLImageElement>) => {
    const imagem = event.currentTarget;
    setPreviaSalva(previa => previa
      ? { ...previa, largura: imagem.naturalWidth, altura: imagem.naturalHeight }
      : previa);
  };

  const imagemFalhou = () => setPreviaSalva(previa => previa ? { ...previa, url: null } : previa);
  const previa = previaLocal || previaSalva;

  return <div className="hx-field hx-logo-field" role="group" aria-label={label}>
    <span>{label}</span>
    {!disabled && <>
        <input ref={input} className="hx-logo-file-input" type="file" accept={ACEITOS}
          disabled={enviando} aria-label={`Escolher ${label}`} onChange={escolher} />
        <FileButton variant="secondary" compact disabled={enviando} onClick={() => input.current?.click()}>
          {enviando ? 'Enviando...' : 'Escolher arquivo'}
        </FileButton>
        <small className="hx-muted">{descricao ?? FORMATOS}</small>
    </>}

    {erro && <small className="hx-auth-erro" role="alert">{erro}</small>}
    {aviso && <small className="hx-muted" role="status">{aviso}</small>}

    {carregandoPrevia && !previaLocal && <small className="hx-muted">Carregando prévia...</small>}
    {previa && <div className="hx-logo-result">
      <div className={'hx-logo-preview' + (logoClara ? ' is-dark' : ' is-checker')} aria-label={`Prévia de ${label}`}>
        {previa.url
          ? <img src={previa.url} alt={`Prévia de ${previa.nome}`} onLoad={imagemCarregada} onError={imagemFalhou} />
          : <span className="hx-muted">Prévia indisponível</span>}
      </div>
      <div className="hx-logo-meta">
        <span>{previa.nome}</span>
        {previa.tamanho != null && <span>{formatarTamanho(previa.tamanho)}</span>}
        {previa.largura != null && previa.altura != null &&
          <span>{previa.largura} x {previa.altura} px</span>}
      </div>
      {!disabled && <FileButton variant="ghost" compact disabled={enviando} onClick={remover}>Remover</FileButton>}
    </div>}
  </div>;
}
