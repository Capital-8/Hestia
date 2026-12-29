import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, LinhaCampo, Rodape } from '../kit/index.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import {
  abrirFormularioRelato,
  abrirGuiaContribuicao,
  ambienteDoPrograma,
  copiarTexto,
  enviarRelato,
  montarUrlRelato,
  relatoValido,
  textoCompletoRelato,
  textoInstrucoes,
} from './ajuda.ts';
import './ajuda.css';

type EstadoCopia = 'idle' | 'ok' | 'erro';

function useCopia(): { estado: EstadoCopia; copiar: (texto: string) => Promise<void> } {
  const [estado, setEstado] = useState<EstadoCopia>('idle');
  const copiar = async (texto: string): Promise<void> => {
    setEstado('idle');
    const ok = await copiarTexto(texto);
    setEstado(ok ? 'ok' : 'erro');
  };
  return { estado, copiar };
}

export interface FaixaAjudaProps {
  onRelatar?: () => void;
  onCorrigir?: () => void;
}

/** Faixa fixa do rodapé da área principal: frase e os dois botões; nunca abre nada sozinha. */
export function FaixaAjuda({ onRelatar, onCorrigir }: FaixaAjudaProps): ReactElement {
  const { t } = useT();
  return (
    <div className="home-ajuda faixa" role="region" aria-label={t('home_ajuda_regiao')}>
      <p>
        <b>{t('home_ajuda_faixa_titulo')}</b>
        {t('home_ajuda_faixa_texto')}
      </p>
      <Botao
        data-ajuda="relatar"
        onClick={(e) => {
          e.currentTarget.focus();
          onRelatar?.();
        }}
      >
        {t('home_ajuda_relatar_erro')}
      </Botao>
      <Botao
        data-ajuda="corrigir"
        onClick={(e) => {
          e.currentTarget.focus();
          onCorrigir?.();
        }}
      >
        {t('home_ajuda_corrigir_enviar')}
      </Botao>
    </div>
  );
}

export interface DialogoAjudaProps {
  onFechar: () => void;
}

