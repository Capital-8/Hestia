/**
 * Divisão de uma laje (contorno livre + furos) em painéis pelas vigas do nível.
 *
 * Módulo puro: só calcula e devolve dados; não altera o projeto nem cria elementos. A regra de apoio é única:
 * - todo eixo de viga (respeitando `justify`) divide a laje; cada painel termina no eixo;
 * - trecho de viga com laje de um lado só: o contorno encosta na FACE DE FORA (vale trecho a trecho, não a viga toda);
 * - nenhuma faixa que caiba dentro da largura de uma viga vira painel: pertence ao painel vizinho;
 * - o que passa além da viga por mais de meia largura é um painel em balanço, com as bordas livres identificadas.
 * Furos caem no painel que os contém (ou são repartidos pela viga que os corta). Sem cálculo estrutural.
 */
import { boxOf, multiArea, type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { Beam } from './beam.ts';
import { abasDeFora, cantos, contornoNasBordas, trechosDeBorda } from './lajePaineisBordas.ts';
import {
  classificarApoio,
  copiarAnel,
  normalizarPoligono,
  poligonoBruto,
  pontoDentro,
  simplificarAnelComApoios,
} from './lajePaineisGeometria.ts';
import { gruposDePainel, limparColineares, limpo } from './lajePaineisGrupos.ts';
import { linhasDasVigas, linhasDeVao } from './lajePaineisLinhas.ts';
import { estaPertoDeContorno, motivoAlturaOk, pontoViga, vigaInfo, type VigaInfo } from './lajePaineisVigas.ts';
import { levelElevation } from './queries.ts';
import { slabTypeThickness } from './slab.ts';
import type { ApoioBordaLaje, Id, Project, Slab, TipoApoioBordaLaje } from './types.ts';

export type MotivoVigaIgnoradaLaje = 'altura' | 'extremidade-livre' | 'fora-do-contorno' | 'muito-curta';

export interface VigaIgnoradaLaje {
  id: Id;
  vigaId: Id;
  motivo: MotivoVigaIgnoradaLaje;
}

export interface PainelLajeCalculado {
  boundary: Vec2[];
  holes: Vec2[][];
  area: number;
  /** Marca sugerida em ordem de leitura: L1, L2, ... */
  marca: string;
  ordemLeitura: number;
  grupoLancamento?: string;
  apoiosBorda: ApoioBordaLaje[];
  balanco?: boolean;
}

export interface ResultadoPaineisLaje {
  paineis: PainelLajeCalculado[];
  ignoradas: VigaIgnoradaLaje[];
}

export interface OpcoesPaineisLaje {
  /** Padrão verdadeiro. Falso devolve uma única laje inteira, sem dividir. */
  dividir?: boolean;
  /** Identificador do grupo de lançamento gravado nos painéis (opcional). */
  grupoLancamento?: string;
}

export interface EntradaPaineisLaje extends OpcoesPaineisLaje {
  boundary: Vec2[];
  holes?: Vec2[][];
  typeId: Id;
  levelId: Id;
  heightOffset?: number;
  /** Vigas a considerar; ausente usa todas as vigas do projeto. */
  vigas?: readonly Beam[];
  /** Grupo do próprio painel sendo redivisórios: seus painéis ativos não contam como lajes vizinhas. */
  ignorarGrupoVizinho?: string;
}

let calculosPaineis = 0;

/** Contador de diagnóstico: quantas vezes a conta de divisão foi executada (não é cache nem resultado). */
export function estatisticasPaineisLaje(): { calculos: number } {
  return { calculos: calculosPaineis };
}

/** Zera o contador de diagnóstico dos testes de fluidez. */
export function zerarEstatisticasPaineisLaje(): void {
  calculosPaineis = 0;
}

function painelUnico(
  boundary: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  grupo: string | undefined,
  tipoApoio?: TipoApoioBordaLaje,
  ignoradas: VigaIgnoradaLaje[] = [],
): ResultadoPaineisLaje {
  const b = copiarAnel(boundary);
  const apoios: ApoioBordaLaje[] = b.map((_, i) => ({ borda: i, tipo: tipoApoio ?? 'livre' }));
  return {
    paineis: [
      {
        boundary: b,
        holes: holes.map(copiarAnel),
        area: multiArea([poligonoBruto(b, holes)]),
        marca: 'L1',
        ordemLeitura: 1,
        ...(grupo !== undefined ? { grupoLancamento: grupo } : {}),
        apoiosBorda: apoios,
      },
    ],
    ignoradas,
  };
}


/** Compara dois anéis fechados como o mesmo contorno (aceita sentido e ponto inicial diferentes). */
function mesmoAnel(a: readonly Vec2[], b: readonly Vec2[], tol = 1e-6): boolean {
  const n = a.length;
  if (b.length !== n) return false;
  for (const sentido of [1, -1]) {
    for (let off = 0; off < n; off++) {
      let ok = true;
      for (let i = 0; i < n; i++) {
        const j = (((sentido * i + off) % n) + n) % n;
        const p = a[i]!;
        const q = b[j]!;
        if (Math.abs(p.x - q.x) > tol || Math.abs(p.y - q.y) > tol) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
  }
  return false;
}

/**
 * Calcula os painéis de uma laje livre (contorno + furos) cortada pelas vigas elegíveis do projeto.
 * Devolve os painéis em ordem de leitura (marca L1, L2, ...) e as vigas ignoradas com o motivo.
 */
export function dividirLajePorVigas(p: Project, entrada: EntradaPaineisLaje): ResultadoPaineisLaje {
  calculosPaineis += 1;
  if (entrada.boundary.length < 3) throw new Error('O contorno da laje precisa de ao menos 3 pontos.');
  if (entrada.holes?.some((h) => h.length < 3)) throw new Error('O contorno da laje precisa de ao menos 3 pontos.');
  const holes = entrada.holes ?? [];
  const grupo = entrada.grupoLancamento;
  if (entrada.dividir === false) return painelUnico(entrada.boundary, holes, grupo);

  const slabTipo = p.slabTypes?.[entrada.typeId];
  const espessura = slabTipo ? slabTypeThickness(slabTipo) : 0;
  const topo = levelElevation(p, entrada.levelId) + (entrada.heightOffset ?? 0);
  const fundo = topo - espessura;

  const todas = entrada.vigas ?? (Object.values(p.elements).filter((e): e is Beam => e?.kind === 'beam'));
  const ignoradas: VigaIgnoradaLaje[] = [];
  const elegiveis: VigaInfo[] = [];
  for (const b of todas) {
    if (!motivoAlturaOk(p, b, topo, fundo)) {
      ignoradas.push({ id: b.id, vigaId: b.id, motivo: 'altura' });
      continue;
    }
    const info = vigaInfo(b, p);
    if (info.comp < 1e-3) {
      ignoradas.push({ id: b.id, vigaId: b.id, motivo: 'muito-curta' });
      continue;
    }
    elegiveis.push(info);
  }
  if (elegiveis.length === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  const ringsOriginais: Vec2[][] = [entrada.boundary, ...holes];
  const P0: MultiPolygon = [normalizarPoligono(entrada.boundary, holes)];

  // Lajes vizinhas do mesmo nível: evitam que uma viga compartilhada vire borda (face) ao dividir um painel já pronto,
  // e impedem que a faixa de borda avance sobre o painel vizinho. Fora da caixa próxima nem entram na conta.
  const caixa0 = boxOf(entrada.boundary);
  const vizinhas: MultiPolygon = [];
  for (const e of Object.values(p.elements)) {
    if (!e || e.kind !== 'slab' || e.levelId !== entrada.levelId) continue;
    if (mesmoAnel(e.boundary, entrada.boundary)) continue;
    if (entrada.ignorarGrupoVizinho !== undefined && e.grupoLancamento === entrada.ignorarGrupoVizinho) continue;
    const cb = boxOf(e.boundary);
    if (cb.maxX < caixa0.minX - 0.05 || cb.minX > caixa0.maxX + 0.05 || cb.maxY < caixa0.minY - 0.05 || cb.minY > caixa0.maxY + 0.05) continue;
    vizinhas.push(normalizarPoligono(e.boundary, e.holes));
  }
  const vizMulti: MultiPolygon | undefined = vizinhas.length > 0 ? vizinhas : undefined;

  const ativas = new Set<VigaInfo>(elegiveis);

  // Viga que nem chega no contorno desta laje (está só na laje vizinha, longe daqui) não encosta nela.
  for (const info of [...ativas]) {
    let toca = false;
    for (let i = 1; i < 9 && !toca; i++) {
      const t = (info.comp * i) / 9;
      const pt = pontoViga(info, t, 0);
      if (pontoDentro(P0, pt) || estaPertoDeContorno(pt, ringsOriginais, info.halfWidth + 0.05)) toca = true;
    }
    if (!toca) {
      ativas.delete(info);
      ignoradas.push({ id: info.beam.id, vigaId: info.beam.id, motivo: 'fora-do-contorno' });
    }
  }
  if (ativas.size === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  // Contorno: cada trecho de viga de borda leva a laje à face de fora; os eixos (e o fechamento dos vãos) dividem.
  const vigas = [...ativas];
  // Viga de borda é a do contorno de fora: um furo encostado nela não a torna borda.
  const fora: MultiPolygon = [normalizarPoligono(entrada.boundary, [])];
  const bordas = trechosDeBorda(vigas, entrada.boundary, fora, vizMulti);
  const Pmulti = contornoNasBordas(P0, holes, bordas, vizMulti);
  const contornoRings: Vec2[][] = Pmulti.flatMap((pl) => pl);
  const linhas = [...linhasDasVigas(vigas, contornoRings), ...linhasDeVao(vigas, Pmulti)];
  const { grupos, usadas, apoios } = gruposDePainel(Pmulti, contornoRings, linhas, vigas, [...cantos(bordas), ...abasDeFora(bordas)], holes.flat());
  // A viga de borda apoia o trecho em que é borda, mesmo que a malha descarte o eixo dela (ponta que não fecha canto).
  for (const { info } of bordas) apoios.push({ vigaId: info.beam.id, pts: info.eixo, meia: info.halfWidth });

  for (const info of vigas) {
    if (usadas.has(info.beam.id) || bordas.some((b) => b.info.beam.id === info.beam.id)) continue;
    const solta = [info.eixo[0]!, info.eixo[info.eixo.length - 1]!].some(
      (pt) => pontoDentro(P0, pt) && !estaPertoDeContorno(pt, ringsOriginais, info.halfWidth + 0.05),
    );
    ignoradas.push({ id: info.beam.id, vigaId: info.beam.id, motivo: solta ? 'extremidade-livre' : 'fora-do-contorno' });
  }
  if (grupos.length === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  const paineis: Array<Omit<PainelLajeCalculado, 'marca' | 'ordemLeitura'>> = grupos.map(({ ring, holes: furos }) => {
    const rawApoios: ApoioBordaLaje[] = ring.map((a, i) => classificarApoio(a, ring[(i + 1) % ring.length]!, apoios));
    const simples = simplificarAnelComApoios(ring, rawApoios);
    const boundary = simples.boundary.map(limpo);
    const apoiosBorda = simples.apoiosBorda;
    const furosLimpos = furos.map((f) => limparColineares(f).map(limpo));
    const area = multiArea([poligonoBruto(boundary, furosLimpos)]);
    // No beiral que dá a volta os apoios ficam no anel de dentro: eles também contam para o balanço.
    const todos = [...apoiosBorda, ...furosLimpos.flatMap((f) => f.map((a, i) => classificarApoio(a, f[(i + 1) % f.length]!, apoios)))];
    const idsEixo = new Set(todos.filter((x) => x.tipo === 'eixo' && x.vigaId).map((x) => x.vigaId));
    const temFace = apoiosBorda.some((x) => x.tipo === 'face');
    const temLivre = apoiosBorda.some((x) => x.tipo === 'livre');
    const balanco = !temFace && temLivre && idsEixo.size >= 1 && apoiosBorda.length > 1;
    return {
      boundary,
      holes: furosLimpos,
      area,
      ...(grupo !== undefined ? { grupoLancamento: grupo } : {}),
      apoiosBorda,
      ...(balanco ? { balanco: true } : {}),
    };
  });

  // Ordem de leitura: linhas de cima para baixo, depois da esquerda para a direita.
  const infos = paineis.map((p) => {
    const b = boxOf(p.boundary);
    return { p, cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, h: b.maxY - b.minY };
  });
  infos.sort((a, b) => {
    const tol = Math.min(a.h, b.h) * 0.4;
    if (Math.abs(a.cy - b.cy) > tol) return b.cy - a.cy;
    return a.cx - b.cx;
  });
  const resultado = infos.map(({ p }, i) => ({
    ...p,
    marca: `L${i + 1}`,
    ordemLeitura: i + 1,
  }));
  return { paineis: resultado, ignoradas };
}

/** Atalho para uma laje existente: mesma conta do contorno livre, com os furos e a espessura do tipo. */
export function dividirLajeExistente(
  p: Project,
  slab: Pick<Slab, 'boundary' | 'holes' | 'typeId' | 'levelId' | 'heightOffset'>,
  opcoes: OpcoesPaineisLaje = {},
): ResultadoPaineisLaje {
  return dividirLajePorVigas(p, {
    boundary: slab.boundary,
    holes: slab.holes,
    typeId: slab.typeId,
    levelId: slab.levelId,
    heightOffset: slab.heightOffset,
    ...opcoes,
  });
}

export const calcularPaineisLaje = dividirLajePorVigas;
export const paineisDaLaje = dividirLajePorVigas;
