/**
 * Funções puras de apoio ao ciclo de refino de móveis (`cicloRefinoMovel.ts`).
 */

import type { ChatDiffMedida } from '../chat.ts';
import { isRecord } from './util.ts';

export function extrairAvisosConferir(bruto: unknown): { tipo: string; mensagem: string }[] {
  if (!isRecord(bruto) || !Array.isArray(bruto.avisos)) return [];
  return bruto.avisos
    .filter(isRecord)
    .map((a) => ({
      tipo: typeof a.tipo === 'string' ? a.tipo : 'erro',
      mensagem: typeof a.mensagem === 'string' ? a.mensagem : 'aviso de conferência',
    }));
}

export function extrairMedidas(bruto: unknown): ChatDiffMedida[] {
  if (!isRecord(bruto) || !Array.isArray(bruto.medidas)) return [];
  const out: ChatDiffMedida[] = [];
  for (const m of bruto.medidas) {
    if (!isRecord(m) || typeof m.nome !== 'string') continue;
    const fichaMm = typeof m.fichaMm === 'number' ? m.fichaMm : null;
    const modeloMm = typeof m.modeloMm === 'number' ? m.modeloMm : null;
    const diferencaMm = typeof m.diferencaMm === 'number' ? m.diferencaMm : null;
    const diferencaPct = typeof m.diferencaPct === 'number' ? m.diferencaPct : null;
    if (fichaMm === null || modeloMm === null || diferencaMm === null || diferencaPct === null) continue;
    out.push({ nome: m.nome, fichaMm, modeloMm, diferencaMm, diferencaPct });
  }
  return out;
}

/** Extrai tolerância percentual explícita do pedido (ex.: "tolerância de 3%", "±2%", "+/- 5%"). */
export function extrairToleranciaPctPedido(pedido: string): number | undefined {
  const m =
    pedido.match(/toler[aâ]ncia(?:\s+de)?\s*(\d+(?:[.,]\d+)?)\s*%/i) ??
    pedido.match(/(?:±|\+\/-)\s*(\d+(?:[.,]\d+)?)\s*%/);
  if (!m) return undefined;
  const val = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(val) || val < 0 || val > 50) return undefined;
  return val;
}

/** Lê medidas pedidas (`L`, `P`, `A`) do snapshot da família quando disponíveis. */
export function extrairMedidasDoSnapshot(snapshot: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(snapshot) || !Array.isArray(snapshot.parametros)) return out;
  const mapa: Record<string, string> = { L: 'largura', P: 'profundidade', A: 'altura' };
  for (const p of snapshot.parametros) {
    if (!isRecord(p) || typeof p.id !== 'string') continue;
    const nome = mapa[p.id];
    if (!nome) continue;
    const val = typeof p.padrao === 'number' && Number.isFinite(p.padrao) && p.padrao > 0 ? p.padrao : null;
    if (val !== null) out[nome] = val;
  }
  return out;
}

/** Devolve os nomes das medidas pedidas que não apareceram no resultado de `criador.comparar`. */
export function medidasPedidasFaltantes(
  fichaMm: Readonly<Record<string, number>>,
  medidas: readonly ChatDiffMedida[],
): string[] {
  const medidasSet = new Set(medidas.map((m) => m.nome.trim().toLowerCase()));
  const faltantes: string[] = [];
  for (const [k, v] of Object.entries(fichaMm)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
    if (!medidasSet.has(k.trim().toLowerCase())) faltantes.push(k);
  }
  return faltantes;
}

export function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}
