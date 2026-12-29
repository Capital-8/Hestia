import type { Component, IfcProperty, Id } from '@hestia/model';
import type { Limites3D, SegmentoReta } from './reconhecerEletricaGeometria.ts';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';

/*
 * Dados de apoio do reconhecimento elétrico (parte 2): leitura tolerante das propriedades de circuito, comando, quadro e
 * potência, e o registro do que já virou componente nativo durante a importação (para ligar portas, circuitos e quadros).
 * Nenhuma regra de norma: só lê o que o arquivo traz e normaliza nomes em português, inglês e espanhol.
 */

export interface EletricoReconhecido {
  entidadeId: number;
  componenteId: Id;
  classe: string;
  conduto: boolean;
  limites: Limites3D | null;
  segmento: SegmentoReta | null;
  props: IfcProperty[];
  /** Nome IFC do produto (atributo 2). */
  nomeIfc: string;
}

export interface EntradaCircuito {
  circuito: string;
  comando?: string;
  quadro?: string;
  tensao?: number;
}

/** Minúsculo e sem acento, mantendo pontuação e números com vírgula/ponto (para extrair medidas e unidades). */
export function minusculo(valor: unknown): string {
  return String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

const PLACEHOLDERS = new Set(['', 'nenhum', 'nenhuma', 'none', 'ninguno', 'ninguna', '-', '$']);

/** Valor de quadro/comando/circuito que significa "não informado". */
export function ehPlaceholder(valor: unknown): boolean {
  const v = normalizarTexto(valor).trim();
  return PLACEHOLDERS.has(v) || /^<.*>$/.test(String(valor ?? '').trim());
}

export function textoDeProps(props: readonly IfcProperty[], nomeNorm: string): string | undefined {
  for (const p of props) {
    if (normalizarTexto(p.name) === nomeNorm && (typeof p.value === 'string' || typeof p.value === 'number' || typeof p.value === 'boolean')) {
      const t = String(p.value).trim();
      if (t) return t;
    }
  }
  return undefined;
}

/** Potência informada no ponto (W/VA como número), sem recalcular nada. */
export function potenciaDoPonto(props: readonly IfcProperty[]): number {
  for (const p of props) {
    const n = normalizarTexto(p.name);
    if (!/potencia|power/.test(n)) continue;
    const valor = typeof p.value === 'number' ? p.value : typeof p.value === 'string' ? Number(minusculo(p.value).replace(',', '.').replace(/[^0-9.+-]/g, '')) : NaN;
    if (Number.isFinite(valor) && valor > 0) return valor;
  }
  return 0;
}

export function tensaoDeTexto(valor: unknown): number | undefined {
  if (typeof valor === 'number') return Number.isFinite(valor) && valor > 0 && valor <= 1000 ? Math.round(valor) : undefined;
  const m = /(\d{2,3}(?:[.,]\d+)?)/.exec(minusculo(valor));
  if (!m) return undefined;
  const n = Number(m[1]!.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n) : undefined;
}

const RE_CIRCUITO = /^(?:circuitos?|circuits?)(?:\s*(\d+))?$/;
const RE_COMANDO = /^(?:comandos?|commands?|interruptor(?:es)?\s+de\s+comando)(?:\s*(\d+))?$/;
const RE_QUADRO = /^(?:quadros?|boards?|panels?|tableros?)(?:\s*(\d+))?$/;
const RE_TENSAO = /^(?:tensao|tension|voltagem|voltage|voltaje)(?:\s*(\d+))?$/;

interface CamposPorIndice {
  circuito?: string;
  comando?: string;
  quadro?: string;
  tensao?: number;
}

function indiceDe(nomeNorm: string, re: RegExp): number | null {
  const m = re.exec(nomeNorm);
  if (!m) return null;
  return m[1] !== undefined ? Number(m[1]) : 0;
}

/** Entradas Circuito_N/Comando_N/Quadro_N/Tensão_N (variações e inglês) de um elemento. */
export function circuitosDasPropriedades(props: readonly IfcProperty[]): EntradaCircuito[] {
  const porIndice = new Map<number, CamposPorIndice>();
  const campos = (i: number): CamposPorIndice => {
    let c = porIndice.get(i);
    if (!c) { c = {}; porIndice.set(i, c); }
    return c;
  };
  for (const p of props) {
    if (p.value === undefined) continue;
    const n = normalizarTexto(p.name).trim();
    const texto = String(p.value).trim();
    if (!texto) continue;
    const iCirc = indiceDe(n, RE_CIRCUITO);
    if (iCirc !== null) { campos(iCirc).circuito = texto; continue; }
    const iCmd = indiceDe(n, RE_COMANDO);
    if (iCmd !== null) { campos(iCmd).comando = texto; continue; }
    const iQuadro = indiceDe(n, RE_QUADRO);
    if (iQuadro !== null) { campos(iQuadro).quadro = texto; continue; }
    const iTensao = indiceDe(n, RE_TENSAO);
    if (iTensao !== null) {
      const t = tensaoDeTexto(p.value);
      if (t !== undefined) campos(iTensao).tensao = t;
    }
  }
  const out: EntradaCircuito[] = [];
  for (const [indice, c] of [...porIndice.entries()].sort((a, b) => a[0] - b[0])) {
    if (!c.circuito || ehPlaceholder(c.circuito)) continue;
    const comando = c.comando && !ehPlaceholder(c.comando) ? c.comando : undefined;
    const quadro = c.quadro && !ehPlaceholder(c.quadro) ? c.quadro : undefined;
    out.push({ circuito: c.circuito, ...(comando ? { comando } : {}), ...(quadro ? { quadro } : {}), ...(c.tensao !== undefined ? { tensao: c.tensao } : {}) });
    void indice;
  }
  return out;
}

export function ehInterruptor(comp: Component): boolean {
  return /^fam_(interruptor|placa_modular)/.test(comp.familyId);
}

export function ehLuminaria(comp: Component): boolean {
  return /^fam_(luz_|luminaria_|ponto_luz)/.test(comp.familyId);
}

export function ehQuadroEletrico(comp: Component): boolean {
  return comp.familyId === 'fam_quadro_distribuicao_eletrico' || comp.familyId === 'fam_quadro_distribuicao' || comp.familyId === 'fam_quadro_geral';
}

export function nomeQuadroNormalizado(nome: string): string {
  return normalizarTexto(nome).replace(/\s+/g, ' ').trim();
}
