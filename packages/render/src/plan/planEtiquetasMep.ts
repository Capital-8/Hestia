import type { EtiquetasMep } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { LabelOp } from './types.ts';
import { caixasSobrepostas, mmNoModelo, type CaixaRotulo } from './roofsRotulos.ts';

/*
 * Etiquetas MEP na planta (ficha F8). Texto e posição puros: o desenho (planTubo, planComponents) só junta as peças. Cada
 * etiqueta usa `papel` (mm de papel), então o tamanho acompanha a escala como as cotas e os rótulos de ambiente.
 */

/** Uma etiqueta candidata: a de maior prioridade fica; a que colide com uma já aceita some (ordem estável). */
export interface EtiquetaMep {
  label: LabelOp;
  prioridade: number;
}

/** Prioridades: quadro > circuito > tubo > conexão. Empate mantém a ordem de criação. */
export const PRIORIDADE_ETIQUETA = { quadro: 4, circuito: 3, tubo: 2, conexao: 1 } as const;

/** Altura do texto de etiqueta em mm de papel, e folga entre a etiqueta e a linha (mm de papel). */
export const FONTE_ETIQUETA_MM = 2.5;
export const FOLGA_ETIQUETA_MM = 1.5;

const com1 = (n: number): string => n.toFixed(1).replace('.', ','); // units-ok: texto de etiqueta (declividade em %)
const com2 = (n: number): string => n.toFixed(2).replace('.', ','); // units-ok: texto de etiqueta (cota em m)

/** Dados de um tubo para o texto: DN, z do eixo (início e fim), e o nome do sistema, se houver. */
export interface DadosEtiquetaTubo {
  dn?: number;
  zInicio: number;
  zFim: number;
  /** Tubo vertical (prumada): sem declividade; a cota vira 'sobe/desce a z'. */
  vertical: boolean;
  /** Inclinação do tubo (|Δz| / comprimento), 0 se horizontal. */
  declividade: number;
  sistema?: string;
}

/** Texto do tubo conforme as categorias ligadas; vazio = nada a escrever. */
export function textoEtiquetaTubo(d: DadosEtiquetaTubo, e: EtiquetasMep): string {
  const partes: string[] = [];
  if (e.tuboDn && typeof d.dn === 'number' && Number.isFinite(d.dn)) partes.push(`DN ${Math.round(d.dn)}`);
  if (e.tuboCota) {
    if (d.vertical) partes.push(`${d.zFim > d.zInicio ? 'sobe' : 'desce'} a z ${com2(d.zFim)} m`);
    else partes.push(`z ${com2((d.zInicio + d.zFim) / 2)} m`);
  }
  if (e.tuboDeclividade && !d.vertical && d.declividade > 1e-4) partes.push(`${com1(d.declividade * 100)}%`);
  if (e.tuboSistema && d.sistema) partes.push(d.sistema);
  return partes.join('  ');
}

/** Ângulo do texto em graus, normalizado para (-90, 90]: o texto fica sempre para cima, em qualquer rotação. */
export function anguloLegivel(dxModelo: number, dyModelo: number): number {
  let ang = (Math.atan2(dyModelo, dxModelo) * 180) / Math.PI;
  if (ang > 90) ang -= 180;
  if (ang <= -90) ang += 180;
  return ang;
}

/**
 * Âncora de uma etiqueta de tubo: no meio do trecho, deslocada perpendicular ao eixo pelo raio do tubo mais a folga, para não
 * cobrir a linha. Prumada (`b` ausente): ao lado do círculo, à direita. `raioM` e coordenadas em metros do modelo.
 */
export function ancoraEtiquetaTubo(a: Vec2, b: Vec2 | undefined, raioM: number, escala: number): Pick<LabelOp, 'at' | 'rotation' | 'papel'> {
  const desvioMm = raioM * (1000 / escala) + FOLGA_ETIQUETA_MM;
  if (!b) {
    return { at: { x: a.x, y: a.y }, rotation: 0, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: desvioMm, ux: 1, uy: 0 } } };
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Normal ao eixo no modelo (y para cima) convertida para a tela (y para baixo), que é a convenção do `desvio`.
  const nx = -dy / len;
  const ny = dx / len;
  return {
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    rotation: -anguloLegivel(dx, dy),
    papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: desvioMm, ux: nx, uy: -ny } },
  };
}

/**
 * Caixa ocupada pela etiqueta em metros do modelo (centrada, com a rotação): o retângulo envolvente do texto girado.
 * Sem medidas em papel a etiqueta não colide (fica de fora do teste).
 */
export function caixaDaEtiqueta(l: LabelOp): CaixaRotulo | null {
  const pp = l.papel;
  if (!pp || pp.fontMm === undefined) return null;
  const d = pp.desvio;
  const m = d ? mmNoModelo(d.mm, pp.escala) : 0;
  const cx = l.at.x + (d?.ux ?? 0) * m;
  const cy = l.at.y - (d?.uy ?? 0) * m;
  const w = mmNoModelo(l.text.length * pp.fontMm * 0.6, pp.escala);
  const h = mmNoModelo(pp.fontMm * 1.2, pp.escala);
  const t = ((l.rotation ?? 0) * Math.PI) / 180;
  const hx = (Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t))) / 2;
  const hy = (Math.abs(w * Math.sin(t)) + Math.abs(h * Math.cos(t))) / 2;
  return { minX: cx - hx, minY: cy - hy, maxX: cx + hx, maxY: cy + hy };
}

/**
 * Regra de colisão, determinística: por prioridade (maior primeiro; empate pela ordem de criação), cada etiqueta fica se
 * não cobre uma já aceita; senão some. Etiqueta sem medidas em papel passa sem teste.
 */
export function resolverColisoesEtiquetas(itens: readonly EtiquetaMep[]): LabelOp[] {
  const ordem = itens.map((it, i) => ({ it, i })).sort((a, b) => b.it.prioridade - a.it.prioridade || a.i - b.i);
  const aceitas: { label: LabelOp; caixa: CaixaRotulo | null }[] = [];
  for (const { it } of ordem) {
    const caixa = caixaDaEtiqueta(it.label);
    const colide = caixa !== null && aceitas.some((a) => a.caixa !== null && caixasSobrepostas(a.caixa, caixa));
    if (!colide) aceitas.push({ label: it.label, caixa });
  }
  // Devolve na ordem original (a do desenho não muda com a colisão).
  const aceitos = new Set(aceitas.map((a) => a.label));
  return itens.filter((it) => aceitos.has(it.label)).map((it) => it.label);
}
