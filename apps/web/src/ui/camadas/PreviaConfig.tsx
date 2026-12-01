import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react';
import { useT } from '../../editor/i18n.ts';
import { safeGet, safeSet } from '../../editor/storage.ts';
import { lerLarguraGuardada, LARGURA_BARRA, limitarLarguraPrevia, modoPreviaConfig } from './previaConfigOps.ts';
import { vars } from '../kit/index.ts';
import { useLargura } from './useLargura.ts';
import './previaConfig.css';

export interface PreviaConfigProps {
  /** Campos e tabelas do diálogo. */
  config: ReactNode;
  /** Desenho do tipo (corte, perfil, esquema) e suas dicas. */
  previa: ReactNode;
  /** Lado da prévia quando há duas colunas. Padrão: direita. */
  ladoPrevia?: 'direita' | 'esquerda';
  /** Menor largura útil da configuração e da prévia (px); abaixo da soma, as colunas se empilham. */
  minConfig?: number;
  minPrevia?: number;
  /** Largura da configuração relativa à da prévia enquanto a barra não foi arrastada. Padrão 1,5. */
  proporcao?: number;
  /** Barra para o usuário mudar a largura da prévia (duas colunas). Com `chave`, a escolha é lembrada. */
  redimensionavel?: boolean;
  chave?: string;
  /** Empilhado: prévia antes da configuração (padrão: depois). */
  previaPrimeiro?: boolean;
  /** Altura máxima da prévia antes de rolar por dentro (CSS). */
  alturaMaxPrevia?: string;
  /** A prévia fica presa ao topo ao rolar a configuração (padrão). `false`: rola junto, sem altura máxima (prévia pequena). */
  fixa?: boolean;
  className?: string;
}

const PASSO_TECLADO = 16;

/**
 * Layout "prévia | configuração" dos diálogos de tipo: duas colunas, cada uma com mínimo próprio e rolagem própria (a prévia
 * fica à vista, presa ao topo, e nunca cobre a configuração); abaixo da largura em que as duas cabem, empilha. A decisão
 * é pela largura do contêiner, não da janela, porque o mesmo diálogo abre em tamanhos diferentes.
 */
export function PreviaConfig({
  config,
  previa,
  ladoPrevia = 'direita',
  minConfig = 360,
  minPrevia = 220,
  proporcao = 1.5,
  redimensionavel = false,
  chave,
  previaPrimeiro = false,
  alturaMaxPrevia,
  fixa = true,
  className,
}: PreviaConfigProps): ReactElement {
  const { t } = useT();
  const raiz = useRef<HTMLDivElement>(null);
  const largura = useLargura(raiz);
  const mins = { minConfig, minPrevia };
  const modo = modoPreviaConfig(largura, mins);
  const chaveArmazenada = chave ? `hestia.previa.${chave}` : null;
  const [px, setPx] = useState<number | null>(() => (chaveArmazenada ? lerLarguraGuardada(safeGet(chaveArmazenada)) : null));
  const [arrastando, setArrastando] = useState(false);
  const comBarra = redimensionavel && modo === 'lado';
  const barra = comBarra ? LARGURA_BARRA : 0;
  const efetiva = comBarra && px !== null && largura > 0 ? limitarLarguraPrevia(largura, px, mins, barra) : null;

  const gravar = (v: number | null): void => {
    setPx(v);
    if (chaveArmazenada && v !== null) safeSet(chaveArmazenada, String(v));
  };
  const larguraAtualPrevia = (): number => raiz.current?.querySelector<HTMLElement>('.pc-previa')?.getBoundingClientRect().width ?? minPrevia;
  const iniciar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setArrastando(true);
  };
  const arrastar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!arrastando || !raiz.current) return;
    const r = raiz.current.getBoundingClientRect();
    const novo = ladoPrevia === 'direita' ? r.right - e.clientX : e.clientX - r.left;
    setPx(limitarLarguraPrevia(largura, novo, mins, barra));
  };
  const soltar = (): void => {
    if (!arrastando) return;
    setArrastando(false);
    gravar(px);
  };
  const tecla = (e: KeyboardEvent<HTMLDivElement>): void => {
    const sinal = ladoPrevia === 'direita' ? -1 : 1;
    const base = efetiva ?? larguraAtualPrevia();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      gravar(limitarLarguraPrevia(largura, base + (e.key === 'ArrowLeft' ? sinal : -sinal) * PASSO_TECLADO, mins, barra));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      gravar(limitarLarguraPrevia(largura, e.key === 'Home' ? minPrevia : Number.MAX_SAFE_INTEGER, mins, barra));
    }
  };

  const esquerda = ladoPrevia === 'esquerda' && modo === 'lado';
  const primeiro = esquerda || (modo === 'empilhado' && previaPrimeiro);
  const colunaConfig = efetiva !== null ? `minmax(${minConfig}px, 1fr)` : `minmax(${minConfig}px, ${proporcao}fr)`;
  const colunaPrevia = efetiva !== null ? `${efetiva}px` : `minmax(${minPrevia}px, 1fr)`;
  const colunas = (esquerda ? [colunaPrevia, comBarra ? `${LARGURA_BARRA}px` : '', colunaConfig] : [colunaConfig, comBarra ? `${LARGURA_BARRA}px` : '', colunaPrevia]).filter(Boolean).join(' ');
  const estilo: CSSProperties = {
    ...(modo === 'lado' ? vars({ '--pc-colunas': colunas }) : {}),
    ...(alturaMaxPrevia ? vars({ '--pc-altura-previa': alturaMaxPrevia }) : {}),
  };
  const colConfig = <div className="pc-config">{config}</div>;
  const colPrevia = <div className={`pc-previa${fixa ? '' : ' solta'}`}>{previa}</div>;
  const separador = comBarra ? (
    <div
      className={`pc-barra${arrastando ? ' on' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('dlt_a11y_resize_preview')}
      aria-valuemin={minPrevia}
      aria-valuenow={efetiva ?? undefined}
      tabIndex={0}
      onPointerDown={iniciar}
      onPointerMove={arrastar}
      onPointerUp={soltar}
      onPointerCancel={() => setArrastando(false)}
      onKeyDown={tecla}
      onDoubleClick={() => {
        setPx(null);
        if (chaveArmazenada) safeSet(chaveArmazenada, '');
      }}
    />
  ) : null;

  return (
    <div
      ref={raiz}
      className={`pc${comBarra ? ' com-barra' : ''}${className ? ` ${className}` : ''}`}
      data-modo={modo}
      style={estilo}
    >
      {primeiro ? colPrevia : colConfig}
      {separador}
      {primeiro ? colConfig : colPrevia}
    </div>
  );
}
