/**
 * Harness da varredura `forma do vão × geometria da parede` (ficha EV-1). NÃO é teste: dá a tabela de veredito que o teste
 * `furo-contorno-varredura-formas.wasm.test.ts` grava no golden e compara. O cliente do furo por contorno é instalado pelo
 * chamador (o teste real), como em `furo-contorno-real.wasm.test.ts`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { outline } from '@hestia/model/src/openingShape.ts';
import { ProjectStore, createEmptyProject, makeWall, type Opening, type OpeningShape, type ProfilePoint, type Project } from '@hestia/model';
import {
  areaPerimetroDoContorno, camadaFurada, frameOfWall, openingGeometry, openingShapeIssues, resolveLevel,
  type ResolvedLayer, type ResolvedWall,
} from '../../packages/engine/src/index.ts';

export type Veredito = 'OK' | 'IGNORADA_COM_AVISO' | 'IGNORADA_SEM_AVISO' | 'VOLUME_DIVERGE' | 'PAREDE_INVALIDA' | 'ERRO';

export interface FormaVarredura {
  nome: string;
  shape: OpeningShape;
  sill: number;
  kind: 'window' | 'door';
}

export interface ParedeVarredura {
  nome: string;
  extra: { sag?: number; tilt?: number };
}

export interface CelulaVarredura {
  forma: string;
  parede: string;
  /** Tipo de parede da célula; só entra na tabela quando `avaliarCelula` é chamada com `detalharTipo` (EV-2). */
  tipoParede?: string;
  veredito: Veredito;
  cortou: boolean;
  avisos: string[];
  camadas: Array<{ removido: number; esperado: number; espessura?: number }>;
  detalhe?: string;
}

/** Estrela de cinco pontas, anti-horária, na caixa 1 x 0,95 (a mesma de `furo-contorno-formas-novas.wasm.test.ts`). */
function estrela(): Array<{ u: number; v: number }> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.2;
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const z0 = Math.min(...zs);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...zs) - z0;
  return pts.map(([x, z]) => ({ u: ((x - x0) / w) * 1, v: ((z - z0) / h) * 0.95 }));
}

const poly = (...pts: Array<[number, number]>): Array<{ u: number; v: number }> => pts.map(([u, v]) => ({ u, v }));

/**
 * Todas as formas do teste `furo-contorno-formas-novas` mais meia-lua, arco pleno alto, arco abatido, ogival, círculo,
 * elipse e o controle retangular. `kind = 'door'` quando `sill === 0`, senão `'window'`.
 */
export const FORMAS_VARREDURA: FormaVarredura[] = [
  { nome: 'empena', shape: { kind: 'gable', width: 1.2, height: 1.5, rise: 0.5 }, sill: 0.9, kind: 'window' },
  { nome: 'empena triangular', shape: { kind: 'gable', width: 1, height: 1.2, rise: 1.2 }, sill: 1.2, kind: 'window' },
  { nome: 'trapézio (topo menor)', shape: { kind: 'trapezoid', width: 1.4, height: 1.1, topWidth: 0.7 }, sill: 1, kind: 'window' },
  { nome: 'trapézio (topo maior)', shape: { kind: 'trapezoid', width: 1.4, height: 1.1, topWidth: 1.4, baseWidth: 0.8 }, sill: 1, kind: 'window' },
  { nome: 'ferradura', shape: { kind: 'horseshoe', width: 1, height: 2.1, neck: 0.8 }, sill: 0, kind: 'door' },
  { nome: 'polígono convexo (casinha assimétrica)', shape: { kind: 'polygon', width: 1.1, height: 1.6, points: poly([0, 0], [1.1, 0], [1.1, 1.0], [0.3, 1.6], [0, 1.2]) }, sill: 0.8, kind: 'window' },
  { nome: 'polígono côncavo (L)', shape: { kind: 'polygon', width: 1.2, height: 1.2, points: poly([0, 0], [1.2, 0], [1.2, 0.4], [0.4, 0.4], [0.4, 1.2], [0, 1.2]) }, sill: 0.9, kind: 'window' },
  { nome: 'polígono côncavo (estrela de 5 pontas)', shape: { kind: 'polygon', width: 1, height: 0.95, points: estrela() }, sill: 1, kind: 'window' },
  { nome: 'meia-lua', shape: { kind: 'round', width: 1.2, height: 0.6 }, sill: 2.1, kind: 'window' },
  { nome: 'arco pleno alto', shape: { kind: 'round', width: 0.9, height: 2.1 }, sill: 0, kind: 'door' },
  { nome: 'arco abatido', shape: { kind: 'segmental', width: 1.4, height: 2.4, rise: 0.3 }, sill: 0, kind: 'door' },
  { nome: 'ogival', shape: { kind: 'pointed', width: 0.9, height: 2.1, rise: 0.6 }, sill: 0, kind: 'door' },
  { nome: 'círculo', shape: { kind: 'circle', width: 0.8, height: 0.8 }, sill: 1.2, kind: 'window' },
  { nome: 'elipse', shape: { kind: 'circle', width: 1.2, height: 0.7 }, sill: 1.1, kind: 'window' },
  { nome: 'controle retangular', shape: { kind: 'rect', width: 1.2, height: 1.2 }, sill: 0.9, kind: 'window' },
];

