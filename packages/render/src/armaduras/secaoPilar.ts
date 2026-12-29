import {
  columnElevationSpan,
  columnPolygon,
  findColumnType,
  formatarDecimalDetalhamento,
  recobrimentoEfetivo,
  type Lang,
  type ArmaduraBarra,
  type Column,
  type Id,
  type Project,
} from '@hestia/model';
import { armaduraDoElementoCache } from './cache.ts';
import type { ChamadaPlantaArmadura, PontoPlantaArmadura, PrimitivaPlantaArmadura } from './planta.ts';

/**
 * Seção horizontal de pilar para detalhamento (vista opcional, escala padrão 1:20): contorno do concreto, estribo com
 * gancho, longitudinais como círculos cheios e cotas de cobrimento (em cm, sem unidade). Pura, em metros e no referencial
 * local do pilar (centro na origem, eixos alinhados à rotação do pilar). Sem cálculo e sem verificação de norma.
 */

export const ESCALA_SECAO_PILAR = 20;

export interface CotaSecaoPilar {
  id: string;
  valorMm: number;
  /** Texto em cm, sem unidade (convenção de cotas). */
  texto: string;
  /** Pontos medidos (face do concreto → face interna do cobrimento), em coordenadas locais. */
  a: PontoPlantaArmadura;
  b: PontoPlantaArmadura;
}

export interface OpcoesSecaoHorizontalPilar {
  /** Escala denominador do detalhe; padrão 20 (1:20). */
  escala?: number;
  /** Cota absoluta do plano de corte; ausente = meio da altura do pilar. */
  planoZ?: number;
  /** Alternativa a `planoZ`: deslocamento (m) a partir da base do pilar. */
  cutOffsetM?: number;
  /** Idioma do separador decimal dos textos das cotas (padrão português). */
  lang?: Lang;
}

export interface ResultadoSecaoHorizontalPilar {
  colunaId: Id;
  escala: number;
  recobrimentoMm: number;
  primitivas: PrimitivaPlantaArmadura[];
  chamadas: ChamadaPlantaArmadura[];
  cotas: CotaSecaoPilar[];
  caixa: { minX: number; minY: number; maxX: number; maxY: number };
  avisos: string[];
}

const cachePorProjeto = new WeakMap<Project, Map<string, ResultadoSecaoHorizontalPilar>>();
let montagens = 0;
let reusos = 0;

export function zerarEstatisticasSecaoPilar(): void {
  montagens = 0;
  reusos = 0;
}

export function estatisticasSecaoPilar(): { montagens: number; reusos: number } {
  return { montagens, reusos };
}

function textoCm(mm: number, lang: Lang = 'pt'): string {
  const cm = mm / 10;
  if (!Number.isFinite(cm)) return '0';
  return formatarDecimalDetalhamento(Math.round(cm * 100) / 100, 2, lang);
}

function limpar(pontos: readonly PontoPlantaArmadura[]): PontoPlantaArmadura[] {
  const out: PontoPlantaArmadura[] = [];
  for (const p of pontos) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const u = out[out.length - 1];
    if (u && Math.hypot(u.x - p.x, u.y - p.y) <= 1e-5) continue;
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

function eixoVerticalLocal(
  bar: ArmaduraBarra,
  col: Column,
): { x: number; y: number; zMedio: number } | null {
  const cos = Math.cos(col.rotation);
  const sin = Math.sin(col.rotation);
  const local = (p: readonly number[]): [number, number, number] => {
    const dx = p[0]! - col.at.x;
    const dy = p[1]! - col.at.y;
    return [dx * cos + dy * sin, -dx * sin + dy * cos, p[2]!];
  };
  const pontos = (bar.pontos ?? [])
    .filter((p) => Array.isArray(p) && p.length >= 3 && p.every((v) => Number.isFinite(v)))
    .map(local);
  if (pontos.length === 0) return null;
  let melhor = -1;
  let melhorDz = 0;
  let somaZ = 0;
  for (let i = 0; i < pontos.length; i++) {
    somaZ += pontos[i]![2];
    if (i === 0) continue;
    const dz = Math.abs(pontos[i]![2] - pontos[i - 1]![2]);
    if (dz > melhorDz) {
      melhorDz = dz;
      melhor = i;
    }
  }
  if (melhor > 0 && melhorDz > 1e-4) {
    const a = pontos[melhor - 1]!;
    const b = pontos[melhor]!;
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, zMedio: somaZ / pontos.length };
  }
  const p0 = pontos[0]!;
  return { x: p0[0], y: p0[1], zMedio: somaZ / pontos.length };
}

function zMedioBarra(bar: ArmaduraBarra): number {
  const pontos = (bar.pontos ?? []).filter((p) => Array.isArray(p) && p.length >= 3 && Number.isFinite(p[2]));
  if (pontos.length === 0) return 0;
  let soma = 0;
  for (const p of pontos) soma += p[2]!;
  return soma / pontos.length;
}

