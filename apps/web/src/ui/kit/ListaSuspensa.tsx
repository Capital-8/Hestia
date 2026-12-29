import { useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { OpcaoSeletor } from '../SeletorEstavel.tsx';
import { cliqueEscolhe, indiceAposTecla, indicePorTexto, LISTA_FECHADA, posicionarLista, reduzirLista, type PosicaoLista } from './listaSuspensaOps.ts';
import { vars } from './vars.ts';
import './listaSuspensa.css';

export interface ListaSuspensaProps {
  id?: string;
  value: string;
  opcoes: readonly OpcaoSeletor[];
  onChange: (valor: string) => void;
  /** Nome acessível (a lista não tem texto de rótulo ao lado na barra). */
  ariaLabel: string;
  disabled?: boolean;
  /** Classe extra do gatilho (a aparência de cada barra). */
  className?: string;
  /** Recebe o foco inicial da janela (`[data-autofocus]` da `Janela`). */
  dataAutofocus?: boolean;
}

const ESPERA_BUSCA_MS = 700;

/**
 * Lista suspensa própria para as barras junto da borda da janela (barra de vista, rodapé). O `<select>` nativo do WebKitGTK abre
 * por cima do controle e, perto da borda inferior, o soltar do clique que abriu caía numa opção e a escolhia sozinho. Aqui:
 *  - gatilho (botão) e lista (`role="listbox"`) num portal, abaixo do gatilho quando cabe e ACIMA quando não, sempre na janela;
 *  - abre no CLIQUE completo do gatilho; uma opção só é escolhida por aperto + clique nela mesma, nunca pelo soltar da abertura;
 *  - teclado: setas, Home/End, Enter/Espaço escolhem, Esc fecha, digitar pula para a opção que começa com o texto;
 *  - clique fora, Esc, rolagem e redimensionamento fecham.
 */
export function ListaSuspensa({ id, value, opcoes, onChange, ariaLabel, disabled, className, dataAutofocus }: ListaSuspensaProps): ReactElement {
  const [estado, despachar] = useReducer(reduzirLista, LISTA_FECHADA);
  const [pos, setPos] = useState<PosicaoLista | null>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const busca = useRef({ texto: '', em: 0 });
  const idLista = useId();
  const atual = opcoes.findIndex((o) => o.valor === value);
  const rotuloAtual = atual >= 0 ? opcoes[atual]!.rotulo : '';

  const fechar = useCallback((devolverFoco: boolean): void => {
    despachar({ tipo: 'fechar' });
    setPos(null);
    if (devolverFoco) gatilho.current?.focus();
  }, []);
  const abrir = (): void => {
    if (disabled) return;
    despachar({ tipo: 'abrir', ativa: atual >= 0 ? atual : (indiceAposTecla(opcoes, -1, 'ArrowDown') ?? -1) });
  };
  const escolher = (i: number): void => {
    const o = opcoes[i];
    if (!o || o.desabilitada) return;
    fechar(true);
    if (o.valor !== value) onChange(o.valor);
  };

  // Posição: depois de montar a lista (precisa da altura real), antes de pintar. Foco na lista para o teclado.
  useLayoutEffect(() => {
    if (!estado.aberta || !gatilho.current || !lista.current) return;
    const g = gatilho.current.getBoundingClientRect();
    setPos(posicionarLista(g, { largura: lista.current.scrollWidth, altura: lista.current.scrollHeight }, { largura: window.innerWidth, altura: window.innerHeight }));
    lista.current.focus({ preventScroll: true });
  }, [estado.aberta]);

  // A opção ativa fica visível ao navegar pelo teclado.
  useEffect(() => {
    if (estado.aberta && pos) lista.current?.querySelector('[data-ativa="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [estado.aberta, estado.ativa, pos]);

  // Fora da lista: clique, rolagem da página e redimensionamento fecham.
  useEffect(() => {
    if (!estado.aberta) return undefined;
    const fora = (e: PointerEvent): void => {
      const alvo = e.target as Node | null;
      if (alvo && (lista.current?.contains(alvo) || gatilho.current?.contains(alvo))) return;
      fechar(false);
    };
    const rolou = (e: Event): void => {
      if (e.target instanceof Node && lista.current?.contains(e.target)) return;
      fechar(false);
    };
    const redim = (): void => fechar(false);
    document.addEventListener('pointerdown', fora, true);
    window.addEventListener('scroll', rolou, true);
    window.addEventListener('resize', redim);
    return () => {
      document.removeEventListener('pointerdown', fora, true);
      window.removeEventListener('scroll', rolou, true);
      window.removeEventListener('resize', redim);
    };
  }, [estado.aberta, fechar]);

  const noGatilho = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      abrir();
    } else if (e.key === 'Enter' || e.key === ' ') {
      // O clique sintético do botão abre; o atalho global não pode comer o Espaço.
      e.stopPropagation();
    }
  };

  const naLista = (e: KeyboardEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); fechar(true); return; }
    if (e.key === 'Tab') { fechar(false); return; }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (estado.ativa >= 0) escolher(estado.ativa);
      return;
    }
    const i = indiceAposTecla(opcoes, estado.ativa, e.key);
    if (i !== null) {
      e.preventDefault();
      if (i >= 0) despachar({ tipo: 'mover', ativa: i });
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const agora = e.timeStamp;
      const b = busca.current;
      b.texto = agora - b.em > ESPERA_BUSCA_MS ? e.key : b.texto + e.key;
      b.em = agora;
      const j = indicePorTexto(opcoes, b.texto.length > 1 ? estado.ativa - 1 : estado.ativa, b.texto);
      if (j >= 0) despachar({ tipo: 'mover', ativa: j });
    }
  };

  const estilo = pos ? vars({ '--ls-left': `${pos.left}px`, '--ls-top': `${pos.top}px`, '--ls-min': `${pos.minWidth}px`, '--ls-max': `${pos.maxHeight}px` }) : undefined;
  return (
    <>
      <button
        ref={gatilho}
        id={id}
        type="button"
        className={`kit-lsusp${className ? ` ${className}` : ''}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={estado.aberta}
        aria-controls={estado.aberta ? idLista : undefined}
        title={rotuloAtual || ariaLabel}
        data-autofocus={dataAutofocus ? '' : undefined}
        disabled={disabled}
        onClick={() => (estado.aberta ? fechar(false) : abrir())}
        onKeyDown={noGatilho}
      >
        <span className="kit-lsusp-texto">{rotuloAtual}</span>
      </button>
      {estado.aberta && createPortal(
        <div
          ref={lista}
          id={idLista}
          role="listbox"
          tabIndex={-1}
          aria-label={ariaLabel}
          aria-activedescendant={estado.ativa >= 0 ? `${idLista}-${estado.ativa}` : undefined}
          className={`kit-lsusp-lista${pos ? ` ${pos.lado}` : ''}`}
          data-pronta={pos ? '' : undefined}
          style={estilo}
          onKeyDown={naLista}
        >
          {opcoes.map((o, i) => (
            <div
              key={o.valor}
              id={`${idLista}-${i}`}
              role="option"
              aria-selected={i === atual}
              aria-disabled={o.desabilitada || undefined}
              data-ativa={i === estado.ativa}
              className={`kit-lsusp-item${i === atual ? ' atual' : ''}${i === estado.ativa ? ' ativa' : ''}${o.desabilitada ? ' desab' : ''}`}
              onPointerDown={(e) => { e.preventDefault(); despachar({ tipo: 'pressionar', indice: i }); }}
              onPointerEnter={() => { if (!o.desabilitada) despachar({ tipo: 'mover', ativa: i }); }}
              onClick={() => { if (cliqueEscolhe(estado, i, opcoes)) escolher(i); }}
            >
              {o.rotulo}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