export const PAREDES_VARREDURA: ParedeVarredura[] = [
  { nome: 'reta', extra: {} },
  { nome: 'curva +1', extra: { sag: 1 } },
  { nome: 'curva -1', extra: { sag: -1 } },
  { nome: 'inclinada +10', extra: { tilt: 10 } },
  { nome: 'inclinada -10', extra: { tilt: -10 } },
  { nome: 'curva +1 inclinada +10', extra: { sag: 1, tilt: 10 } },
  { nome: 'curva +1 inclinada -10', extra: { sag: 1, tilt: -10 } },
  { nome: 'curva -1 inclinada +10', extra: { sag: -1, tilt: 10 } },
  { nome: 'curva -1 inclinada -10', extra: { sag: -1, tilt: -10 } },
];

/**
 * Parede `w1` de corda 6 m e altura 3 (ou `opcoes.height`), de (0,0) a (6,0), com a geometria extra (`sag`/`tilt`) e o
 * `opcoes.topProfile` opcional (EV-2), e UM vão `o_forma` em `offset: 3`, com o tipo copiado de `ot_j120` (janela) ou
 * `ot_p80` (porta) conforme `forma.kind`. Como no teste curvo, `addWall` lança para parede inválida; quem trata é
 * `avaliarCelula` (`PAREDE_INVALIDA`).
 */