function recobrimentoDoPilar(project: Project, col: Column): number {
  const tipo = findColumnType(project, col.typeId);
  const rec = recobrimentoEfetivo(col as unknown as { recobrimentoMm?: number }, tipo as unknown as { recobrimentoMm?: number });
  if (typeof rec === 'number' && Number.isFinite(rec) && rec > 0) return rec;
  for (const r of armaduraDoElementoCache(project, col).regras) {
    if (typeof r.recobrimentoMm === 'number' && Number.isFinite(r.recobrimentoMm) && r.recobrimentoMm > 0) return r.recobrimentoMm;
  }
  return 25;
}

function cotaDeCobrimento(
  id: string,
  valorMm: number,
  face: PontoPlantaArmadura,
  interno: PontoPlantaArmadura,
  direcaoOffset: PontoPlantaArmadura,
  out: { primitivas: PrimitivaPlantaArmadura[]; chamadas: ChamadaPlantaArmadura[]; cotas: CotaSecaoPilar[] },
  colunaId: Id,
  elementoKind: 'column',
  lang: Lang,
): void {
  const { x: ox, y: oy } = direcaoOffset;
  const af = { x: face.x + ox, y: face.y + oy };
  const bf = { x: interno.x + ox, y: interno.y + oy };
  const linha = (pontos: PontoPlantaArmadura[], sufixo: string, fechada = false): void => {
    out.primitivas.push({
      tipo: 'linha',
      id: `${id}:${sufixo}`,
      elementoId: colunaId,
      elementoKind,
      papel: 'longitudinal',
      bitolaMm: 0,
      material: 'cota',
      pontos,
      fechada,
      espessuraM: 0,
      traco: 'cota',
    });
  };
  linha([af, bf], 'linha');
  // Linhas de chamada (testemunhos) e marcas nas pontas.
  linha([face, af], 'testemunho1');
  linha([interno, bf], 'testemunho2');
  const dx = bf.x - af.x;
  const dy = bf.y - af.y;
  const len = Math.hypot(dx, dy) || 1;
  const tx = -dy / len;
  const ty = dx / len;
  const tick = 0.012;
  linha([{ x: af.x - tx * tick, y: af.y - ty * tick }, { x: af.x + tx * tick, y: af.y + ty * tick }], 'marca1');
  linha([{ x: bf.x - tx * tick, y: bf.y - ty * tick }, { x: bf.x + tx * tick, y: bf.y + ty * tick }], 'marca2');
  const texto = textoCm(valorMm, lang);
  const mid = { x: (af.x + bf.x) / 2, y: (af.y + bf.y) / 2 };
  out.chamadas.push({
    id: `${id}:texto`,
    elementoId: colunaId,
    papel: 'longitudinal',
    at: { x: mid.x + ox * 1.8, y: mid.y + oy * 1.8 },
    texto,
  });
  out.cotas.push({
    id,
    valorMm,
    texto,
    a: { x: face.x, y: face.y },
    b: { x: interno.x, y: interno.y },
  });
}

/**
 * Monta a seção horizontal de um pilar. Memoizada por projeto, pilar, corte e escala; o projeto é imutável.
 * Devolve resultado vazio com aviso quando o pilar não existe.
 */
