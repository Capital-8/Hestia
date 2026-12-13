import { malhaDosCorpos, type CorpoResolvido, type PecaResolvida, type PrimitivoResolvido, type SimboloResolvido } from '@hestia/engine';
import type { Familia, FonteDeLuz, PlanoReferencia } from '@hestia/model';
import { useRef, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { corDaPeca, mm, visiveis, type Pt } from './familiaDesenho.ts';
import { semOcultas } from './familiaOcultar.ts';
import { FamiliaVistaPlanos, posPlanoM } from './FamiliaVistaPlanos.tsx';
import type { DetalheFamilia, VistaFamilia } from './familiaStore.ts';

/*
 * Vistas de frente, lateral e planta a partir das PEÇAS e CORPOS RESOLVIDOS (nunca das fórmulas).
 * Inclui planos de referência interativos por arraste e cotas travadas (F4).
 */

export interface FamiliaVistaProps {
  pecas: readonly PecaResolvida[];
  corpos?: readonly CorpoResolvido[];
  simbolos?: readonly SimboloResolvido[];
  familia?: Familia;
  env?: Record<string, unknown>;
  mostrarPlanos?: boolean;
  onArrastarPlano?: (planoId: string, posMm: number) => void;
  vista: Exclude<VistaFamilia, '3d'>;
  sel: string | null;
  onSel: (id: string) => void;
  explodir: number;
  portas: boolean;
  detalhe: DetalheFamilia;
  /** Bloco `luz` da família: na planta desenha o símbolo de luminária (círculo com raios). */
  luz?: FonteDeLuz;
  /** Peças ocultas no editor (só visualização): não são desenhadas nem entram no enquadramento. */
  ocultas?: readonly string[];
}

const fmt = (pts: Pt[]): string => pts.map((p) => p.join(',')).join(' ');
const LARG = 760;
const ALT = 440;

interface Forma {
  id: string;
  cor: string;
  pts: Pt[];
}

type Eixos = [number, number, number, number, number];

function eixos(p: PecaResolvida, vista: FamiliaVistaProps['vista']): Eixos {
  if (vista === 'frente') return [p.origem[0], p.origem[2], p.extensao[0], p.extensao[2], p.origem[1] + p.extensao[1] / 2];
  if (vista === 'lateral') return [p.origem[1], p.origem[2], p.extensao[1], p.extensao[2], p.origem[0] + p.extensao[0] / 2];
  return [p.origem[0], p.origem[1], p.extensao[0], p.extensao[1], p.origem[2] + p.extensao[2] / 2];
}

function caixasDosCorpos(corpos: readonly CorpoResolvido[], vista: FamiliaVistaProps['vista']): Forma[] {
  if (corpos.length === 0) return [];
  const { solidas } = malhaDosCorpos([...corpos]);
  const porCorpo = new Map<number, [number, number, number, number]>();
  for (let t = 0; t < solidas.pecaDoTriangulo.length; t++) {
    const idx = solidas.pecaDoTriangulo[t]!;
    let bb = porCorpo.get(idx);
    if (!bb) { bb = [Infinity, -Infinity, Infinity, -Infinity]; porCorpo.set(idx, bb); }
    for (let v = 0; v < 3; v++) {
      const vi = solidas.indices[t * 3 + v]!;
      const x = solidas.positions[vi * 3]!, y = solidas.positions[vi * 3 + 1]!, z = solidas.positions[vi * 3 + 2]!;
      const u = vista === 'lateral' ? y : x;
      const w = vista === 'planta' ? y : z;
      if (u < bb[0]) bb[0] = u; if (u > bb[1]) bb[1] = u;
      if (w < bb[2]) bb[2] = w; if (w > bb[3]) bb[3] = w;
    }
  }
  const out: Forma[] = [];
  for (const [idx, bb] of porCorpo) {
    const c = corpos[idx];
    if (!c || !Number.isFinite(bb[0])) continue;
    out.push({ id: c.id, cor: 'var(--fam-fundo)', pts: [[bb[0], -bb[2]], [bb[1], -bb[2]], [bb[1], -bb[3]], [bb[0], -bb[3]]] });
  }
  return out;
}

function formas2d(ps: readonly PecaResolvida[], vista: FamiliaVistaProps['vista']): Forma[] {
  const ordem = vista === 'planta'
    ? (a: PecaResolvida, b: PecaResolvida) => eixos(a, vista)[4] - eixos(b, vista)[4]
    : (a: PecaResolvida, b: PecaResolvida) => eixos(b, vista)[4] - eixos(a, vista)[4];
  return [...ps].sort(ordem).map((p) => {
    const [u, w, du, dw] = eixos(p, vista);
    const pts: Pt[] = [[u, -w], [u + du, -w], [u + du, -(w + dw)], [u, -(w + dw)]];
    return { id: p.id, cor: corDaPeca(p), pts };
  });
}

function Cota({ a, b, texto, k, tx, ty }: { a: Pt; b: Pt; texto: string; k: number; tx: number; ty: number }): ReactElement {
  const [x1, y1, x2, y2] = [a[0] * k + tx, a[1] * k + ty, b[0] * k + tx, b[1] * k + ty];
  const vert = x1 === x2;
  return (
    <g stroke="var(--fg-soft)" fill="var(--fg-soft)" strokeWidth={1}>
      <line x1={x1} y1={y1} x2={x2} y2={y2} />
      <line x1={x1 - 4} y1={y1 - 4} x2={x1 + 4} y2={y1 + 4} />
      <line x1={x2 - 4} y1={y2 - 4} x2={x2 + 4} y2={y2 + 4} />
      <text x={(x1 + x2) / 2 + (vert ? -8 : 0)} y={(y1 + y2) / 2 + (vert ? 0 : -6)} textAnchor={vert ? 'end' : 'middle'} stroke="none" fontSize={11}>{texto}</text>
    </g>
  );
}

function arcoSvg(cx: number, cy: number, r: number, ini: number, fim: number): Pt[] {
  const n = Math.max(4, Math.ceil(Math.abs(fim - ini) / (Math.PI / 18)));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ini + ((fim - ini) * i) / n;
    pts.push([cx + r * Math.cos(a), -(cy + r * Math.sin(a))]);
  }
  return pts;
}

