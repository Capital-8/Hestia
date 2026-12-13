import { garantirCaixaria } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { Familia, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

type FitaPeca = NonNullable<Peca['fita']>;

/*
 * Acabamentos e fita de borda do móvel (E9): material padrão do corpo (`materialCorpo`), sobreposição de material e
 * fita nos 4 lados por peça (`acabamentos[pecaId]`) e material por parte da fachada (`FrenteModulo.material`). Tudo
 * sobrevive a `sincronizarCaixaria`.
 */

export type LadoFitaPeca = 'n' | 's' | 'l' | 'o';

/**
 * Padrões de fita prontos. `n` é a FRENTE da peça, `s` o fundo, `l` a direita e `o` a esquerda (mesmos nomes do
 * diagrama da peça na interface). Os padrões trocam o mapa inteiro: não sobram lados da fita anterior.
 */
export type PresetFita = 'quatro_lados' | 'so_frente' | 'frente_laterais';

/** Lados de cada padrão, na ordem em que aparecem na interface. */
export const LADOS_DO_PRESET_FITA: Readonly<Record<PresetFita, readonly LadoFitaPeca[]>> = {
  quatro_lados: ['n', 's', 'l', 'o'],
  so_frente: ['n'],
  frente_laterais: ['n', 'l', 'o'],
};

/** Lados (cópia nova) do padrão de fita. Determinístico; nunca lança. */
export function ladosDoPresetFita(preset: PresetFita): LadoFitaPeca[] {
  return [...LADOS_DO_PRESET_FITA[preset]];
}

function limparTexto(valor: string | undefined): string | undefined {
  if (valor === undefined) return undefined;
  const limpo = valor.trim();
  return limpo.length === 0 ? undefined : limpo;
}

/** Aplica `cx.materialCorpo` e `cx.acabamentos` às peças compiladas da caixaria. */
export function aplicarAcabamentosDePecas(pecas: Peca[], cx: Caixaria): Peca[] {
  const matCorpo = limparTexto(cx.materialCorpo);
  const mapa = cx.acabamentos;
  if (matCorpo === undefined && mapa === undefined) return pecas;
  return pecas.map((p) => {
    let atualizado = p;
    if (matCorpo !== undefined && p.material === 'corpo') {
      atualizado = { ...atualizado, material: matCorpo };
    }
    const ov = mapa?.[p.id];
    if (ov !== undefined) {
      atualizado = {
        ...atualizado,
        ...(limparTexto(ov.material) !== undefined ? { material: limparTexto(ov.material)! } : {}),
        ...(ov.fita !== undefined ? { fita: { ...ov.fita } } : {}),
      };
    }
    return atualizado;
  });
}

function garantirEntrada(cx: Caixaria, pecaId: string): { material?: string; fita?: FitaPeca } {
  cx.acabamentos ??= {};
  cx.acabamentos[pecaId] ??= {};
  return cx.acabamentos[pecaId];
}

function limparEntradaSeVazia(cx: Caixaria, pecaId: string): void {
  const mapa = cx.acabamentos;
  if (mapa === undefined) return;
  const ov = mapa[pecaId];
  if (ov !== undefined && ov.material === undefined && ov.fita === undefined) {
    delete mapa[pecaId];
  }
  if (Object.keys(mapa).length === 0) delete cx.acabamentos;
}

/** Define (ou limpa com `undefined`) o material padrão aplicado às peças estruturais do corpo (`corpo`). */
export function definirMaterialDoCorpo(f: Familia, materialId: string | undefined): string | null {
  const cx = garantirCaixaria(f);
  const limpo = limparTexto(materialId);
  if (limpo === undefined) delete cx.materialCorpo;
  else cx.materialCorpo = limpo;
  sincronizarCaixaria(f);
  return null;
}

/** Define (ou restaura para o padrão com `undefined`) o material de uma peça específica (`cx_*` ou livre). */
export function definirMaterialDaPeca(f: Familia, pecaId: string, materialId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(materialId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    if (limpo === undefined) delete entrada.material;
    else entrada.material = limpo;
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  if (limpo !== undefined) peca.material = limpo;
  return null;
}

/** Define (ou remove com `undefined`) a fita de borda de UM lado (`n`/`s`/`l`/`o`) da peça. */
export function definirFitaDaPeca(
  f: Familia,
  pecaId: string,
  lado: LadoFitaPeca,
  fitaId: string | undefined,
): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(fitaId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    const fitaAtual: FitaPeca = { ...(entrada.fita ?? peca.fita ?? {}) };
    if (limpo === undefined) delete fitaAtual[lado];
    else fitaAtual[lado] = limpo;
    entrada.fita = fitaAtual;
    sincronizarCaixaria(f);
    return null;
  }
  const fita: FitaPeca = { ...(peca.fita ?? {}) };
  if (limpo === undefined) delete fita[lado];
  else fita[lado] = limpo;
  if (fita.n === undefined && fita.s === undefined && fita.l === undefined && fita.o === undefined) delete peca.fita;
  else peca.fita = fita;
  return null;
}

/** Aplica a fita nos 4 lados da peça (ou remove os 4 lados quando `fitaId` é `undefined`). */
export function definirFitaQuatroLados(f: Familia, pecaId: string, fitaId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(fitaId);
  const fita: FitaPeca = limpo === undefined ? {} : { n: limpo, s: limpo, l: limpo, o: limpo };
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    garantirEntrada(f.caixaria, pecaId).fita = fita;
    sincronizarCaixaria(f);
    return null;
  }
  if (limpo === undefined) delete peca.fita;
  else peca.fita = fita;
  return null;
}