export function projetarSecaoHorizontalPilar(
  project: Project,
  columnId: Id,
  opts: OpcoesSecaoHorizontalPilar = {},
): ResultadoSecaoHorizontalPilar {
  const escala = typeof opts.escala === 'number' && Number.isFinite(opts.escala) && opts.escala > 0 ? opts.escala : ESCALA_SECAO_PILAR;
  const col = project.elements[columnId];
  const caixaVazia = { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 };
  const lang = opts.lang ?? 'pt';
  const chave = `${columnId}|${escala}|${opts.planoZ ?? ''}|${opts.cutOffsetM ?? ''}|${lang}`;
  let porChave = cachePorProjeto.get(project);
  if (!porChave) {
    porChave = new Map();
    cachePorProjeto.set(project, porChave);
  }
  const salvo = porChave.get(chave);
  if (salvo) {
    reusos += 1;
    return salvo;
  }
  montagens += 1;
  if (!col || col.kind !== 'column') {
    const vazio: ResultadoSecaoHorizontalPilar = {
      colunaId: columnId,
      escala,
      recobrimentoMm: 25,
      primitivas: [],
      chamadas: [],
      cotas: [],
      caixa: caixaVazia,
      avisos: [`Pilar "${columnId}" não encontrado para a seção horizontal.`],
    };
    porChave.set(chave, vazio);
    return vazio;
  }
  const tipo = findColumnType(project, col.typeId);
  const arm = armaduraDoElementoCache(project, col);
  const avisos = [...arm.avisos];
  const primitivas: PrimitivaPlantaArmadura[] = [];
  const chamadas: ChamadaPlantaArmadura[] = [];
  const cotas: CotaSecaoPilar[] = [];

  // Contorno do concreto no referencial local (sem rotação/translação do pilar).
  const contorno = columnPolygon({ at: { x: 0, y: 0 }, rotation: 0 }, tipo).map((p) => ({ x: p.x, y: p.y }));
  if (contorno.length >= 3) {
    primitivas.push({
      tipo: 'linha',
      id: `${col.id}:secao:contorno`,
      elementoId: col.id,
      elementoKind: 'column',
      papel: 'longitudinal',
      bitolaMm: 0,
      material: 'contorno',
      pontos: contorno,
      fechada: true,
      espessuraM: 0,
      contorno: true,
      traco: 'contorno',
    });
  }
  const xs = contorno.map((p) => p.x);
  const ys = contorno.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const largura = maxX - minX;
  const profundidade = maxY - minY;
  const cos = Math.cos(col.rotation);
  const sin = Math.sin(col.rotation);
  const paraLocal = (p: readonly number[]): PontoPlantaArmadura => {
    const dx = p[0]! - col.at.x;
    const dy = p[1]! - col.at.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };

  const span = columnElevationSpan(project, col);
  const zCut =
    typeof opts.planoZ === 'number' && Number.isFinite(opts.planoZ)
      ? opts.planoZ
      : span.z0 + (typeof opts.cutOffsetM === 'number' && Number.isFinite(opts.cutOffsetM) ? opts.cutOffsetM : span.height / 2);

  for (const b of arm.barras) {
    if (b.papel !== 'longitudinal') continue;
    const eixo = eixoVerticalLocal(b, col);
    if (!eixo) continue;
    primitivas.push({
      tipo: 'dot',
      id: `${b.id}:secao:dot`,
      barraId: b.id,
      elementoId: col.id,
      elementoKind: 'column',
      papel: b.papel,
      ...(b.face !== undefined ? { face: b.face } : {}),
      bitolaMm: b.bitolaMm,
      material: b.material,
      x: eixo.x,
      y: eixo.y,
      diametroM: b.bitolaMm / 1000,
    });
  }

  const estribos = arm.barras.filter((b) => b.papel === 'estribo' || b.papel === 'estriboVertical');
  let estribo: ArmaduraBarra | null = null;
  let melhorDz = Infinity;
  for (const b of estribos) {
    const d = Math.abs(zMedioBarra(b) - zCut);
    if (d < melhorDz) {
      melhorDz = d;
      estribo = b;
    }
  }
  if (estribo) {
    const pts = limpar((estribo.pontos ?? []).map(paraLocal));
    if (pts.length >= 2) {
      primitivas.push({
        tipo: 'linha',
        id: `${estribo.id}:secao:estribo`,
        barraId: estribo.id,
        elementoId: col.id,
        elementoKind: 'column',
        papel: estribo.papel,
        ...(estribo.face !== undefined ? { face: estribo.face } : {}),
        bitolaMm: estribo.bitolaMm,
        material: estribo.material,
        pontos: pts,
        fechada: false,
        espessuraM: estribo.bitolaMm / 1000,
      });
    }
  }

  const recobrimentoMm = recobrimentoDoPilar(project, col);
  const coverM = recobrimentoMm / 1000;
  const offSet = 0.035;
  // Duas cotas de cobrimento: face inferior (horizontal) e face esquerda (vertical).
  cotaDeCobrimento(
    `${col.id}:secao:cota-inferior`,
    recobrimentoMm,
    { x: minX, y: minY },
    { x: minX + coverM, y: minY },
    { x: 0, y: -offSet },
    { primitivas, chamadas, cotas },
    col.id,
    'column',
    lang,
  );
  cotaDeCobrimento(
    `${col.id}:secao:cota-esquerda`,
    recobrimentoMm,
    { x: minX, y: minY },
    { x: minX, y: minY + coverM },
    { x: -offSet, y: 0 },
    { primitivas, chamadas, cotas },
    col.id,
    'column',
    lang,
  );

  const resultado: ResultadoSecaoHorizontalPilar = {
    colunaId: col.id,
    escala,
    recobrimentoMm,
    primitivas,
    chamadas,
    cotas,
    caixa: {
      minX: minX - 0.12,
      minY: minY - 0.12,
      maxX: maxX + 0.08,
      maxY: maxY + 0.08,
    },
    avisos: [...new Set(avisos)],
  };
  void largura;
  void profundidade;
  porChave.set(chave, resultado);
  return resultado;
}

/** Caixa de enquadramento (m, no referencial local `(u,v)` da vista) para a seção horizontal de pilar. */
export function caixaDaSecaoHorizontalPilar(project: Project, columnId: Id, opts: OpcoesSecaoHorizontalPilar = {}): { minX: number; minY: number; maxX: number; maxY: number } {
  return projetarSecaoHorizontalPilar(project, columnId, opts).caixa;
}
