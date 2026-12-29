import type { FileiraParaRotuloFiacao, OpcoesRoteamentoFiacao, PontoRoteavelFiacao, SegmentoRotaFiacao } from './quadroFiacaoRoteadorTipos.ts';
import type { FioRoteavelFiacao, RotaFioFisico } from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';

/*
 * Utilidades puras do roteador da fiação do quadro: intervalos livres, rótulos dos canais e trechos das rotas.
 */

export function uniaoIntervalos(intervalos: Array<[number, number]>): Array<[number, number]> {
  const validos = intervalos.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of validos) {
    const ultimo = out[out.length - 1];
    if (ultimo && a <= ultimo[1] + 1e-7) ultimo[1] = Math.max(ultimo[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function complemento(ocupados: Array<[number, number]>, min: number, max: number): Array<[number, number]> {
  const unidos = uniaoIntervalos(ocupados.map(([a, b]) => [Math.max(min, a), Math.min(max, b)] as [number, number]).filter(([a, b]) => b > a));
  const out: Array<[number, number]> = [];
  let cursor = min;
  for (const [a, b] of unidos) {
    if (a > cursor + 1e-6) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (max > cursor + 1e-6) out.push([cursor, max]);
  return out;
}

export function rotuloCanalHorizontal(zCentro: number, fileiras: readonly FileiraParaRotuloFiacao[]): string {
  if (fileiras.length === 0) return 'canal horizontal';
  const ordenadas = [...fileiras].sort((a, b) => ((b.zMin + b.zMax) / 2) - ((a.zMin + a.zMax) / 2));
  let acima = 0;
  for (const f of ordenadas) {
    const centro = (f.zMin + f.zMax) / 2;
    if (centro > zCentro) acima += 1;
  }
  if (acima === 0) return `canal acima da fileira ${ordenadas[0]!.indice}`;
  if (acima >= ordenadas.length) return `canal abaixo da fileira ${ordenadas[ordenadas.length - 1]!.indice}`;
  const filaAcima = ordenadas[acima - 1]!.indice;
  const filaAbaixo = ordenadas[acima]!.indice;
  return `canal entre as fileiras ${Math.min(filaAcima, filaAbaixo)} e ${Math.max(filaAcima, filaAbaixo)}`;
}

export function rotuloCanalVertical(indice: number, total: number): string {
  if (indice === 0) return 'canal lateral esquerdo';
  if (indice === total - 1 && total > 1) return 'canal lateral direito';
  return `canal do vão vertical ${indice}`;
}

export function sugestaoDoCanal(rotulo: string): string {
  if (rotulo.includes('entre as fileiras') || rotulo.includes('acima da fileira')) return 'aumente o espaçamento dos trilhos (ou a altura da caixa)';
  if (rotulo.includes('abaixo da fileira')) return 'mude o barramento de lado ou aumente a altura da caixa';
  if (rotulo.includes('lateral') || rotulo.includes('vão')) return 'aumente a largura da caixa ou use mais um canal lateral';
  return 'aumente o espaço livre do canal ou distribua melhor os fios';
}

export function pontosComoMapa(pontos: OpcoesRoteamentoFiacao['pontos']): ReadonlyMap<string, PontoRoteavelFiacao> {
  if (pontos instanceof Map) return pontos;
  return new Map(Object.entries(pontos));
}

export function segmentosDe(plan: ReadonlyArray<[number, number]>): SegmentoRotaFiacao[] {
  const out: SegmentoRotaFiacao[] = [];
  for (let i = 0; i + 1 < plan.length; i++) {
    const a = plan[i]!;
    const b = plan[i + 1]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
    out.push({ x1: a[0], z1: a[1], x2: b[0], z2: b[1] });
  }
  return out;
}

export function criarRotaVaziaFiacao(fio: FioRoteavelFiacao, semRota: boolean, fatorRaio: number): RotaFioFisico {
  return {
    fioId: fio.id, de: fio.de, para: fio.para, pontos: [], pontos2d: [], raios: [], comprimentoMm: 0,
    diametroMm: fio.diametroMm, raioMinimoMm: r3(fatorRaio * fio.diametroMm), camada: 0, deslocamentoCamadaMm: 0,
    canais: [], excedeCanal: false, semRota, cruzamentos: 0, trechos: [],
  };
}
