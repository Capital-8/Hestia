import type { Id } from '@hestia/model';
import type { Pt3 } from './ifc.ts';
import type { Ctx } from './mapping.ts';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';
import type { StepEntity } from './step.ts';
import type { EletricoReconhecido } from './reconhecerEletricaDados.ts';

/*
 * Geometria e escolha de alvo das ligações elétricas importadas: tolerância medida nas referências, seleção entre peças
 * (contenção ou mais próxima com margem clara) e ordenação estável das pontas, independente da ordem do arquivo.
 */

export const TOLERANCIA_LIGACAO_ELETRICA_M = 0.025;
const MARGEM_CLARA_M = 0.005;
export const CELL = Math.max(TOLERANCIA_LIGACAO_ELETRICA_M * 4, 0.25);

export interface PortaResolvida {
  id: string;
  dominio: string;
  posicao: Pt3;
  direcao: Pt3;
}

export interface Ponta {
  compId: Id;
  portaId: string;
  dominio: string;
  pos: Pt3;
  ligada: boolean;
  estado: 'livre' | 'ambigua' | 'solta' | 'pendente';
  alvo: CaixaAlvo | null;
}

export interface CaixaAlvo {
  compId: Id;
  min: Pt3;
  max: Pt3;
  info: EletricoReconhecido;
}

export interface AlvoCandidato {
  caixa: CaixaAlvo;
  dist: number;
}

export function distancia(a: Pt3, b: Pt3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function distanciaCaixa(p: Pt3, c: CaixaAlvo): number {
  const dx = Math.max(c.min.x - p.x, 0, p.x - c.max.x);
  const dy = Math.max(c.min.y - p.y, 0, p.y - c.max.y);
  const dz = Math.max(c.min.z - p.z, 0, p.z - c.max.z);
  return Math.hypot(dx, dy, dz);
}

function volumeCaixa(c: CaixaAlvo): number {
  return (c.max.x - c.min.x) * (c.max.y - c.min.y) * (c.max.z - c.min.z);
}

const ordenarId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const coord = (v: number): string => Math.round(v * 1e6).toString();

/** Ordem geométrica estável (posição, componente e porta): a mesma em qualquer ordem de elementos do arquivo. */
export function chavePonta(p: Ponta): string {
  return `${coord(p.pos.x)}|${coord(p.pos.y)}|${coord(p.pos.z)}|${p.compId}|${p.portaId}`;
}

export function ordenarPontas(pontas: readonly Ponta[]): Ponta[] {
  return [...pontas].sort((a, b) => ordenarId(chavePonta(a), chavePonta(b)));
}

export function escolherPortaAlvo(caixa: CaixaAlvo, ponta: Ponta, portas: readonly PortaResolvida[]): PortaResolvida | null {
  if (portas.length === 0) return null;
  const c = {
    x: (caixa.min.x + caixa.max.x) / 2,
    y: (caixa.min.y + caixa.max.y) / 2,
    z: (caixa.min.z + caixa.max.z) / 2,
  };
  let vx = ponta.pos.x - c.x, vy = ponta.pos.y - c.y, vz = ponta.pos.z - c.z;
  const vl = Math.hypot(vx, vy, vz);
  if (vl > 1e-9) { vx /= vl; vy /= vl; vz /= vl; }
  let melhor: PortaResolvida | null = null;
  let melhorAlinhamento = -Infinity;
  let melhorDistancia = Infinity;
  for (const p of portas) {
    const dl = Math.hypot(p.direcao.x, p.direcao.y, p.direcao.z) || 1;
    const alinhamento = vl > 1e-9 ? (p.direcao.x * vx + p.direcao.y * vy + p.direcao.z * vz) / dl : 0;
    const d = distancia(ponta.pos, p.posicao);
    if (alinhamento > melhorAlinhamento + 0.15 || (Math.abs(alinhamento - melhorAlinhamento) <= 0.15 && d < melhorDistancia)) {
      melhor = p;
      melhorAlinhamento = alinhamento;
      melhorDistancia = d;
    }
  }
  return melhor;
}

/**
 * Escolhe a peça da ponta entre as candidatas. Peça que contém a ponta vence; se mais de uma contém, vence a menor
 * (mais específica, como a caixa dentro da luminária), desde que a diferença de volume seja clara. Sem contenção, vence
 * a mais próxima se a distância à segunda for maior que a margem; empate real devolve `null` (ambígua).
 */
export function escolherAlvo(alvos: readonly AlvoCandidato[]): CaixaAlvo | null {
  if (alvos.length === 0) return null;
  const ordenados = [...alvos].sort((a, b) => ordenarId(a.caixa.compId, b.caixa.compId));
  if (ordenados.length === 1) return ordenados[0]!.caixa;
  const dentro = ordenados.filter((a) => a.dist <= 1e-12);
  if (dentro.length === 1) return dentro[0]!.caixa;
  if (dentro.length > 1) {
    const porVolume = [...dentro].sort((a, b) => volumeCaixa(a.caixa) - volumeCaixa(b.caixa) || ordenarId(a.caixa.compId, b.caixa.compId));
    const v0 = volumeCaixa(porVolume[0]!.caixa);
    const v1 = volumeCaixa(porVolume[1]!.caixa);
    if (v0 > 0 && v0 < v1 * 0.9) return porVolume[0]!.caixa;
    return null;
  }
  const porDist = [...ordenados].sort((a, b) => a.dist - b.dist || ordenarId(a.caixa.compId, b.caixa.compId));
  if (porDist[1]!.dist - porDist[0]!.dist > MARGEM_CLARA_M) return porDist[0]!.caixa;
  return null;
}

/** Produto em vários trechos: a porta do arquivo é de uma das duas pontas livres (a mais próxima; sem posição, pelo nome). */
export function infoDaPorta(ctx: Ctx, infos: readonly EletricoReconhecido[] | undefined, port: StepEntity): EletricoReconhecido | undefined {
  if (!infos || infos.length < 2) return infos?.[0];
  const primeiro = infos[0]!, ultimo = infos[infos.length - 1]!;
  if (ctx.f.ref(port, 5) != null && primeiro.segmento && ultimo.segmento) {
    const ponto = ctx.f.placement(port.args[5]).o;
    return distancia(ponto, primeiro.segmento.a) <= distancia(ponto, ultimo.segmento.b) ? primeiro : ultimo;
  }
  const nomes = [2, 3, 4].map((i) => normalizarTexto(ctx.f.text(port, i)));
  return nomes.some((n) => n === 'b' || n.endsWith(' b')) ? ultimo : primeiro;
}
