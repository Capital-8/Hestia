/* eslint-disable max-lines -- prévia SVG interativa e miniaturas dos modelos prontos no mesmo módulo. */
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react';
import type { ArmaduraDef, ArmaduraFace, ArmaduraPapel } from '@hestia/model';
import { useT } from '../editor/i18n.ts';
import { Botao } from './kit/index.ts';
import type { TipoArmaduraUI } from './SecaoArmadura.tsx';

interface ArmaduraPreviaProps {
  tipo: TipoArmaduraUI;
  regras: readonly ArmaduraDef[];
  selecionada: number;
  resumos?: readonly string[];
  disabled?: boolean;
  onSelecionar: (indice: number) => void;
  onFace: (indice: number, face: ArmaduraFace) => void;
  onCamada?: (indice: number, camada: number) => void;
}

/** Faces oferecidas para a regra conforme o elemento e o papel (pilar: 4 faces + cantos + perímetro; viga: pele nas laterais). */
export function facesDaRegra(tipo: TipoArmaduraUI, papel: ArmaduraPapel): readonly ArmaduraFace[] {
  if (tipo === 'column') return ['A', 'B', 'C', 'D', 'cantos', 'ambas'];
  if (tipo === 'beam') {
    if (papel === 'pele') return ['laterais', 'lateralA', 'lateralB'];
    return ['superior', 'inferior', 'ambas'];
  }
  if (tipo === 'wall') return ['A', 'B', 'ambas', 'faces'];
  if (tipo === 'footing' || tipo === 'floor' || tipo === 'slab') return ['inferior', 'superior', 'ambas'];
  return ['ambas', 'faces'];
}

const ROTULO_FACE: Record<ArmaduraFace, string> = {
  A: 'arm_face_A',
  B: 'arm_face_B',
  C: 'arm_face_C',
  D: 'arm_face_D',
  ambas: 'arm_face_ambas',
  inferior: 'arm_face_inferior',
  superior: 'arm_face_superior',
  faces: 'arm_face_faces',
  cantos: 'arm_face_cantos',
  lateralA: 'arm_face_lateralA',
  lateralB: 'arm_face_lateralB',
  laterais: 'arm_face_laterais',
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const qtyDe = (r: ArmaduraDef, fallback: number): number => {
  if (typeof r.quantidade === 'number' && Number.isFinite(r.quantidade)) return clamp(Math.round(r.quantidade), 1, 12);
  return fallback;
};
const nPorEspacamento = (r: ArmaduraDef, vaoM: number, min = 2, max = 9): number => {
  if (typeof r.quantidade === 'number' && Number.isFinite(r.quantidade)) return clamp(Math.round(r.quantidade), 1, max);
  const sp = typeof r.espacamentoCm === 'number' && r.espacamentoCm > 0 ? r.espacamentoCm / 100 : 0.15;
  return clamp(Math.round(vaoM / Math.max(0.01, sp)) + 1, min, max);
};

function pontosPerimetro(x: number, y: number, w: number, h: number, count: number): Array<{ x: number; y: number }> {
  const n = Math.max(1, count);
  if (n === 1) return [{ x: x + w / 2, y: y + h / 2 }];
  const per = 2 * (w + h);
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    let d = (per * i) / n;
    if (d <= w) out.push({ x: x + d, y });
    else if ((d -= w) <= h) out.push({ x: x + w, y: y + d });
    else if ((d -= h) <= w) out.push({ x: x + w - d, y: y + h });
    else {
      d -= w;
      out.push({ x, y: y + h - d });
    }
  }
  return out;
}

function classesLinha(papel: ArmaduraPapel, indice: number, selecionada: number, extra = ''): string {
  return `arm-svg-line arm-svg-c-${papel}${indice === selecionada ? ' arm-svg-sel' : ''}${extra ? ` ${extra}` : ''}`;
}

function eventosSelecao(
  indice: number,
  disabled: boolean | undefined,
  onSelecionar: (i: number) => void,
  rotulo?: string,
): {
  role: 'button';
  tabIndex: number;
  'aria-label': string | undefined;
  onClick: () => void;
  onKeyDown: (e: ReactKeyboardEvent<SVGGElement>) => void;
} {
  return {
    role: 'button',
    tabIndex: disabled ? -1 : 0,
    'aria-label': rotulo,
    onClick: () => {
      if (!disabled) onSelecionar(indice);
    },
    onKeyDown: (e) => {
      if (disabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelecionar(indice);
      }
    },
  };
}