/** Janela "Relatar um erro": campos, ambiente real, formulário oficial já preenchido e cópia sem perder o texto. */
export function RelatarErroDialog({ onFechar }: DialogoAjudaProps): ReactElement {
  const { t, lang } = useT();
  const [aconteceu, setAconteceu] = useState('');
  const [passos, setPassos] = useState('');
  const [erroObrigatorio, setErroObrigatorio] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [falhaAbrir, setFalhaAbrir] = useState(false);
  const [copiadoCompleto, setCopiadoCompleto] = useState<EstadoCopia>('idle');
  const ambiente = useMemo(() => ambienteDoPrograma(lang), [lang]);
  const entrada = useMemo(() => ({ aconteceu, passos, ambiente }), [aconteceu, passos, ambiente]);
  const previa = useMemo(() => montarUrlRelato(entrada), [entrada]);
  const completo = textoCompletoRelato(entrada, {
    aconteceu: t('home_ajuda_relatar_oque'),
    passos: t('home_ajuda_relatar_como'),
  });

  const copiarCompleto = async (): Promise<void> => {
    setCopiadoCompleto('idle');
    const ok = await copiarTexto(completo);
    setCopiadoCompleto(ok ? 'ok' : 'erro');
  };

  const continuar = async (): Promise<void> => {
    setFalhaAbrir(false);
    if (!relatoValido(entrada)) {
      setErroObrigatorio(true);
      return;
    }
    setErroObrigatorio(false);
    setEnviando(true);
    const r = await enviarRelato(entrada, abrirFormularioRelato);
    setEnviando(false);
    if (r.ok) onFechar();
    else setFalhaAbrir(true);
  };

  const rotuloCopiar = copiadoCompleto === 'ok' ? t('home_ajuda_copiado') : t('home_ajuda_copiar_completo');
  const cxCopiar = (
    <Botao variante="small" onClick={() => void copiarCompleto()}>
      {rotuloCopiar}
    </Botao>
  );

  return (
    <Dialog
      title={t('home_ajuda_relatar_titulo')}
      size="mid"
      className="home-ajuda-dialog aj"
      trapFocus
      onClose={onFechar}
      onSubmit={() => void continuar()}
      footer={
        <Rodape
          esquerda={<small>{t('home_ajuda_relatar_rodape')}</small>}
          onCancelar={onFechar}
          onOk={() => void continuar()}
          rotuloOk={t('home_ajuda_continuar_navegador')}
          okDesabilitado={enviando}
        />
      }
    >
      <div className="home-ajuda-corpo">
        <div className="home-ajuda-campos">
          <LinhaCampo
            rotulo={t('home_ajuda_relatar_oque')}
            erro={erroObrigatorio ? t('home_ajuda_obrigatorio') : undefined}
          >
            {(id, descritoPor) => (
              <textarea
                id={id}
                className="input wide home-ajuda-textarea"
                required
                aria-required="true"
                aria-invalid={erroObrigatorio ? true : undefined}
                aria-describedby={descritoPor}
                data-autofocus="true"
                autoFocus
                value={aconteceu}
                onChange={(e) => {
                  setAconteceu(e.target.value);
                  if (e.target.value.trim()) setErroObrigatorio(false);
                  setFalhaAbrir(false);
                }}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('home_ajuda_relatar_como')}>
            {(id) => (
              <textarea
                id={id}
                className="input wide home-ajuda-textarea"
                value={passos}
                onChange={(e) => {
                  setPassos(e.target.value);
                  setFalhaAbrir(false);
                }}
              />
            )}
          </LinhaCampo>
        </div>
        <div className="home-ajuda-vai vai">
          <span>{t('home_ajuda_relatar_vai')}</span>
          <span className="home-ajuda-vai-valor">{ambiente}</span>
          <span>{t('home_ajuda_relatar_nao_vai')}</span>
          <span className="home-ajuda-vai-valor">{t('home_ajuda_relatar_nao_vai_valor')}</span>
        </div>
        {previa.cortado ? (
          <div className="home-ajuda-aviso">
            <Aviso nivel="aviso">{t('home_ajuda_relatar_cortado')}</Aviso>
            {cxCopiar}
          </div>
        ) : null}
        {falhaAbrir ? (
          <div className="home-ajuda-aviso">
            <Aviso nivel="erro">{t('home_ajuda_relatar_falha')}</Aviso>
            {cxCopiar}
          </div>
        ) : null}
        {copiadoCompleto === 'erro' ? <Aviso nivel="erro">{t('home_ajuda_copia_falhou')}</Aviso> : null}
      </div>
    </Dialog>
  );
}

/** Janela "Corrigir e enviar": três passos, instruções copiáveis, aviso e guia oficial. */
export function CorrigirEnviarDialog({ onFechar }: DialogoAjudaProps): ReactElement {
  const { t } = useT();
  const { estado: estadoCopia, copiar } = useCopia();
  const [falhaGuia, setFalhaGuia] = useState(false);
  const instrucoes = textoInstrucoes(t);

  const verGuia = async (): Promise<void> => {
    setFalhaGuia(false);
    const ok = await abrirGuiaContribuicao();
    if (!ok) setFalhaGuia(true);
  };

  return (
    <Dialog
      title={t('home_ajuda_corrigir_titulo')}
      size="mid"
      className="home-ajuda-dialog aj"
      trapFocus
      onClose={onFechar}
      footer={
        <Rodape
          esquerda={<small>{t('home_ajuda_corrigir_rodape')}</small>}
          extras={
            <Botao onClick={() => void verGuia()}>
              {t('home_ajuda_ver_guia')}
            </Botao>
          }
          onOk={() => void copiar(instrucoes)}
          rotuloOk={estadoCopia === 'ok' ? t('home_ajuda_copiado') : t('home_ajuda_copiar_instrucoes')}
        />
      }
    >
      <div className="home-ajuda-corpo">
        <p>{t('home_ajuda_corrigir_intro')}</p>
        <ol className="home-ajuda-passos">
          <li>
            <i>1</i>
            <div>
              <b>{t('home_ajuda_passo1_titulo')}</b>
              <span>{t('home_ajuda_passo1_texto')}</span>
            </div>
          </li>
          <li>
            <i>2</i>
            <div>
              <b>{t('home_ajuda_passo2_titulo')}</b>
              <span>{t('home_ajuda_passo2_texto')}</span>
            </div>
          </li>
          <li>
            <i>3</i>
            <div>
              <b>{t('home_ajuda_passo3_titulo')}</b>
              <span>{t('home_ajuda_passo3_texto')}</span>
            </div>
          </li>
        </ol>
        <pre className="home-ajuda-instrucoes">{instrucoes}</pre>
        <div className="home-ajuda-calma">{t('home_ajuda_corrigir_aviso')}</div>
        {estadoCopia === 'erro' ? <Aviso nivel="erro">{t('home_ajuda_copia_falhou')}</Aviso> : null}
        {falhaGuia ? <Aviso nivel="erro">{t('home_ajuda_guia_falha')}</Aviso> : null}
      </div>
    </Dialog>
  );
}

/** Monta a faixa e as duas janelas na tela inicial; o estado só abre por clique. */
export function AjudaHome(): ReactElement {
  const [aberta, setAberta] = useState<'relatar' | 'corrigir' | null>(null);
  const gatilho = useRef<'relatar' | 'corrigir' | null>(null);
  useEffect(() => {
    if (aberta !== null || gatilho.current === null) return;
    const tipo = gatilho.current;
    gatilho.current = null;
    document.querySelector<HTMLButtonElement>(`.home-ajuda.faixa [data-ajuda="${tipo}"]`)?.focus();
  }, [aberta]);
  const abrir = (tipo: 'relatar' | 'corrigir'): void => {
    gatilho.current = tipo;
    setAberta(tipo);
  };
  return (
    <>
      <FaixaAjuda onRelatar={() => abrir('relatar')} onCorrigir={() => abrir('corrigir')} />
      {aberta === 'relatar' ? <RelatarErroDialog onFechar={() => setAberta(null)} /> : null}
      {aberta === 'corrigir' ? <CorrigirEnviarDialog onFechar={() => setAberta(null)} /> : null}
    </>
  );
}
