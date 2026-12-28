import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { ajustar, DIRECOES, limitesDe, mover, redimensionar, type Area, type Direcao, type Retangulo, type TamanhoJanela } from './geometria.ts';
import { decidirTecla } from './teclado.ts';
import { carregarJanela, esquecerJanela, guardarJanela } from './persistencia.ts';
import './kit.css';

const FOCAVEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Elementos focáveis visíveis dentro da janela, na ordem do documento. */
function focaveis(raiz: HTMLElement): HTMLElement[] {
  return [...raiz.querySelectorAll<HTMLElement>(FOCAVEL)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/** Telas estreitas mostram a janela em tela cheia: sem arrastar nem redimensionar. */
const estreita = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 700px)').matches;

export interface JanelaProps {
  /** Identifica a janela para lembrar posição e tamanho (estável entre idiomas, ex.: `'tipo-parede'`). Sem `id`, nada é lembrado. */
  id?: string;
  titulo: string;
  sub?: string;
  /** P 520 · M 700 · G 900 (padrão) · XG 1240. A altura cresce com o conteúdo até o limite e o corpo rola. */
  tamanho?: TamanhoJanela;
  /** Mínimo ao redimensionar (px). Padrão: o do tamanho. */
  min?: Partial<Area>;
  /** Máximo ao redimensionar (px). Padrão: a área disponível. */
  max?: Partial<Area>;
  onFechar: () => void;
  children: ReactNode;
  /** Conteúdo do rodapé (use `<Rodape>`); sem ele não há rodapé. */
  rodape?: ReactNode;
  z?: number;
  /** Ctrl+Enter dentro da janela. */
  onSubmit?: () => void;
  /** Prende o Tab dentro da janela e devolve o foco a quem a abriu. Padrão: ligado. */
  trapFocus?: boolean;
  /** Janela dentro do contêiner posicionado mais próximo (editor de famílias), e não sobre a tela inteira. */
  contida?: boolean;
  /** Clique no fundo fecha (padrão). Nunca fecha no meio de um arraste/redimensionamento. */
  fecharAoClicarFora?: boolean;
  movel?: boolean;
  redimensionavel?: boolean;
  /** Classe extra na moldura (compatibilidade com CSS por diálogo). */
  className?: string;
}

interface Gesto {
  modo: 'mover' | Direcao;
  px: number;
  py: number;
  ini: Retangulo;
}

/**
 * Moldura única das janelas do app: cabeçalho fixo (arrasta-se por ele), corpo com rolagem, rodapé fixo, redimensionável
 * pelas bordas e cantos, sempre dentro da tela, com Esc, trap de foco e Ctrl+Enter. Posição e tamanho ficam guardados por `id`.
 * Duplo clique no título volta ao padrão.
 */
export function Janela({
  id,
  titulo,
  sub,
  tamanho = 'G',
  min,
  max,
  onFechar,
  children,
  rodape,
  z,
  onSubmit,
  trapFocus = true,
  contida,
  fecharAoClicarFora = true,
  movel = true,
  redimensionavel = true,
  className,
}: JanelaProps): ReactElement {
  const { t } = useT();
  const overlay = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const fecharRef = useRef(onFechar);
  const submitRef = useRef(onSubmit);
  fecharRef.current = onFechar;
  submitRef.current = onSubmit;
  const [rect, setRect] = useState<Retangulo | null>(null);
  const gesto = useRef<Gesto | null>(null);
  const ocupado = useRef(false);
  const limitesRef = useRef({ tamanho, min, max });
  limitesRef.current = { tamanho, min, max };

  const area = useCallback((): Area => ({ w: overlay.current?.clientWidth ?? 0, h: overlay.current?.clientHeight ?? 0 }), []);
  const limites = useCallback(() => limitesDe(limitesRef.current.tamanho, area(), limitesRef.current.min, limitesRef.current.max), [area]);

  /** Escreve a posição/tamanho nas variáveis CSS (a moldura só as usa com a classe `livre`). */
  const pintar = useCallback((r: Retangulo | null): void => {
    const el = caixa.current;
    if (!el) return;
    for (const [k, v] of [['--jx', r?.x], ['--jy', r?.y], ['--jw', r?.w], ['--jh', r?.h]] as const) {
      if (v === undefined) el.style.removeProperty(k);
      else el.style.setProperty(k, `${v}px`);
    }
  }, []);

  // Restaura a posição guardada (ajustada à tela de agora) antes da primeira pintura.
  useLayoutEffect(() => {
    if (id === undefined || estreita()) return;
    const salvo = carregarJanela(id);
    if (salvo) setRect(ajustar(salvo, limites(), area()));
  }, [id, area, limites]);
  useLayoutEffect(() => pintar(rect), [rect, pintar]);
  useLayoutEffect(() => {
    const el = overlay.current;
    if (el && z) el.style.setProperty('--jz', String(z));
  }, [z]);

  // A tela mudou de tamanho: a janela solta volta para dentro dela.
  useEffect(() => {
    const h = (): void => setRect((r) => (r ? ajustar(r, limites(), area()) : r));
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, [area, limites]);

  const manage = trapFocus;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = caixa.current;
    if (manage && box) {
      // No toque, focar o primeiro botão (o ✕) desenha um anel de foco sem utilidade; a própria janela recebe o foco.
      const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const alvo = box.querySelector<HTMLElement>('[data-autofocus]') ?? (coarse ? box : focaveis(box)[0]);
      alvo?.focus();
    }
    const h = (e: KeyboardEvent): void => {
      const itens = e.key === 'Tab' && box ? focaveis(box) : [];
      const ativo = document.activeElement;
      // Uma grade com valor em digitação (`data-digitando`) usa o Esc para cancelar o valor, não para fechar a janela.
      if (e.key === 'Escape' && ativo instanceof HTMLElement && ativo.dataset.digitando !== undefined) return;
      const acao = decidirTecla(e, {
        emSelect: e.target instanceof HTMLSelectElement,
        gerenciar: manage,
        temSubmit: submitRef.current !== undefined,
        nItens: itens.length,
        focoDentro: !!box && box.contains(ativo),
        focoNoPrimeiro: ativo === itens[0],
        focoNoUltimo: ativo === itens[itens.length - 1],
      });
      if (acao === null) return;
      if (acao !== 'focar-primeiro' && acao !== 'focar-ultimo') e.stopPropagation();
      if (acao !== 'fechar') e.preventDefault();
      if (acao === 'fechar') fecharRef.current();
      else if (acao === 'submeter') submitRef.current?.();
      else (acao === 'focar-primeiro' ? itens[0] : itens[itens.length - 1])?.focus();
    };
    window.addEventListener('keydown', h, true);
    return () => {
      window.removeEventListener('keydown', h, true);
      if (manage && opener && document.contains(opener)) opener.focus();
    };
  }, [manage]);

  const iniciar = (modo: Gesto['modo'], e: ReactPointerEvent<HTMLElement>): void => {
    if (e.button !== 0 || estreita()) return;
    if (modo === 'mover' && (e.target as HTMLElement).closest('button, input, select, textarea, a')) return;
    const win = caixa.current;
    const ov = overlay.current;
    if (!win || !ov) return;
    const b = win.getBoundingClientRect();
    const o = ov.getBoundingClientRect();
    const ini: Retangulo = { x: b.left - o.left, y: b.top - o.top, w: b.width, h: b.height };
    gesto.current = { modo, px: e.clientX, py: e.clientY, ini };
    ocupado.current = true;
    if (rect === null) setRect(ini);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const calcular = (e: ReactPointerEvent<HTMLElement>): Retangulo | null => {
    const g = gesto.current;
    if (!g) return null;
    const dx = e.clientX - g.px;
    const dy = e.clientY - g.py;
    return g.modo === 'mover' ? mover(g.ini, dx, dy, area()) : redimensionar(g.ini, g.modo, dx, dy, limites(), area());
  };
  const arrastar = (e: ReactPointerEvent<HTMLElement>): void => {
    const r = calcular(e);
    if (r) pintar(r);
  };
  const soltar = (e: ReactPointerEvent<HTMLElement>): void => {
    const r = calcular(e);
    gesto.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (r) {
      setRect(r);
      pintar(r);
      if (id !== undefined) guardarJanela(id, r);
    }
    // O clique sintetizado depois do arraste não pode contar como "clique no fundo".
    setTimeout(() => {
      ocupado.current = false;
    }, 0);
  };
  const gestos = (modo: Gesto['modo']) => ({ onPointerDown: (e: ReactPointerEvent<HTMLElement>) => iniciar(modo, e), onPointerMove: arrastar, onPointerUp: soltar, onPointerCancel: soltar });
  const restaurar = (): void => {
    setRect(null);
    if (id !== undefined) esquecerJanela(id);
  };

  return (
    <div
      ref={overlay}
      className={`overlay kit-ov${contida ? ' contida' : ''}`}
      onMouseDown={(e) => {
        if (fecharAoClicarFora && e.target === e.currentTarget && !ocupado.current) onFechar();
      }}
    >
      <div
        ref={caixa}
        className={`dialog kit-janela t-${tamanho}${rect ? ' livre' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        tabIndex={-1}
      >
        <div className={`dhead kit-jhead${movel ? ' movel' : ''}`} {...(movel ? { ...gestos('mover'), onDoubleClick: restaurar } : {})}>
          <h2>{titulo}</h2>
          {sub ? <span className="sub">{sub}</span> : null}
          <span className="kit-grow" />
          <button type="button" className="ibtn" onClick={onFechar} aria-label={t('kit_fechar')}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="dbody kit-jbody">{children}</div>
        {rodape ? <div className="dfoot kit-jfoot">{rodape}</div> : null}
        {redimensionavel ? DIRECOES.map((d) => <span key={d} className={`kit-jgrip g-${d}`} aria-hidden="true" {...gestos(d)} />) : null}
      </div>
    </div>
  );
}