export function projetoVarredura(
  forma: FormaVarredura,
  parede: ParedeVarredura,
  tipoParede = 'wt_alv14',
  opcoes: { height?: number; topProfile?: ProfilePoint[] } = {},
): Project {
  const base = createEmptyProject();
  const tipo = forma.kind === 'door' ? 'ot_p80' : 'ot_j120';
  base.openingTypes.ot_forma = {
    ...base.openingTypes[tipo]!,
    id: 'ot_forma',
    width: forma.shape.width,
    height: forma.shape.height,
    sill: forma.sill,
    leaves: 0,
    closure: 'none',
    shape: forma.shape,
  };
  const s = new ProjectStore(base);
  s.exec({
    type: 'addWall',
    wall: makeWall({
      id: 'w1', typeId: tipoParede, levelId: 'lv_0', height: opcoes.height ?? 3, a: { x: 0, y: 0 }, b: { x: 6, y: 0 },
      ...(opcoes.topProfile ? { topProfile: opcoes.topProfile } : {}),
      ...parede.extra,
    }),
  });
  s.exec({
    type: 'addOpening',
    opening: { id: 'o_forma', kind: forma.kind, typeId: 'ot_forma', hostId: 'w1', offset: 3, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening,
    legado: true,
  });
  return s.project;
}

const codigos = (p: Project): string[] => [...new Set(openingShapeIssues(p, 'pt').map((i) => i.code))].sort();

const espessuraDe = (p: Project, tipoParede: string, l: ResolvedLayer): number => p.wallTypes[tipoParede]!.layers[l.layerIndex]!.thickness;

const areaDoVao = (p: Project): number => {
  const o = p.elements.o_forma as Opening;
  return areaPerimetroDoContorno(openingGeometry(p, o, frameOfWall(p, 'w1')!).forma!).area;
};

/** Raio médio da primeira faixa da camada, como no teste curvo (`rhoMedio`). */
/**
 * Vão no piso (soleira 0) em parede INCLINADA reta: a rampa do cortador (FURO-INCLINADO §5) tem a referência no meio da parede,
 * então a camada de cota `s_c` tira `A·e·(1 − sen θ·(s_c − s_ref)/H)`, com `H` a altura comprimida (`h·cos θ`). O total da
 * parede é `A·e`. Devolve o fator (1 nos outros casos).
 */
const fatorRampaDe = (rw: ResolvedWall, l: ResolvedLayer, forma: FormaVarredura, parede: ParedeVarredura): number => {
  if (forma.sill !== 0 || !parede.extra.tilt) return 1;
  const th = (parede.extra.tilt * Math.PI) / 180;
  const H = Math.max(...outline(forma.shape).map(([, z]) => z)) * Math.cos(th);
  const arc = rw.furosContorno?.[0]?.g.curve?.arc;
  // Curva: a "distância" à face é o raio menos o do eixo, com o sinal de `k` (a espessura radial).
  const ss = l.bands.flatMap((b) => b.poly.flatMap((pl) => pl.flatMap((r) => r.map((q) => (arc ? arc.k * (Math.hypot(q.x - arc.center.x, q.y - arc.center.y) - arc.radius) : (q.x - rw.a.x) * rw.n.x + (q.y - rw.a.y) * rw.n.y)))));
  const sc = (Math.min(...ss) + Math.max(...ss)) / 2;
  const sRef = arc ? 0 : (rw.sLo + rw.sHi) / 2;
  return 1 - (Math.sin(th) * (sc - sRef)) / H;
};

/**
 * Curva INCLINADA (FURO-INCLINADO §5): o fator do volume do pré-mapa para o mundo, `1 + (ρ−R)/(R·cosθ) + k·z̄·tanθ/R`, com ρ o
 * raio médio da camada e z̄ a altura do centro do vão (contorno comprimido). Aproximação: o restante (cordas) fica na tolerância.
 */
const fatorCurvaInclinadaDe = (l: ResolvedLayer, forma: FormaVarredura, parede: ParedeVarredura, arc: { center: { x: number; y: number }; radius: number; k: number }): number => {
  const th = (parede.extra.tilt! * Math.PI) / 180;
  const zs = outline(forma.shape).map(([, z]) => z);
  // z̄: a cota absoluta do centroide do vão (soleira + centroide em z do contorno comprimido, área ponderada).
  const pts = outline(forma.shape);
  let a2 = 0;
  let mz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const c = p[0] * q[1] - q[0] * p[1];
    a2 += c;
    mz += (p[1] + q[1]) * c;
  }
  const centroide = a2 === 0 ? zs.reduce((s, z) => s + z, 0) / zs.length : (mz / (3 * a2)) * Math.cos(th);
  const zbar = forma.sill + centroide;
  const rho = rhoMedioDe(l, arc);
  // Largura tangencial constante (FURO-INCLINADO §8): o volume é A·e·(1 + (ρ−R)/(cosθ·R_z)), com R_z = R + k·z̄·tanθ.
  const rz = arc.radius + arc.k * zbar * Math.tan(th);
  return 1 + (rho - arc.radius) / (Math.cos(th) * rz);
};

