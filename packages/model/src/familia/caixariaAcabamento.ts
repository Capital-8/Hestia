import { garantirCaixaria } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { AcabamentoFace, FacePeca, Familia, FuncaoMaterial, Parametro, Peca } from './tipos.ts';
import type { Caixaria } from './tiposCaixaria.ts';

type FitaPeca = NonNullable<Peca['fita']>;

/*
 * Acabamentos e fita de borda do móvel (E9): material padrão do corpo (`materialCorpo`), sobreposição de material e
 * fita nos 4 lados por peça (`acabamentos[pecaId]`), material por função do móvel (`materiaisPorFuncao`, 0.2.9) e
 * aparência por face (`Peca.faces`, 0.2.9). A CHAPA de produção (`Peca.chapa`) fica separada da aparência visual:
 * escolher uma esfera nunca apaga a chapa nem o plano de corte. Tudo sobrevive a `sincronizarCaixaria`.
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

/** Função de produção da peça (material por função do móvel inteiro). */
export function funcaoDaPeca(p: Pick<Peca, 'id' | 'papel'>): FuncaoMaterial {
  if (p.papel === 'porta' || p.papel === 'frente_gaveta') return 'frente';
  if (p.papel === 'tampo') return 'tampo';
  // A caixa da gaveta é interior mesmo quando as laterais dela usam o papel `lateral`.
  if (p.id.startsWith('cx_gav_')) return 'interno';
  if (p.papel === 'fundo') return 'fundo';
  if (p.papel === 'prateleira' || p.papel === 'divisoria') return 'interno';
  return 'externo';
}

/** Aparência visual em vigor na peça (explícita, senão o material antigo). */
export function aparenciaDaPeca(p: Pick<Peca, 'material' | 'aparencia'>): string | undefined {
  return limparTexto(p.aparencia) ?? limparTexto(p.material);
}

function parametrosChapa(parametros: readonly Parametro[] | undefined): ReadonlySet<string> {
  return new Set((parametros ?? []).filter((p) => p.tipo === 'chapa').map((p) => p.id));
}

/**
 * Chapa de produção da peça: `chapa` explícita ou, no modelo antigo, o `material` quando ele é um parâmetro `chapa`.
 * É o que a lista de corte e o plano de chapa usam.
 */
export function chapaDaPeca(p: Pick<Peca, 'material' | 'chapa'>, parametros?: readonly Parametro[]): string | undefined {
  if (limparTexto(p.chapa) !== undefined) return limparTexto(p.chapa);
  const chapa = parametrosChapa(parametros);
  return p.material !== undefined && chapa.has(p.material) ? p.material : undefined;
}

/** Aplica `cx.materialCorpo`, `cx.materiaisPorFuncao` e `cx.acabamentos` às peças compiladas da caixaria. */
export function aplicarAcabamentosDePecas(pecas: Peca[], cx: Caixaria, parametros?: readonly Parametro[]): Peca[] {
  const matCorpo = limparTexto(cx.materialCorpo);
  const mapa = cx.acabamentos;
  const porFuncao = cx.materiaisPorFuncao;
  if (matCorpo === undefined && mapa === undefined && porFuncao === undefined) return pecas;
  const chapaParams = parametrosChapa(parametros);
  const preservandoChapa = (p: Peca, material: string): Peca => {
    // Aparência explícita antiga não pode vencer a escolha nova.
    const resto: Peca = { ...p };
    delete resto.aparencia;
    // Sem a lista de parâmetros, preserva o `chapa` já gravado; com ela, migra o `material` antigo quando for chapa.
    if (resto.chapa !== undefined) return { ...resto, material };
    if (parametros !== undefined) {
      return chapaParams.has(resto.material ?? '') ? { ...resto, material, chapa: resto.material } : { ...resto, material };
    }
    return { ...resto, material };
  };
  return pecas.map((p) => {
    let atualizado = p;
    const interno = funcaoDaPeca(p) === 'interno';
    if (matCorpo !== undefined && (p.material === 'corpo' || interno)) {
      // Peças internas (prateleiras, divisórias e a caixa da gaveta) seguem o material do corpo por padrão.
      atualizado = preservandoChapa(atualizado, matCorpo);
    }
    const matFuncao = limparTexto(porFuncao?.[funcaoDaPeca(p)]);
    if (matFuncao !== undefined) {
      atualizado = preservandoChapa(atualizado, matFuncao);
    }
    const ov = mapa?.[p.id];
    if (ov !== undefined) {
      const aparencia = limparTexto(ov.aparencia) ?? limparTexto(ov.material);
      if (aparencia !== undefined) {
        atualizado = preservandoChapa(atualizado, aparencia);
      }
      if (limparTexto(ov.chapa) !== undefined) atualizado = { ...atualizado, chapa: limparTexto(ov.chapa)! };
      if (ov.faces !== undefined) atualizado = { ...atualizado, faces: { ...(atualizado.faces ?? {}), ...ov.faces } };
      if (ov.fita !== undefined) atualizado = { ...atualizado, fita: { ...ov.fita } };
    }
    return atualizado;
  });
}