interface FormaProps {
  regras: readonly ArmaduraDef[];
  selecionada: number;
  resumos?: readonly string[];
  disabled?: boolean;
  onSelecionar: (indice: number) => void;
  onFace: (indice: number, face: ArmaduraFace) => void;
}

function eventosFace(
  face: ArmaduraFace,
  ativo: ArmaduraDef | undefined,
  tipo: 'column' | 'beam',
  disabled: boolean | undefined,
  indice: number,
  rotulo: string,
  onFace: (indice: number, face: ArmaduraFace) => void,
): {
  role?: 'button';
  tabIndex?: number;
  'aria-label'?: string;
  onClick?: () => void;
  onKeyDown?: (e: ReactKeyboardEvent<SVGGElement>) => void;
} {
  if (!ativo || disabled || !facesDaRegra(tipo, ativo.papel).includes(face)) return {};
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': rotulo,
    onClick: () => onFace(indice, face),
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onFace(indice, face);
      }
    },
  };
}

function FormaColuna({ regras, selecionada, resumos, disabled, onSelecionar, onFace }: FormaProps): ReactElement {
  const x = 46;
  const y = 16;
  const w = 68;
  const h = 118;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const ativo = regras[selecionada];
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'column', disabled, selecionada, rotulo, onFace);
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" />
      <g {...faceEv('A', 'A')}>
        <text x={x - 12} y={cy} className="arm-svg-face-label arm-svg-face-g">A</text>
      </g>
      <g {...faceEv('B', 'B')}>
        <text x={x + w + 12} y={cy} className="arm-svg-face-label arm-svg-face-g">B</text>
      </g>
      <g {...faceEv('C', 'C')}>
        <text x={cx} y={y + h + 11} className="arm-svg-face-label arm-svg-face-g">C</text>
      </g>
      <g {...faceEv('D', 'D')}>
        <text x={cx} y={y - 7} className="arm-svg-face-label arm-svg-face-g">D</text>
      </g>
      {regras.map((r, i) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        if (r.papel === 'estribo') {
          return (
            <g key={i} {...ev}>
              <rect x={x + 6} y={y + 6} width={w - 12} height={h - 12} rx={9} className={classesLinha('estribo', i, selecionada, 'arm-svg-estribo')} />
            </g>
          );
        }
        if (r.papel !== 'longitudinal') return null;
        const n = qtyDe(r, 4);
        const camada = r.camada ?? 0;
        const inset = 8 + Math.min(5, camada) * 4;
        const pontos: Array<{ x: number; y: number }> = [];
        const face = r.face;
        const linhaX = (px: number) => {
          const nL = Math.max(1, qtyDe(r, 4));
          const pad = 11;
          if (nL === 1) return pontos.push({ x: px, y: cy });
          for (let k = 0; k < nL; k++) pontos.push({ x: px, y: y + pad + ((h - 2 * pad) * k) / (nL - 1) });
        };
        const linhaY = (py: number) => {
          const nL = Math.max(1, qtyDe(r, 4));
          const pad = 11;
          if (nL === 1) return pontos.push({ x: cx, y: py });
          for (let k = 0; k < nL; k++) pontos.push({ x: x + pad + ((w - 2 * pad) * k) / (nL - 1), y: py });
        };
        if (face === 'A') linhaX(x + inset);
        else if (face === 'B') linhaX(x + w - inset);
        else if (face === 'C') linhaY(y + h - inset);
        else if (face === 'D') linhaY(y + inset);
        else if (face === 'cantos') {
          const off = inset + 2;
          pontos.push({ x: x + off, y: y + off }, { x: x + w - off, y: y + off }, { x: x + w - off, y: y + h - off }, { x: x + off, y: y + h - off });
        } else {
          pontos.push(...pontosPerimetro(x + inset, y + inset, w - 2 * inset, h - 2 * inset, n));
        }
        return (
          <g key={i} {...ev}>
            {pontos.map((p, k) => (
              <circle key={k} cx={p.x} cy={p.y} r={selecionada === i ? 3.1 : 2.5} className={`arm-svg-dot arm-svg-c-${r.papel}${selecionada === i ? ' arm-svg-sel' : ''}`} />
            ))}
          </g>
        );
      })}
    </>
  );
}