const rhoMedioDe = (l: ResolvedLayer, arc: { center: { x: number; y: number } }): number => {
  const rhos = l.bands[0]!.poly.flatMap((poly) => poly[0]!).map((q) => Math.hypot(q.x - arc.center.x, q.y - arc.center.y));
  return (Math.min(...rhos) + Math.max(...rhos)) / 2;
};

/**
 * Avalia UMA célula (forma × parede). O chamador já instalou o cliente real (como o `beforeAll` do teste real). Nunca lança:
 * `addWall` recusado vira `PAREDE_INVALIDA` e qualquer outra exceção vira `ERRO`, ambas com a mensagem em `detalhe`.
 * Com `detalharTipo` a célula leva `tipoParede` e a `espessura` de cada camada (EV-2); sem ele o golden da EV-1 não muda.
 */
export function avaliarCelula(
  forma: FormaVarredura,
  parede: ParedeVarredura,
  tipoParede = 'wt_alv14',
  detalharTipo = false,
): CelulaVarredura {
  const base = (): CelulaVarredura => ({
    forma: forma.nome,
    parede: parede.nome,
    ...(detalharTipo ? { tipoParede } : {}),
    veredito: 'ERRO',
    cortou: false,
    avisos: [],
    camadas: [],
  });
  let p: Project;
  try {
    p = projetoVarredura(forma, parede, tipoParede);
  } catch (e) {
    return { ...base(), veredito: 'PAREDE_INVALIDA', detalhe: e instanceof Error ? e.message : String(e) };
  }
  try {
    const rw: ResolvedWall = resolveLevel(p, 'lv_0').walls.w1!;
    const cortou = (rw.furosContorno?.length ?? 0) > 0;
    const avisos = codigos(p);
    const celula = base();
    celula.cortou = cortou;
    celula.avisos = avisos;

    // Controle retangular: a rota é a de sempre; sem furo por contorno e sem aviso é o comportamento esperado.
    if (forma.shape.kind === 'rect' && !cortou && avisos.length === 0) {
      return { ...celula, veredito: 'OK' };
    }
    if (!cortou) {
      return { ...celula, veredito: avisos.includes('forma-vao-ignorada-na-parede') ? 'IGNORADA_COM_AVISO' : 'IGNORADA_SEM_AVISO' };
    }

    const area = areaDoVao(p);
    const arc = rw.furosContorno![0]!.g.curve?.arc;
    const tol = arc ? 2e-2 : 1e-6;
    const camadas: Array<{ removido: number; esperado: number }> = [];
    for (const l of rw.layers) {
      const removido = camadaFurada(rw, l, l.bands)!.removido;
      const espessura = espessuraDe(p, tipoParede, l);
      const curvaInclinada = !!arc && !!parede.extra.tilt;
      const base = arc ? (curvaInclinada ? area * espessura * fatorCurvaInclinadaDe(l, forma, parede, arc) : area * espessura * (rhoMedioDe(l, arc) / arc.radius)) : area * espessura;
      const esperado = base * fatorRampaDe(rw, l, forma, parede);
      camadas.push({ removido, esperado, ...(detalharTipo ? { espessura } : {}) });
      // Curva inclinada: cordas do arco e a aproximação do fator (ficha EV-INCL-3): 5·10⁻³; o arco no piso soma a rampa (2·10⁻²).
      const tolCelula = curvaInclinada ? (forma.sill === 0 ? 2e-2 : 5e-3) : tol;
      if (Math.abs(removido - esperado) > tolCelula * Math.max(Math.abs(esperado), 1e-12)) {
        return { ...celula, veredito: 'VOLUME_DIVERGE', camadas, detalhe: `camada ${l.layerIndex}` };
      }
    }
    return { ...celula, veredito: 'OK', camadas };
  } catch (e) {
    return { ...base(), detalhe: e instanceof Error ? e.message : String(e) };
  }
}

const arredondar = (v: number): number => Math.round(v * 1e9) / 1e9;