function garantirEntrada(cx: Caixaria, pecaId: string): NonNullable<Caixaria['acabamentos']>[string] {
  cx.acabamentos ??= {};
  cx.acabamentos[pecaId] ??= {};
  return cx.acabamentos[pecaId];
}

function semCampos(ov: NonNullable<Caixaria['acabamentos']>[string]): boolean {
  return ov.material === undefined && ov.aparencia === undefined && ov.chapa === undefined && ov.faces === undefined && ov.fita === undefined;
}

function limparEntradaSeVazia(cx: Caixaria, pecaId: string): void {
  const mapa = cx.acabamentos;
  if (mapa === undefined) return;
  const ov = mapa[pecaId];
  if (ov !== undefined && semCampos(ov)) {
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

/** Define (ou restaura para o padrão com `undefined`) a APARÊNCIA de uma peça específica (`cx_*` ou livre). */
export function definirMaterialDaPeca(f: Familia, pecaId: string, materialId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(materialId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    if (limpo === undefined) {
      delete entrada.material;
      delete entrada.aparencia;
    } else {
      entrada.material = limpo;
      delete entrada.aparencia;
    }
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  if (limpo === undefined) {
    delete peca.aparencia;
    if (peca.chapa !== undefined) delete peca.material;
  } else {
    if (peca.chapa === undefined) {
      const chapa = chapaDaPeca(peca, f.parametros);
      if (chapa !== undefined) peca.chapa = chapa;
    }
    peca.material = limpo;
    delete peca.aparencia;
  }
  return null;
}

/** Define (ou limpa) a CHAPA de produção de uma peça, sem tocar na aparência. */
export function definirChapaDaPeca(f: Familia, pecaId: string, chapaId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(chapaId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    if (limpo === undefined) delete entrada.chapa;
    else entrada.chapa = limpo;
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  if (limpo === undefined) delete peca.chapa;
  else peca.chapa = limpo;
  return null;
}

/**
 * Define (ou limpa) a aparência de UMA função do móvel inteiro. A peça individual (`definirMaterialDaPeca`) e a face
 * (`definirMaterialDaFace`) continuam vencendo.
 */
export function definirMaterialDaFuncao(f: Familia, funcao: FuncaoMaterial, materialId: string | undefined): string | null {
  const cx = garantirCaixaria(f);
  const limpo = limparTexto(materialId);
  if (limpo === undefined) {
    if (cx.materiaisPorFuncao !== undefined) {
      delete cx.materiaisPorFuncao[funcao];
      if (Object.keys(cx.materiaisPorFuncao).length === 0) delete cx.materiaisPorFuncao;
    }
  } else {
    cx.materiaisPorFuncao ??= {};
    cx.materiaisPorFuncao[funcao] = limpo;
  }
  sincronizarCaixaria(f);
  return null;
}

function limparFaceVazia(p: Peca, face: FacePeca): void {
  const entrada = p.faces?.[face];
  if (entrada !== undefined && entrada.material === undefined && entrada.veio === undefined && entrada.giro === undefined) {
    delete p.faces![face];
  }
  if (p.faces !== undefined && Object.keys(p.faces).length === 0) delete p.faces;
}

function comFace(peca: Peca, face: FacePeca, mudar: (faceAtual: AcabamentoFace) => AcabamentoFace): void {
  peca.faces ??= {};
  peca.faces[face] = mudar({ ...(peca.faces[face] ?? {}) });
  limparFaceVazia(peca, face);
}

/** Define (ou limpa) a aparência de UMA face da peça (`frente`, `fundo`, `topo`, `base`, `esq`, `dir`). */
export function definirMaterialDaFace(f: Familia, pecaId: string, face: FacePeca, materialId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = limparTexto(materialId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    entrada.faces ??= {};
    const atual = { ...(entrada.faces[face] ?? {}) };
    if (limpo === undefined) delete atual.material;
    else atual.material = limpo;
    if (atual.material === undefined && atual.veio === undefined && atual.giro === undefined) delete entrada.faces[face];
    else entrada.faces[face] = atual;
    if (Object.keys(entrada.faces).length === 0) delete entrada.faces;
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  comFace(peca, face, (atual) => {
    if (limpo === undefined) delete atual.material;
    else atual.material = limpo;
    return atual;
  });
  return null;
}

/** Define (ou limpa) o giro do veio (0/90/180/270) de uma face; é o que a UV de caixa usa no 3D. */
export function definirGiroDaFace(f: Familia, pecaId: string, face: FacePeca, giro: 0 | 90 | 180 | 270 | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    entrada.faces ??= {};
    const atual = { ...(entrada.faces[face] ?? {}) };
    if (giro === undefined) delete atual.giro;
    else atual.giro = giro;
    if (atual.material === undefined && atual.veio === undefined && atual.giro === undefined) delete entrada.faces[face];
    else entrada.faces[face] = atual;
    if (Object.keys(entrada.faces).length === 0) delete entrada.faces;
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  comFace(peca, face, (atual) => {
    if (giro === undefined) delete atual.giro;
    else atual.giro = giro;
    return atual;
  });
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
