import { useMemo, type ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { previewMiniatureSvg } from './dialogs/openingType/previewViews.ts';
import {
  ceilingTypeThickness,
  floorTypeThickness,
  footingShapeDims,
  roofTypeThickness,
  slabTypeThickness,
  wallThicknessOf,
  type BeamType,
  type CeilingType,
  type ColumnType,
  type DimensionStyle,
  type FloorType,
  type FootingType,
  type LineStyle,
  type Material,
  type OpeningType,
  type PoolType,
  type RampType,
  type RoofType,
  type SlabType,
  type StairType,
  type TagFamily,
  type TipoGuardaCorpo,
  type TipoBrise,
  type WallType,
} from '@hestia/model';
import { FloorSectionPreview } from './dialogs/FloorSectionPreview.tsx';
import { RampSectionPreview } from './dialogs/RampSectionPreview.tsx';
import { RoofSectionPreview } from './dialogs/RoofSectionPreview.tsx';
import { SectionPreview } from './dialogs/SectionPreview.tsx';
import { DimensionStylePreview } from './dialogs/dimensionStylePreview.tsx';
import { LineTypePreview } from './dialogs/LineTypePreview.tsx';
import { TagFamilyPreview } from './dialogs/TagFamilyPreview.tsx';
import { formatQuantity, type ResolvedUnits } from '@hestia/model';
import { useUnits } from './useUnits.ts';
import { SlabSectionPreview } from './dialogs/SlabSectionPreview.tsx';
import { StairSectionPreview } from './dialogs/StairSectionPreview.tsx';
import { MiniaturaEspecie } from './vegetacao/MiniaturaEspecie.tsx';
import { MINIATURA_LG, MINIATURA_SM } from './miniaturas.ts';

/** Tipo a desenhar, com o que cada desenho precisa. Os materiais valem para as camadas (parede, piso, laje, forro, telhado). */
export type PreviewSubject =
  | { kind: 'wall'; type: WallType; materials: Record<string, Material> }
  | { kind: 'floor'; type: FloorType; materials: Record<string, Material> }
  | { kind: 'slab'; type: SlabType; materials: Record<string, Material> }
  | { kind: 'ceiling'; type: CeilingType; materials: Record<string, Material> }
  | { kind: 'roof'; type: RoofType; materials: Record<string, Material> }
  | { kind: 'stair'; type: StairType }
  | { kind: 'ramp'; type: RampType }
  /** Materiais do projeto: só as informações da lista/cartão usam (nome do material e do vidro). */
  | { kind: 'door' | 'window'; type: OpeningType; materials?: Record<string, Material> }
  /** Tipo de guarda-corpo: a miniatura desenha a elevação do tipo (altura, trilhos, corrimãos e preenchimento). */
  | { kind: 'railing'; type: TipoGuardaCorpo }
  /** Família de cota: a miniatura desenha a cota com o estilo da família (sem tipo nem código). */
  | { kind: 'dimension'; style: DimensionStyle }
  | { kind: 'line'; type: LineStyle }
  /** Família de etiqueta: a miniatura desenha o contorno, o fundo e o modelo preenchido. */
  | { kind: 'tag'; family: TagFamily }
  | { kind: 'pool'; type: PoolType }
  | { kind: 'brise'; type: TipoBrise }
  | { kind: 'column'; type: ColumnType }
  | { kind: 'beam'; type: BeamType }
  | { kind: 'footing'; type: FootingType }
  /** Espécie de vegetação com as medidas iniciais no projeto. */
  | { kind: 'vegetacao'; type: { id: string; code: string; altura: number; copa: number } };



/** Código do tipo (P-02, PA-14…), ou null quando o tipo não tem código. */
function codeOf(s: PreviewSubject): string | null {
  if (s.kind === 'dimension' || s.kind === 'tag' || s.kind === 'line') return null;
  const c = s.type.code;
  return c ? c : null;
}

/** Texto do canto inferior direito: dimensões da abertura ou espessura total das camadas. A escada não tem. */
function dimsOf(s: PreviewSubject, units: ResolvedUnits): string | null {
  switch (s.kind) {
    case 'door':
    case 'window':
      return `${formatQuantity(units, 'length', s.type.width, { withUnit: false })} × ${formatQuantity(units, 'length', s.type.height)}`;
    case 'wall':
      return formatQuantity(units, 'smallLength', wallThicknessOf(s.type));
    case 'floor':
      return formatQuantity(units, 'smallLength', floorTypeThickness(s.type));
    case 'slab':
      return formatQuantity(units, 'smallLength', slabTypeThickness(s.type));
    case 'ceiling':
      return formatQuantity(units, 'smallLength', ceilingTypeThickness(s.type));
    case 'roof':
      return formatQuantity(units, 'smallLength', roofTypeThickness(s.type));
    case 'column':
      if (s.type.shape === 'round') {
        return `Ø ${formatQuantity(units, 'smallLength', s.type.width)}`;
      }
      return `${formatQuantity(units, 'smallLength', s.type.width, { withUnit: false })} × ${formatQuantity(units, 'smallLength', s.type.depth)}`;
    case 'beam':
      return `${formatQuantity(units, 'smallLength', s.type.width, { withUnit: false })} × ${formatQuantity(units, 'smallLength', s.type.depth)}`;
    case 'footing':
      return `${formatQuantity(units, 'length', s.type.width, { withUnit: false })} × ${formatQuantity(units, 'length', s.type.length, { withUnit: false })} × ${formatQuantity(units, 'smallLength', s.type.thickness)}`;
    case 'pool':
      return `${formatQuantity(units, 'length', s.type.defaultWidth, { withUnit: false })} × ${formatQuantity(units, 'length', s.type.defaultLength)}`;
    case 'brise':
      return `${formatQuantity(units, 'smallLength', s.type.secaoRipas.largura, { withUnit: false })} × ${formatQuantity(units, 'smallLength', s.type.secaoRipas.espessura)}`;
    case 'vegetacao':
      return `${formatQuantity(units, 'length', s.type.altura, { withUnit: false })} × ${formatQuantity(units, 'length', s.type.copa)}`;
    case 'stair':
    case 'ramp':
    case 'railing':
    case 'dimension':
    case 'tag':
    case 'line':
      return null;
  }
}

/** Tamanho da miniatura: a pequena do botão do seletor e a grande das listas/galerias. */
export type ThumbSize = 'sm' | 'lg';

/** Desenho do tipo: reaproveita os cortes das abas dos diálogos; porta e janela são a elevação do modelo único. */
function Drawing({ subject, compact = false, thumbSize }: { subject: PreviewSubject; compact?: boolean; thumbSize?: ThumbSize }): ReactElement {
  switch (subject.kind) {
    case 'wall':
      return <SectionPreview type={subject.type} materials={subject.materials} />;
    case 'floor':
      return <FloorSectionPreview type={subject.type} materials={subject.materials} />;
    case 'slab':
      return <SlabSectionPreview type={subject.type} materials={subject.materials} />;
    case 'ceiling':
      return <SlabSectionPreview type={subject.type} materials={subject.materials} />;
    case 'roof':
      return <RoofSectionPreview type={subject.type} materials={subject.materials} />;
    case 'stair':
      // Na miniatura só o desenho: a prévia do diálogo tem abas e legenda, que ali sairiam espremidas.
      return compact ? <SubidaThumb degraus={4} /> : <StairSectionPreview type={subject.type} />;
    case 'ramp':
      return compact ? <SubidaThumb degraus={0} /> : <RampSectionPreview type={subject.type} />;
    case 'railing':
      return <RailingThumb type={subject.type} />;
    case 'dimension':
      return <DimensionStylePreview style={subject.style} />;
    case 'line':
      return <LineTypePreview type={subject.type} compact={compact} />;
    case 'tag':
      return <TagFamilyPreview family={subject.family} compact />;
    case 'pool':
      return <PoolThumb type={subject.type} />;
    case 'brise':
      return <BriseThumb type={subject.type} />;
    case 'column':
      return <ColumnDrawing t={subject.type} />;
    case 'beam':
      return <BeamDrawing t={subject.type} />;
    case 'footing':
      return <FootingDrawing t={subject.type} />;
    case 'vegetacao':
      return <MiniaturaEspecie especieId={subject.type.id} />;
    case 'door':
    case 'window':
      return <OpeningDrawing t={subject.type} compact={compact} thumbSize={thumbSize} />;
  }
}

/** Tipo com forma de vão que não é retangular: a miniatura vem do modelo do motor, não do desenho esquemático. */
export const temForma = (t: Pick<OpeningType, 'shape'>): boolean => t.shape !== undefined && t.shape.kind !== 'rect';

/**
 * Elevação de um tipo de porta/janela: o MESMO pipeline da prévia do diálogo (projeto mínimo + seção, modelo único do
 * motor). A miniatura usa o visual sombreado para levar a cor real do batente, da folha e do vidro (por `glassKind`), e
 * o enquadramento/traço próprios do tamanho alvo. Forma, plano, folhas, divisões, bandeira, composição e soleira já vêm
 * do modelo. Em cache por assinatura visual do tipo.
 */
function OpeningDrawing({ t, compact, thumbSize }: { t: OpeningType; compact: boolean; thumbSize?: ThumbSize }): ReactElement {
  const { lang } = useT();
  const small = thumbSize === 'sm';
  const width = compact ? (small ? MINIATURA_SM.largura : MINIATURA_LG.largura) : 200;
  const height = compact ? (small ? MINIATURA_SM.altura : MINIATURA_LG.altura) : 120;
  const svg = useMemo(() => {
    try {
      // Sem <title>: o nome do tipo já está ao lado e o título entraria no texto do botão da lista.
      return previewMiniatureSvg(t, width, height, lang, {
        visual: 'shaded',
        margin: compact ? (small ? 0.1 : 0.12) : 0.3,
        strokeScale: compact ? (small ? 0.6 : 0.7) : 1,
      }).replace(/<title>[^<]*<\/title>/, '');
    } catch {
      return '';
    }
  }, [t, lang, width, height, compact, small]);
  const shaped = temForma(t);
  // A classe `rv-shaped` continua marcando só os vãos com forma (testes e estilo); os retangulares usam `rv-mini`.
  return (
    <span
      className={shaped ? 'rv-shaped' : 'rv-mini'}
      data-shape={shaped ? t.shape?.kind : undefined}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Prévia da paleta e do diálogo: fundo claro nos dois temas, código no canto inferior esquerdo e dimensões à direita. */
export function TypePreview({ subject }: { subject: PreviewSubject }): ReactElement {
  const units = useUnits();
  const code = codeOf(subject);
  const dims = dimsOf(subject, units);
  return (
    <div className="rv-preview">
      <Drawing subject={subject} />
      {code ? <span className="chip">{code}</span> : null}
      {dims ? <span className="dims">{dims}</span> : null}
    </div>
  );
}

/**
 * Miniatura do tipo, usada no botão do seletor (pequena) e na lista/galerias (grande). Decorativa: o nome do tipo vem ao lado.
 * Os tamanhos vêm de `miniaturas.ts`, os mesmos das variáveis CSS `--thumb-sm-*`/`--thumb-lg-*`.
 */
export function TypeThumb({ subject, size = 'lg' }: { subject: PreviewSubject; size?: ThumbSize }): ReactElement {
  return (
    <span className={`rv-thumb rv-thumb-${size}`} aria-hidden="true">
      <Drawing subject={subject} compact thumbSize={size} />
    </span>
  );
}

/** Tamanho em pixels de cada miniatura; os mesmos números das variáveis CSS `--thumb-*`. */
export const TAMANHO_MINIATURA: Record<ThumbSize, { largura: number; altura: number }> = {
  sm: MINIATURA_SM,
  lg: MINIATURA_LG,
};

/** Desenho do tipo em tamanho de leitura, para o cartão de detalhes (sem o chip de código e as dimensões). */
export function TypeDrawing({ subject }: { subject: PreviewSubject }): ReactElement {
  return <Drawing subject={subject} />;
}

/** Miniatura de escada (degraus) ou de rampa (plano inclinado) em corte, com a laje paralela embaixo. */
function SubidaThumb({ degraus }: { degraus: number }): ReactElement {
  const topo = degraus
    ? Array.from({ length: degraus }, (_, i) => `L${16 + i * 22} ${54 - i * 12} L${38 + i * 22} ${54 - i * 12}`).join(' ')
    : 'L104 18';
  return (
    <svg viewBox="0 0 120 80" width="100%" height="100%" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <path d={`M16 66 ${topo} L104 ${degraus ? 34 : 32} L36 72 L16 72 Z`} fill="#c9d1d9" stroke="#1a202c" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** Miniatura esquemática do brise: ripas verticais ou horizontais do tipo. */
function BriseThumb({ type }: { type: TipoBrise }): ReactElement {
  const W = 120, H = 80;
  const n = type.direcaoRipas === 'vertical' ? 10 : 6;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <g stroke="currentColor" fill="none">
        <line x1="8" y1="72" x2="112" y2="72" strokeOpacity="0.5" />
        {Array.from({ length: n }, (_, i) => {
          if (type.direcaoRipas === 'vertical') {
            const x = 12 + (i * 96) / Math.max(1, n - 1);
            return <line key={i} x1={x} y1="10" x2={x} y2="72" strokeWidth="2" />;
          }
          const y = 14 + (i * 56) / Math.max(1, n - 1);
          return <line key={i} x1="8" y1={y} x2="112" y2={y} strokeWidth="2" />;
        })}
      </g>
    </svg>
  );
}

/** Miniatura esquemática da piscina: borda, água e profundidade do tipo. */
function PoolThumb({ type }: { type: PoolType }): ReactElement {
  return (
    <svg viewBox="0 0 120 80" width="100%" height="100%" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <rect x="10" y="18" width="100" height="44" rx="14" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="18" y="25" width="84" height="30" rx="9" fill="currentColor" fillOpacity="0.16" />
      <path d="M22 37q8-5 16 0t16 0 16 0 16 0 16 0" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M34 62v8M86 62v8M34 70h52" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <text x="60" y="76" textAnchor="middle" className="ic-tx">{type.code}</text>
    </svg>
  );
}

/** Elevação esquemática do guarda-corpo para a miniatura: um vão com postes, trilhos, corrimãos e preenchimento. */
function RailingThumb({ type }: { type: TipoGuardaCorpo }): ReactElement {
  const W = 120;
  const H = 80;
  const BASE = 74;
  const X0 = 8;
  const X1 = 112;
  const s = (BASE - 6) / Math.max(type.altura, 0.3);
  const sx = (X1 - X0) / 2.4;
  const y = (h: number): number => BASE - h * s;
  const painel = type.preenchimentos.some((p) => p.tipo === 'painel');
  const balaustre = type.preenchimentos.find((p) => p.tipo === 'balaustres');
  const passo = balaustre && balaustre.tipo === 'balaustres' ? Math.max(3, balaustre.periodo * sx) : 0;
  const balaustres: ReactElement[] = [];
  if (balaustre && balaustre.tipo === 'balaustres') {
    for (let x = X0 + passo, n = 0; x < X1 && n < 80; x += passo, n++) {
      balaustres.push(<line key={`b-${n}`} x1={x} y1={BASE} x2={x} y2={y(type.altura)} strokeWidth={1} />);
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <g stroke="currentColor" fill="none">
        <line x1={0} y1={BASE} x2={W} y2={BASE} strokeOpacity={0.5} />
        {painel ? <rect x={X0} y={y(type.altura)} width={X1 - X0} height={BASE - y(type.altura)} fill="currentColor" fillOpacity={0.12} strokeOpacity={0.4} /> : null}
        {balaustres}
        {type.trilhos.map((tr, i) => (
          <line key={`t-${i}`} x1={X0} y1={y(tr.altura)} x2={X1} y2={y(tr.altura)} strokeWidth={1.5} strokeDasharray="3 2" />
        ))}
        {type.corrimaos.map((c, i) => (
          <line key={`c-${i}`} x1={X0} y1={y(c.altura)} x2={X1} y2={y(c.altura)} strokeWidth={2.5} strokeLinecap="round" />
        ))}
        <line x1={X0} y1={BASE} x2={X0} y2={y(type.altura)} strokeWidth={2.5} />
        <line x1={X1} y1={BASE} x2={X1} y2={y(type.altura)} strokeWidth={2.5} />
      </g>
    </svg>
  );
}

function ColumnDrawing({ t }: { t: ColumnType }): ReactElement {
  const maxDim = Math.max(t.width, t.depth, 0.05);
  const s = 64 / maxDim;
  const w = t.width * s;
  const d = t.depth * s;
  const x0 = 100 - w / 2;
  const y0 = 60 - d / 2;
  if (t.shape === 'round') {
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <circle cx={100} cy={60} r={Math.max(4, w / 2)} fill="#94a3b8" stroke="#334155" strokeWidth={1.5} />
      </svg>
    );
  }
  if (t.shape === 'i-section') {
    const tf = (t.flangeThickness ?? t.depth * 0.1) * s;
    const tw = (t.webThickness ?? t.width * 0.1) * s;
    const hw = w / 2;
    const hd = d / 2;
    const htw = tw / 2;
    const path = `M${100 - hw},${60 - hd} H${100 + hw} V${60 - hd + tf} H${100 + htw} V${60 + hd - tf} H${100 + hw} V${60 + hd} H${100 - hw} V${60 + hd - tf} H${100 - htw} V${60 - hd + tf} H${100 - hw} Z`;
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <path d={path} fill="#64748b" stroke="#1e293b" strokeWidth={1.5} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
      <rect x={x0} y={y0} width={w} height={d} fill="#94a3b8" stroke="#334155" strokeWidth={1.5} />
    </svg>
  );
}

function BeamDrawing({ t }: { t: BeamType }): ReactElement {
  const maxDim = Math.max(t.width, t.depth, 0.05);
  const s = 64 / maxDim;
  const w = t.width * s;
  const d = t.depth * s;
  const x0 = 100 - w / 2;
  const y0 = 60 - d / 2;
  if (t.shape === 'i-section') {
    const tf = (t.flangeThickness ?? t.depth * 0.1) * s;
    const tw = (t.webThickness ?? t.width * 0.1) * s;
    const hw = w / 2;
    const hd = d / 2;
    const htw = tw / 2;
    const path = `M${100 - hw},${60 - hd} H${100 + hw} V${60 - hd + tf} H${100 + htw} V${60 + hd - tf} H${100 + hw} V${60 + hd} H${100 - hw} V${60 + hd - tf} H${100 - htw} V${60 - hd + tf} H${100 - hw} Z`;
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <path d={path} fill="#64748b" stroke="#1e293b" strokeWidth={1.5} />
      </svg>
    );
  }
  if (t.shape === 't-section') {
    const fw = (t.flangeWidth ?? t.width) * s;
    const tf = (t.flangeThickness ?? t.depth * 0.2) * s;
    const tw = (t.webThickness ?? t.width * 0.3) * s;
    const hfw = fw / 2;
    const htw = tw / 2;
    const hd = d / 2;
    const path = `M${100 - hfw},${60 - hd} H${100 + hfw} V${60 - hd + tf} H${100 + htw} V${60 + hd} H${100 - htw} V${60 - hd + tf} H${100 - hfw} Z`;
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <path d={path} fill="#94a3b8" stroke="#334155" strokeWidth={1.5} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
      <rect x={x0} y={y0} width={w} height={d} fill="#94a3b8" stroke="#334155" strokeWidth={1.5} />
    </svg>
  );
}

function FootingDrawing({ t }: { t: FootingType }): ReactElement {
  const dims = footingShapeDims(t);
  const maxDim = Math.max(t.width, t.length, 0.1);
  const s = 64 / maxDim;
  const w = t.width * s;
  const l = t.length * s;
  const x0 = 100 - w / 2;
  const y0 = 60 - l / 2;
  if (dims.shape === 'blocoEstaca') {
    const r = Math.max(2.5, Math.min(0.15 * s, Math.min(w, l) * 0.45));
    const piles = t.piles ?? [];
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <rect x={x0} y={y0} width={w} height={l} fill="#e2e8f0" stroke="#475569" strokeWidth={1.5} />
        {piles.map((pl, i) => (
          <circle
            key={pl.id ?? i}
            cx={100 + pl.x * s}
            cy={60 + pl.y * s}
            r={r}
            fill="#94a3b8"
            stroke="#334155"
            strokeWidth={1}
          />
        ))}
      </svg>
    );
  }
  if (dims.shape === 'piramidal') {
    const tw = dims.topWidth * s;
    const tl = dims.topLength * s;
    const tx0 = 100 - tw / 2;
    const ty0 = 60 - tl / 2;
    return (
      <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
        <rect x={x0} y={y0} width={w} height={l} fill="#e2e8f0" stroke="#475569" strokeWidth={1.5} />
        <rect x={tx0} y={ty0} width={tw} height={tl} fill="#cbd5e1" stroke="#334155" strokeWidth={1} />
        <line x1={x0} y1={y0} x2={tx0} y2={ty0} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
        <line x1={x0 + w} y1={y0} x2={tx0 + tw} y2={ty0} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
        <line x1={x0 + w} y1={y0 + l} x2={tx0 + tw} y2={ty0 + tl} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
        <line x1={x0} y1={y0 + l} x2={tx0} y2={ty0 + tl} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
      </svg>
    );
  }
  const pw = w * 0.35;
  const pl = l * 0.35;
  const px0 = 100 - pw / 2;
  const py0 = 60 - pl / 2;
  return (
    <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid meet" role="img">
      <rect x={x0} y={y0} width={w} height={l} fill="#e2e8f0" stroke="#475569" strokeWidth={1.5} />
      <rect x={px0} y={py0} width={pw} height={pl} fill="#94a3b8" stroke="#334155" strokeWidth={1} />
      <line x1={x0} y1={y0} x2={px0} y2={py0} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
      <line x1={x0 + w} y1={y0} x2={px0 + pw} y2={py0} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
      <line x1={x0 + w} y1={y0 + l} x2={px0 + pw} y2={py0 + pl} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
      <line x1={x0} y1={y0 + l} x2={px0} y2={py0 + pl} stroke="#64748b" strokeWidth={0.8} strokeDasharray="3 2" />
    </svg>
  );
}