function FormaViga({ regras, selecionada, resumos, disabled, onSelecionar, onFace }: FormaProps): ReactElement {
  const x = 52;
  const y = 18;
  const w = 56;
  const h = 114;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const ativo = regras[selecionada];
  const faceEv = (face: ArmaduraFace, rotulo: string) =>
    eventosFace(face, ativo, 'beam', disabled, selecionada, rotulo, onFace);
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" />
      <g {...faceEv('superior', 'S')}>
        <text x={cx} y={y - 7} className="arm-svg-face-label arm-svg-face-g">S</text>
      </g>
      <g {...faceEv('inferior', 'I')}>
        <text x={cx} y={y + h + 12} className="arm-svg-face-label arm-svg-face-g">I</text>
      </g>
      <g {...faceEv('lateralA', 'L')}>
        <text x={x - 10} y={cy} className="arm-svg-face-label arm-svg-face-g">L</text>
      </g>
      <g {...faceEv('lateralB', 'R')}>
        <text x={x + w + 10} y={cy} className="arm-svg-face-label arm-svg-face-g">R</text>
      </g>
      {regras.map((r, i) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        if (r.papel === 'estribo') {
          return (
            <g key={i} {...ev}>
              <rect x={x + 5} y={y + 5} width={w - 10} height={h - 10} rx={7} className={classesLinha('estribo', i, selecionada, 'arm-svg-estribo')} />
            </g>
          );
        }
        if (r.papel === 'longitudinal') {
          const n = Math.max(1, qtyDe(r, 2));
          const camada = r.camada ?? 0;
          const inset = 9 + Math.min(4, camada) * 4;
          const faces: Array<'superior' | 'inferior'> =
            r.face === 'ambas' || r.face === 'faces' ? ['superior', 'inferior'] : r.face === 'superior' || r.face === 'B' ? ['superior'] : ['inferior'];
          const pontos: Array<{ x: number; y: number }> = [];
          for (const f of faces) {
            const py = f === 'superior' ? y + inset : y + h - inset;
            for (let k = 0; k < n; k++) {
              pontos.push({ x: n === 1 ? cx : x + inset + ((w - 2 * inset) * k) / (n - 1), y: py });
            }
          }
          return (
            <g key={i} {...ev}>
              {pontos.map((p, k) => (
                <circle key={k} cx={p.x} cy={p.y} r={selecionada === i ? 3.1 : 2.5} className={`arm-svg-dot arm-svg-c-${r.papel}${selecionada === i ? ' arm-svg-sel' : ''}`} />
              ))}
            </g>
          );
        }
        if (r.papel === 'pele') {
          const lados: Array<'lateralA' | 'lateralB'> =
            r.face === 'lateralA' ? ['lateralA'] : r.face === 'lateralB' ? ['lateralB'] : ['lateralA', 'lateralB'];
          const n = Math.max(1, qtyDe(r, 3));
          const camada = r.camada ?? 0;
          const inset = 8 + Math.min(4, camada) * 3;
          const pontos: Array<{ x: number; y: number }> = [];
          for (const lado of lados) {
            const px = lado === 'lateralA' ? x + inset : x + w - inset;
            const pad = 30;
            for (let k = 0; k < n; k++) {
              pontos.push({ x: px, y: n === 1 ? cy : y + pad + ((h - 2 * pad) * k) / (n - 1) });
            }
          }
          return (
            <g key={i} {...ev}>
              {pontos.map((p, k) => (
                <circle key={k} cx={p.x} cy={p.y} r={selecionada === i ? 3.1 : 2.5} className={`arm-svg-dot arm-svg-c-${r.papel}${selecionada === i ? ' arm-svg-sel' : ''}`} />
              ))}
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

function FormaParede({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
}: Pick<FormaProps, 'regras' | 'selecionada' | 'resumos' | 'disabled' | 'onSelecionar'>): ReactElement {
  const x = 16;
  const y = 24;
  const w = 128;
  const h = 100;
  const pad = 9;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" />
      <text x={x - 7} y={y + h / 2} className="arm-svg-face-label">A</text>
      <text x={x + w + 7} y={y + h / 2} className="arm-svg-face-label">B</text>
      {regras.map((r, i) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        if (r.papel === 'malha') {
          const vertical = r.direcao === 'vertical' || r.direcao === 'axial';
          const n = nPorEspacamento(r, vertical ? 3.0 : 2.8, 2, vertical ? 7 : 6);
          const extraFace = r.face === 'B' ? ' arm-svg-f-B' : r.face === 'A' ? ' arm-svg-f-A' : '';
          return (
            <g key={i} {...ev}>
              {Array.from({ length: n }, (_, k) => {
                const pos = vertical
                  ? x + pad + ((w - 2 * pad) * k) / Math.max(1, n - 1)
                  : y + pad + ((h - 2 * pad) * k) / Math.max(1, n - 1);
                return vertical ? (
                  <line key={k} x1={pos} y1={y + pad} x2={pos} y2={y + h - pad} className={classesLinha('malha', i, selecionada, extraFace)} />
                ) : (
                  <line key={k} x1={x + pad} y1={pos} x2={x + w - pad} y2={pos} className={classesLinha('malha', i, selecionada, extraFace)} />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'conector') {
          return (
            <g key={i} {...ev}>
              {[0, 1, 2, 3].map((k) => {
                const cx = x + 26 + (k * (w - 52)) / 3;
                const cy = y + h / 2;
                return (
                  <path
                    key={k}
                    d={`M${cx - 9} ${cy - 5} h18 v10 h-18`}
                    fill="none"
                    className={classesLinha('conector', i, selecionada, 'arm-svg-u')}
                  />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'borda') {
          const lados = r.face === 'A' ? ['A'] : r.face === 'B' ? ['B'] : ['A', 'B'];
          return (
            <g key={i} {...ev}>
              {lados.map((lado) => {
                const px = lado === 'A' ? x + 6 : x + w - 6;
                return (
                  <line key={lado} x1={px} y1={y + 6} x2={px} y2={y + h - 6} className={classesLinha('borda', i, selecionada, 'arm-svg-borda')} />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'abertura') {
          return (
            <g key={i} {...ev}>
              <rect x={x + w / 2 - 18} y={y + h / 2 - 20} width={36} height={40} className="arm-svg-abertura" />
              <rect x={x + w / 2 - 24} y={y + h / 2 - 26} width={48} height={52} fill="none" className={classesLinha('abertura', i, selecionada, 'arm-svg-u')} />
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

function FormaSuperficie({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
}: Pick<FormaProps, 'regras' | 'selecionada' | 'resumos' | 'disabled' | 'onSelecionar'>): ReactElement {
  const x = 22;
  const y = 54;
  const w = 116;
  const h = 42;
  return (
    <>
      <rect x={x} y={y} width={w} height={h} rx={2} className="arm-svg-concreto" />
      <text x={x + w / 2} y={y - 6} className="arm-svg-face-label">S</text>
      <text x={x + w / 2} y={y + h + 12} className="arm-svg-face-label">I</text>
      {regras.map((r, i) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        if (r.papel === 'malha') {
          const faces: Array<'inferior' | 'superior'> =
            r.face === 'ambas' || r.face === 'faces' ? ['inferior', 'superior'] : r.face === 'superior' || r.face === 'B' ? ['superior'] : ['inferior'];
          const dirY = r.direcao === 'y' || r.direcao === 'vertical';
          return (
            <g key={i} {...ev}>
              {faces.map((f) => {
                const base = f === 'inferior' ? y + h - 8 : y + 8;
                const py = dirY ? base + (f === 'inferior' ? -4 : 4) : base;
                return (
                  <line key={f} x1={x + 8} y1={py} x2={x + w - 8} y2={py} className={classesLinha('malha', i, selecionada, 'arm-svg-malha-fio')} />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'borda') {
          return (
            <g key={i} {...ev}>
              <line x1={x + 5} y1={y + 5} x2={x + 5} y2={y + h - 5} className={classesLinha('borda', i, selecionada, 'arm-svg-borda')} />
              <line x1={x + w - 5} y1={y + 5} x2={x + w - 5} y2={y + h - 5} className={classesLinha('borda', i, selecionada, 'arm-svg-borda')} />
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

function FormaSapata({
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
}: Pick<FormaProps, 'regras' | 'selecionada' | 'resumos' | 'disabled' | 'onSelecionar'>): ReactElement {
  const foot = { x: 14, y: 94, w: 132, h: 36 };
  const col = { x: 66, y: 22, w: 28, h: 74 };
  return (
    <>
      <rect x={col.x} y={col.y} width={col.w} height={col.h} className="arm-svg-concreto" />
      <rect x={foot.x} y={foot.y} width={foot.w} height={foot.h} rx={2} className="arm-svg-concreto" />
      <text x={foot.x - 8} y={foot.y + foot.h / 2} className="arm-svg-face-label">I</text>
      <text x={foot.x + foot.w + 8} y={foot.y + foot.h / 2} className="arm-svg-face-label">S</text>
      {regras.map((r, i) => {
        const ev = eventosSelecao(i, disabled, onSelecionar, resumos?.[i]);
        if (r.papel === 'malha') {
          const faces: Array<'inferior' | 'superior'> =
            r.face === 'ambas' || r.face === 'faces' ? ['inferior', 'superior'] : r.face === 'superior' || r.face === 'B' ? ['superior'] : ['inferior'];
          const dirY = r.direcao === 'y' || r.direcao === 'vertical';
          return (
            <g key={i} {...ev}>
              {faces.map((f) => {
                const base = f === 'inferior' ? foot.y + foot.h - 8 : foot.y + 8;
                const py = dirY ? base + (f === 'inferior' ? -4 : 4) : base;
                return (
                  <line key={f} x1={foot.x + 7} y1={py} x2={foot.x + foot.w - 7} y2={py} className={classesLinha('malha', i, selecionada, 'arm-svg-malha-fio')} />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'arranque') {
          const n = Math.min(4, qtyDe(r, 4));
          return (
            <g key={i} {...ev}>
              {Array.from({ length: n }, (_, k) => {
                const px = col.x + 5 + ((col.w - 10) * k) / Math.max(1, n - 1);
                const dir = px < col.x + col.w / 2 ? -1 : 1;
                const py = foot.y + foot.h - 12;
                return (
                  <path
                    key={k}
                    d={`M${px} ${col.y + 8} V${py} h${dir * 8}`}
                    fill="none"
                    className={classesLinha('arranque', i, selecionada, 'arm-svg-arranque')}
                  />
                );
              })}
            </g>
          );
        }
        if (r.papel === 'borda') {
          return (
            <g key={i} {...ev}>
              <rect x={foot.x + 5} y={foot.y + 5} width={foot.w - 10} height={foot.h - 10} rx={3} fill="none" className={classesLinha('borda', i, selecionada, 'arm-svg-u')} />
            </g>
          );
        }
        return null;
      })}
    </>
  );
}

/** Prévia esquemática interativa das regras de armadura (seção/elevação simplificada, sem cotas). */
export function ArmaduraPrevia({
  tipo,
  regras,
  selecionada,
  resumos,
  disabled,
  onSelecionar,
  onFace,
  onCamada,
}: ArmaduraPreviaProps): ReactElement {
  const { t } = useT();
  const ativa = regras[selecionada];
  const faces = ativa ? facesDaRegra(tipo, ativa.papel) : [];
  const camadasVisiveis = ativa && (ativa.papel === 'longitudinal' || ativa.papel === 'malha' || ativa.papel === 'pele') ? [0, 1, 2, 3] : [];
  const formas: Record<TipoArmaduraUI, (p: FormaProps) => ReactElement> = {
    column: FormaColuna,
    beam: FormaViga,
    wall: FormaParede,
    floor: FormaSuperficie,
    slab: FormaSuperficie,
    footing: FormaSapata,
  };
  const Forma = formas[tipo];
  return (
    <div className="arm-previa">
      <div className="arm-previa-topo">
        <span className="arm-previa-titulo">{t('arm_previa')}</span>
        <span className="arm-previa-dica">{t('arm_previa_dica')}</span>
      </div>
      <div className="arm-previa-quadro">
        <svg viewBox="0 0 160 150" role="img" aria-label={t('arm_previa')} className="arm-previa-svg">
          <Forma regras={regras} selecionada={selecionada} resumos={resumos} disabled={disabled} onSelecionar={onSelecionar} onFace={onFace} />
        </svg>
      </div>
      {regras.length > 0 && ativa && (
        <div className="arm-previa-faces" role="group" aria-label={t('arm_face_rapida')}>
          <span className="arm-previa-faces-rotulo">{t('arm_face_rapida')}</span>
          <div className="arm-previa-faces-botoes">
            {faces.map((f) => (
              <Botao
                key={f}
                variante="small"
                ligado={ativa.face === f}
                disabled={disabled}
                onClick={() => onFace(selecionada, f)}
              >
                {t(ROTULO_FACE[f] as Parameters<typeof t>[0])}
              </Botao>
            ))}
          </div>
        </div>
      )}
      {regras.length > 0 && ativa && onCamada && camadasVisiveis.length > 0 && (
        <div className="arm-previa-camadas" role="group" aria-label={t('arm_camada')}>
          <span className="arm-previa-faces-rotulo">{t('arm_camada')}</span>
          <div className="arm-previa-faces-botoes">
            {camadasVisiveis.map((c) => (
              <Botao
                key={c}
                variante="small"
                ligado={(ativa.camada ?? 0) === c}
                disabled={disabled}
                title={`${t('arm_camada')} ${c + 1}`}
                onClick={() => onCamada(selecionada, c)}
              >
                {c + 1}
              </Botao>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Miniatura pequena usada nos cartões de modelos prontos. */
export function MiniaturaPreset({ tipo, regra }: { tipo: TipoArmaduraUI; regra: ArmaduraDef }): ReactElement {
  const papel = regra.papel;
  const classes = `arm-mini arm-svg-c-${papel}`;
  const corpo = (() => {
    if (tipo === 'column') {
      return (
        <>
          <rect x={13} y={4} width={18} height={26} rx={1} className="arm-svg-concreto" />
          {papel === 'estribo' ? (
            <rect x={16} y={7} width={12} height={20} rx={4} className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : (
            <>
              <circle cx={19} cy={10} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={10} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={19} cy={24} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={24} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    if (tipo === 'beam') {
      return (
        <>
          <rect x={13} y={4} width={18} height={26} rx={1} className="arm-svg-concreto" />
          {papel === 'estribo' ? (
            <rect x={16} y={7} width={12} height={20} rx={4} className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : (
            <>
              <circle cx={19} cy={regra.face === 'inferior' ? 25 : 9} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
              <circle cx={25} cy={regra.face === 'inferior' ? 25 : 9} r={2.1} className={`arm-svg-dot arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    if (tipo === 'wall') {
      return (
        <>
          <rect x={6} y={6} width={32} height={22} rx={1} className="arm-svg-concreto" />
          {papel === 'conector' ? (
            <path d="M16 19 h4 v4 h8 v-4 h4" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
          ) : papel === 'borda' ? (
            <>
              <line x1={9} y1={9} x2={9} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={35} y1={9} x2={35} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : regra.direcao === 'horizontal' ? (
            <>
              <line x1={9} y1={12} x2={35} y2={12} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={9} y1={18} x2={35} y2={18} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={9} y1={24} x2={35} y2={24} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : (
            <>
              <line x1={13} y1={9} x2={13} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={22} y1={9} x2={22} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={31} y1={9} x2={31} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    if (tipo === 'footing') {
      return (
        <>
          <rect x={6} y={18} width={32} height={11} className="arm-svg-concreto" />
          <rect x={18} y={5} width={8} height={13} className="arm-svg-concreto" />
          {papel === 'arranque' ? (
            <>
              <path d="M20 7 V27 H17" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
              <path d="M24 7 V27 H27" fill="none" className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          ) : (
            <>
              <line x1={9} y1={25} x2={35} y2={25} className={`arm-svg-line arm-svg-c-${papel}`} />
              <line x1={9} y1={21} x2={35} y2={21} className={`arm-svg-line arm-svg-c-${papel}`} />
            </>
          )}
        </>
      );
    }
    return (
      <>
        <rect x={6} y={10} width={32} height={12} rx={1} className="arm-svg-concreto" />
        {regra.face === 'superior' ? (
          <>
            <line x1={9} y1={13} x2={35} y2={13} className={`arm-svg-line arm-svg-c-${papel}`} />
            {regra.direcao === 'y' && <line x1={9} y1={16} x2={35} y2={16} className={`arm-svg-line arm-svg-c-${papel}`} />}
          </>
        ) : (
          <>
            <line x1={9} y1={19} x2={35} y2={19} className={`arm-svg-line arm-svg-c-${papel}`} />
            {regra.direcao === 'y' && <line x1={9} y1={16} x2={35} y2={16} className={`arm-svg-line arm-svg-c-${papel}`} />}
          </>
        )}
      </>
    );
  })();
  return (
    <svg viewBox="0 0 44 34" aria-hidden="true" className={classes}>
      {corpo}
    </svg>
  );
}
