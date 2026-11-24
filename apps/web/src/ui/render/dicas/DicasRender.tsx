/**
 * Cartão de dicas da view Render (W17a).
 *
 * Botão redondo "i" no canto superior esquerdo do palco: abre um cartão com navegação, céu, captura
 * e dicas rápidas. O conteúdo vem de `dicas/dicasRender.ts` (chaves i18n + teclas); este arquivo só
 * cuida de abrir/fechar, foco e acessibilidade. Fecha por clique no botão, Esc, clique fora ou no
 * "✕" e devolve o foco ao botão. O cartão rola por dentro para não cortar em janelas pequenas.
 *
 * Estado puro (`reduzirDicas`) para o teste em CPU; no navegador o `<button>` nativo já abre/fecha
 * com Enter e Espaço, e as teclas do palco ficam intocadas.
 */

import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import type { AtalhoCeu } from '../../../render/camera/atalhosCeu.ts';
import { gruposDicas, type BotaoRato, type ItemDica } from './dicasRender.ts';
import './dicasRender.css';

/** Ações do cartão: o botão alterna, Esc/clique fora fecham. */
export type AcaoDicas = 'alternar' | 'abrir' | 'fechar';

/** Redutor puro do estado aberto/fechado (testável sem DOM). */
export function reduzirDicas(aberto: boolean, acao: AcaoDicas): boolean {
  if (acao === 'abrir') return true;
  if (acao === 'fechar') return false;
  return !aberto;
}

export interface DicasRenderProps {
  /** Tabela de céu injetável; default = `ATALHOS_CEU` canônica. */
  tabela?: readonly AtalhoCeu[];
  /** Começa aberto (markup/teste); o uso normal começa fechado. */
  abertoInicial?: boolean;
}

const CHAVE_BOTAO: Record<BotaoRato, 'rv_dicas_rato_esquerdo' | 'rv_dicas_rato_direito' | 'rv_dicas_rato_meio'> = {
  esquerdo: 'rv_dicas_rato_esquerdo',
  direito: 'rv_dicas_rato_direito',
  meio: 'rv_dicas_rato_meio',
};

function IconeRato(): ReactElement {
  return (
    <svg className="rv-dicas-rato" viewBox="0 0 12 17" width="10" height="14" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="10" height="15" rx="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6 1v5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function TeclasItem({ item }: { item: ItemDica }): ReactElement {
  const { t } = useT();
  const temRato = (item.botoes?.length ?? 0) > 0;
  const semTeclas = !temRato && item.teclas.length === 0;
  return (
    <span className="rv-dicas-teclas">
      {semTeclas ? (
        <span className="rv-dicas-marca" aria-hidden="true">
          •
        </span>
      ) : null}
      {temRato ? <IconeRato /> : null}
      {item.botoes?.map((botao) => (
        <kbd key={botao} className="rv-dicas-kbd rv-dicas-kbd-rato">
          {t(CHAVE_BOTAO[botao])}
        </kbd>
      ))}
      {item.teclas.map((tecla) => (
        <kbd key={tecla} className="rv-dicas-kbd">
          {tecla}
        </kbd>
      ))}
    </span>
  );
}

export function DicasRender({ tabela, abertoInicial = false }: DicasRenderProps): ReactElement {
  const { t } = useT();
  const [aberto, setAberto] = useState(abertoInicial);
  const raizRef = useRef<HTMLDivElement | null>(null);
  const botaoRef = useRef<HTMLButtonElement | null>(null);
  const cartaoRef = useRef<HTMLDivElement | null>(null);
  const abertoRef = useRef(aberto);
  abertoRef.current = aberto;
  const id = useId();
  const grupos = gruposDicas(tabela);

  // Esc fecha sem vazar para o palco (o keydown do céu é de captura; este listener é registrado
  // antes, pois o efeito do filho roda antes do efeito do RenderStage).
  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent): void => {
      if (!abertoRef.current || evento.key !== 'Escape') return;
      evento.preventDefault();
      evento.stopPropagation();
      evento.stopImmediatePropagation?.();
      abertoRef.current = false;
      setAberto(false);
      botaoRef.current?.focus();
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => window.removeEventListener('keydown', aoTeclar, true);
  }, []);

  // Clique fora do botão/cartão fecha. `pointerdown` cobre rato e toque.
  useEffect(() => {
    if (!aberto) return;
    const aoPonteiro = (evento: PointerEvent): void => {
      const alvo = evento.target;
      if (alvo instanceof Node && raizRef.current?.contains(alvo)) return;
      setAberto(false);
    };
    document.addEventListener('pointerdown', aoPonteiro);
    return () => document.removeEventListener('pointerdown', aoPonteiro);
  }, [aberto]);

  // Ao abrir, o foco vai para o cartão (rolagem por teclado); ao fechar, volta ao botão.
  useEffect(() => {
    if (aberto) cartaoRef.current?.focus();
  }, [aberto]);

  const acao = (valor: AcaoDicas): void => setAberto((atual) => reduzirDicas(atual, valor));
  const fechar = (devolverFoco: boolean): void => {
    acao('fechar');
    if (devolverFoco) botaoRef.current?.focus();
  };

  return (
    <div className="rv-dicas" ref={raizRef}>
      <button
        ref={botaoRef}
        type="button"
        className="rv-dicas-btn"
        aria-label={t('rv_dicas_abrir')}
        aria-expanded={aberto}
        aria-haspopup="dialog"
        aria-controls={aberto ? id : undefined}
        title={t(aberto ? 'rv_dicas_fechar' : 'rv_dicas_abrir')}
        onClick={() => acao('alternar')}
      >
        <span aria-hidden="true">i</span>
      </button>

      {aberto ? (
        <div
          id={id}
          ref={cartaoRef}
          className="rv-dicas-cartao"
          role="dialog"
          aria-label={t('rv_dicas_titulo')}
          tabIndex={-1}
        >
          <header className="rv-dicas-cabecalho">
            <h3 className="rv-dicas-titulo">{t('rv_dicas_titulo')}</h3>
            <button
              type="button"
              className="rv-dicas-fechar"
              aria-label={t('rv_dicas_fechar')}
              title={t('rv_dicas_fechar')}
              onClick={() => fechar(true)}
            >
              <span aria-hidden="true">✕</span>
            </button>
          </header>

          <div className="rv-dicas-corpo">
            {grupos.map((grupo) => (
              <section key={grupo.id} className="rv-dicas-grupo" aria-labelledby={`${id}-${grupo.id}`}>
                <h4 id={`${id}-${grupo.id}`} className="rv-dicas-grupo-titulo">
                  {t(grupo.titulo)}
                </h4>
                <ul className="rv-dicas-lista">
                  {grupo.itens.map((item) => (
                    <li key={item.id} className="rv-dicas-item">
                      <TeclasItem item={item} />
                      <span className="rv-dicas-descricao">{t(item.descricao)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