function simboloMatchVista(s: SimboloResolvido, vista: FamiliaVistaProps['vista'], detalhe: DetalheFamilia): boolean {
  if (s.detalhe && s.detalhe.length > 0 && !s.detalhe.includes(detalhe)) return false;
  if (vista === 'planta') return s.vistas.includes('planta') && s.plano === 'xy';
  if (vista === 'frente') return s.vistas.includes('elevacao') && s.plano === 'xz';
  return s.vistas.includes('elevacao') && s.plano === 'yz';
}

function pontosDePrimitivoSvg(p: PrimitivoResolvido): Pt[] {
  if (p.tipo === 'linha') return [[p.de[0], -p.de[1]], [p.ate[0], -p.ate[1]]];
  if (p.tipo === 'polilinha' || p.tipo === 'mascara') return p.pontos.map(([x, y]) => [x, -y]);
  if (p.tipo === 'circulo') return [[p.centro[0] - p.raio, -(p.centro[1] - p.raio)], [p.centro[0] + p.raio, -(p.centro[1] + p.raio)]];
  if (p.tipo === 'arco') return arcoSvg(p.centro[0], p.centro[1], p.raio, p.inicioRad, p.fimRad);
  return [[p.posicao[0], -p.posicao[1]]];
}

function PrimitivoVistaSvg({ p }: { p: PrimitivoResolvido }): ReactElement | null {
  const dash = p.tipo !== 'texto' && p.tracejado ? 'fam-sim-tracejado' : undefined;
  switch (p.tipo) {
    case 'mascara':
      return <polygon className={`fam-sim-vista-mascara${dash ? ` ${dash}` : ''}`} points={fmt(p.pontos.map(([x, y]) => [x, -y]))} stroke={p.borda ? 'var(--line-strong)' : 'none'} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
    case 'linha':
      return <line className={dash} x1={p.de[0]} y1={-p.de[1]} x2={p.ate[0]} y2={-p.ate[1]} fill="none" stroke="var(--fg)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'circulo':
      return <circle className={dash} cx={p.centro[0]} cy={-p.centro[1]} r={p.raio} fill="none" stroke="var(--fg)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'arco':
      return <polyline className={dash} points={fmt(arcoSvg(p.centro[0], p.centro[1], p.raio, p.inicioRad, p.fimRad))} fill="none" stroke="var(--fg)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'polilinha':
      return p.fechada
        ? <polygon className={dash} points={fmt(p.pontos.map(([x, y]) => [x, -y]))} fill="none" stroke="var(--fg)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        : <polyline className={dash} points={fmt(p.pontos.map(([x, y]) => [x, -y]))} fill="none" stroke="var(--fg)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'texto':
      return <text x={p.posicao[0]} y={-p.posicao[1]} fontSize={p.altura} fill="var(--fg)">{p.texto}</text>;
  }
}