/**
 * Aplica um padrão de fita à peça, TROCANDO o mapa inteiro: os lados fora do padrão ficam sem fita. Com `fitaId`
 * `undefined` o padrão também limpa os seus lados. É o caminho determinístico para "só a frente" não deixar três lados.
 */
export function definirFitaPreset(
  f: Familia,
  pecaId: string,
  preset: PresetFita,
  fitaId: string | undefined,
): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(fitaId);
  const fita: FitaPeca = {};
  if (limpo !== undefined) {
    for (const lado of LADOS_DO_PRESET_FITA[preset]) fita[lado] = limpo;
  }
  const vazia = Object.keys(fita).length === 0;
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    // Mapa vazio é a sobreposição que apaga até a fita padrão compilada (como `definirFitaQuatroLados(undefined)`).
    garantirEntrada(f.caixaria, pecaId).fita = fita;
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  if (vazia) delete peca.fita;
  else peca.fita = fita;
  return null;
}

/** `true` quando a fita da peça é exatamente a do padrão (mesmos lados e a mesma fita ativa). */
export function fitaSeguePreset(peca: { fita?: FitaPeca | null }, preset: PresetFita, fitaId: string | undefined): boolean {
  const limpo = limparTexto(fitaId);
  const lados = LADOS_DO_PRESET_FITA[preset];
  if (limpo === undefined) return Object.keys(peca.fita ?? {}).length === 0;
  const chaves = Object.keys(peca.fita ?? {});
  return chaves.length === lados.length && lados.every((lado) => peca.fita?.[lado] === limpo);
}

/** Define (ou limpa com `undefined`) o material de uma parte da fachada (`FrenteModulo`). */
export function definirMaterialDaFrente(f: Familia, frenteId: string, materialId: string | undefined): string | null {
  const reg = f.caixaria?.frentes;
  if (reg === undefined) return 'móvel sem fachada ativa';
  const frente = reg.frentes.find((x) => x.id === frenteId);
  if (frente === undefined) return 'frente não existe';
  const limpo = limparTexto(materialId);
  if (limpo === undefined) delete frente.material;
  else frente.material = limpo;
  sincronizarCaixaria(f);
  return null;
}