/** Célula de golden: qualquer formato serve, desde que tenha `forma` e `parede` (os campos entram na ordem canônica). */
export type CelulaGolden = { forma: string; parede: string; tipoParede?: string };

const compararParedeForma = (a: CelulaGolden, b: CelulaGolden): number => {
  const ta = a.tipoParede ?? '';
  const tb = b.tipoParede ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.parede < b.parede ? -1 : a.parede > b.parede ? 1 : a.forma < b.forma ? -1 : a.forma > b.forma ? 1 : 0;
};

/**
 * Ordem dos campos no golden. Os da EV-1/EV-2 vêm primeiro, na ordem em que sempre saíram; os das vistas (EV-3) entram antes
 * de `detalhe`. Campos desconhecidos vão para o fim, em ordem alfabética.
 */
const ORDEM_DOS_CAMPOS = [
  'forma', 'parede', 'tipoParede', 'veredito', 'cortou', 'avisos', 'camadas',
  'removido', 'esperado', 'espessura', 'elevacao', 'corte', 'dxf', 'detalhe',
] as const;

const posicaoDoCampo = (campo: string): number => {
  const i = (ORDEM_DOS_CAMPOS as readonly string[]).indexOf(campo);
  return i < 0 ? ORDEM_DOS_CAMPOS.length : i;
};

/** Normaliza números (9 casas) e reordena as chaves, preservando o golden existente e servindo a qualquer formato de célula. */
function normalizar(valor: unknown): unknown {
  if (typeof valor === 'number') return arredondar(valor);
  if (Array.isArray(valor)) return valor.map(normalizar);
  if (valor !== null && typeof valor === 'object') {
    const origem = valor as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const chaves = Object.keys(origem)
      .filter((k) => origem[k] !== undefined)
      .sort((a, b) => posicaoDoCampo(a) - posicaoDoCampo(b) || a.localeCompare(b));
    for (const k of chaves) out[k] = normalizar(origem[k]);
    return out;
  }
  return valor;
}

/** Golden serializável: todo número com 9 casas e uma célula por entrada, ordenado por tipo, parede e forma. */
function paraGolden<T extends CelulaGolden>(celulas: T[]): Array<Record<string, unknown>> {
  return [...celulas].sort(compararParedeForma).map((c) => normalizar(c) as Record<string, unknown>);
}

const pastaGolden = join(dirname(fileURLToPath(import.meta.url)), '..', 'golden');

/**
 * Compara as células com o golden `tests/golden/<arquivo>` (ou grava, se ele não existe ou `VARREDURA_ATUALIZAR=1`).
 * Aceita células de qualquer formato (basta `forma` e `parede`); a falha mostra a primeira diferente, com forma e parede.
 */
export function compararComGolden<T extends CelulaGolden>(arquivo: string, celulas: T[]): void {
  const caminho = join(pastaGolden, arquivo);
  const atuais = paraGolden(celulas);
  if (!existsSync(caminho) || process.env.VARREDURA_ATUALIZAR === '1') {
    mkdirSync(pastaGolden, { recursive: true });
    writeFileSync(caminho, `${JSON.stringify(atuais, null, 2)}\n`);
    return;
  }
  const golden = JSON.parse(readFileSync(caminho, 'utf8')) as Array<Record<string, unknown>>;
  const texto = (v: unknown): string => (typeof v === 'string' ? v : '?');
  const n = Math.max(atuais.length, golden.length);
  for (let i = 0; i < n; i++) {
    const a = atuais[i];
    const g = golden[i];
    if (!a || !g || JSON.stringify(a) !== JSON.stringify(g)) {
      const nome = `${texto(a?.forma ?? g?.forma)} × ${texto(a?.parede ?? g?.parede)}`;
      if (!a || !g) throw new Error(`golden de varredura diferente em ${nome}: ${a ? 'célula a mais' : 'célula faltando'}`);
      expect(a, `primeira célula diferente: forma "${String(a.forma)}" × parede "${String(a.parede)}"`).toEqual(g);
    }
  }
}