export function FamiliaVista({ pecas, corpos = [], simbolos = [], familia, env, mostrarPlanos = true, onArrastarPlano, vista, sel, onSel, explodir, portas, detalhe, luz, ocultas = [] }: FamiliaVistaProps): ReactElement {
  const { t } = useT();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [arrasto, setArrasto] = useState<{ plano: PlanoReferencia; mm: number } | null>(null);

  const simbolosVisiveis = simbolos.filter((s) => simboloMatchVista(s, vista, detalhe));
  const substitui = simbolosVisiveis.some((s) => s.substituiGeometria);
  const ps = substitui ? [] : semOcultas(visiveis(pecas, detalhe, portas, explodir * 0.07), ocultas);
  const corposVisiveis = substitui ? [] : corpos.filter((c) => !c.vazio && (!c.detalhe3d || c.detalhe3d.includes(detalhe)));
  const formas = substitui ? [] : [...formas2d(ps, vista), ...caixasDosCorpos(corposVisiveis, vista)];
  const ptsSimbolos = simbolosVisiveis.flatMap((s) => s.primitivos.flatMap(pontosDePrimitivoSvg));
  const todos = [...formas.flatMap((f) => f.pts), ...ptsSimbolos];
  if (!todos.length && !(mostrarPlanos && familia && familia.planos.length > 0)) {
    return <svg viewBox={`0 0 ${LARG} ${ALT}`}><text x={20} y={30} fill="var(--danger)">{t('fam_ui_sem_pecas')}</text></svg>;
  }
  const xs = todos.length ? todos.map((p) => p[0]) : [0, 0.5];
  const ys = todos.length ? todos.map((p) => p[1]) : [-0.5, 0];
  if (mostrarPlanos && familia) {
    for (const p of familia.planos) {
      const m = posPlanoM(env, p.id);
      if ((vista !== 'lateral' && p.eixo === 'x') || (vista === 'lateral' && p.eixo === 'y')) xs.push(m);
      else if ((vista === 'planta' && p.eixo === 'y') || (vista !== 'planta' && p.eixo === 'z')) ys.push(-m);
    }
  }
  const [minx, maxx, miny, maxy] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 70;
  const k = Math.min((LARG - pad * 2) / (maxx - minx || 1), (ALT - pad * 2) / (maxy - miny || 1));
  const tx = (LARG - (maxx - minx) * k) / 2 - minx * k;
  const ty = (ALT - (maxy - miny) * k) / 2 - miny * k;
  const m = 26 / k;
  const largura = mm(maxx - minx);
  const altura = mm(maxy - miny);
  const horizontal = vista === 'lateral' ? `P ${largura}` : `L ${largura}`;
  const vertical = vista === 'planta' ? `P ${altura}` : `A ${altura}`;
  const localLuz = luz?.posicaoLocalMm;
  const centroLuz: Pt = localLuz !== undefined
    ? [localLuz.x / 1000, -localLuz.y / 1000]
    : [(minx + maxx) / 2, (miny + maxy) / 2];
  const raioLuz = Math.max(0.03, Math.min(0.15, Math.max(maxx - minx, maxy - miny) * 0.25));

  const planoMmDoPonteiro = (clientX: number, clientY: number, plano: PlanoReferencia): number | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    const vx = ((clientX - r.left) / r.width) * LARG;
    const vy = ((clientY - r.top) / r.height) * ALT;
    const verticalPlano = vista === 'planta' ? plano.eixo === 'x' : vista === 'frente' ? plano.eixo === 'x' : plano.eixo === 'y';
    const worldM = verticalPlano ? (vx - tx) / k : -((vy - ty) / k);
    return Math.round(worldM * 1000);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${LARG} ${ALT}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={t('fam_ui_vista_aria', { vista })}
      onPointerMove={(e) => {
        if (!arrasto) return;
        const novo = planoMmDoPonteiro(e.clientX, e.clientY, arrasto.plano);
        if (novo !== null) setArrasto({ ...arrasto, mm: novo });
      }}
      onPointerUp={() => {
        if (arrasto && onArrastarPlano) onArrastarPlano(arrasto.plano.id, arrasto.mm);
        setArrasto(null);
      }}
    >
      <g transform={`translate(${tx},${ty}) scale(${k})`} strokeLinejoin="round">
        {formas.map((f, idx) => (
          <g key={`${f.id}-${idx}`} data-id={f.id} className="fam-vista-peca" onClick={() => onSel(f.id)}>
            <polygon points={fmt(f.pts)} fill={f.cor} fillOpacity={vista === 'planta' ? 0.75 : 1} stroke={f.id === sel ? 'var(--accent)' : 'var(--line-strong)'} strokeWidth={f.id === sel ? 2 : 0.8} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        {simbolosVisiveis.map((s) => (
          <g key={s.id} data-simbolo={s.id}>
            {s.primitivos.filter((p) => p.tipo === 'mascara').map((p, idx) => <PrimitivoVistaSvg key={`m${idx}`} p={p} />)}
            {s.primitivos.filter((p) => p.tipo !== 'mascara').map((p, idx) => <PrimitivoVistaSvg key={`p${idx}`} p={p} />)}
          </g>
        ))}
        {luz !== undefined && vista === 'planta' && (
          <g data-auxiliar="luz" fill="none" stroke="var(--accent)" strokeWidth={1.2}>
            <circle cx={centroLuz[0]} cy={centroLuz[1]} r={raioLuz} vectorEffect="non-scaling-stroke" />
            {[45, 135, 225, 315].map((graus) => {
              const a = (graus * Math.PI) / 180;
              return (
                <line
                  key={graus}
                  x1={centroLuz[0] + raioLuz * Math.cos(a)}
                  y1={centroLuz[1] + raioLuz * Math.sin(a)}
                  x2={centroLuz[0] + raioLuz * 1.6 * Math.cos(a)}
                  y2={centroLuz[1] + raioLuz * 1.6 * Math.sin(a)}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </g>
        )}
        {mostrarPlanos && familia && env && (
          <FamiliaVistaPlanos
            familia={familia}
            env={env}
            vista={vista}
            bounds={{ minx, maxx, miny, maxy }}
            arrasto={arrasto ? { id: arrasto.plano.id, mm: arrasto.mm } : null}
            onIniciarArrasto={(plano, curMm) => setArrasto({ plano, mm: curMm })}
          />
        )}
      </g>
      {explodir === 0 && vista === 'frente' && <><Cota a={[minx, maxy + m]} b={[maxx, maxy + m]} texto={horizontal} k={k} tx={tx} ty={ty} /><Cota a={[minx - m, miny]} b={[minx - m, maxy]} texto={vertical} k={k} tx={tx} ty={ty} /></>}
      {explodir === 0 && vista === 'lateral' && <><Cota a={[minx, maxy + m]} b={[maxx, maxy + m]} texto={horizontal} k={k} tx={tx} ty={ty} /><Cota a={[minx - m, miny]} b={[minx - m, maxy]} texto={vertical} k={k} tx={tx} ty={ty} /></>}
      {explodir === 0 && vista === 'planta' && <><Cota a={[minx, maxy + m]} b={[maxx, maxy + m]} texto={horizontal} k={k} tx={tx} ty={ty} /><Cota a={[maxx + m, miny]} b={[maxx + m, maxy]} texto={vertical} k={k} tx={tx} ty={ty} /></>}
      <text x={10} y={ALT - 8} fill="var(--fg-faint)" fontSize={11}>vista: {vista} · dimensões em mm · nível de detalhe: {detalhe}{explodir > 0 ? ' · explodido' : ''}</text>
    </svg>
  );
}
