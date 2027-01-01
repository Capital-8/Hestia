import { normalizarMapeamentoPeca } from '../mapeamentoPeca.ts';
import { garantirCaixaria } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import type { AcabamentoFace, FacePeca, Familia, FuncaoMaterial, MapeamentoTexturaPeca, Parametro, Peca } from './tipos.ts';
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
 * Padrões de fita prontos, pela posição da peça no móvel (frente em y = 0): na chapa deitada (eixo z) a frente é `s`; na
 * chapa em pé de lado (eixo x), `o`; na peça de frente (eixo y) não há borda de frente e vale a de cima, `n`. Os padrões
 * trocam o mapa inteiro: não sobram lados da fita anterior.
 */
export type PresetFita = 'quatro_lados' | 'so_frente' | 'frente_laterais';

/** Lados de cada padrão por eixo da espessura da peça. */
export const LADOS_DO_PRESET_FITA: Readonly<Record<Peca['eixo'], Readonly<Record<PresetFita, readonly LadoFitaPeca[]>>>> = {
  x: { quatro_lados: ['n', 's', 'l', 'o'], so_frente: ['o'], frente_laterais: ['o', 'n', 's'] },
  y: { quatro_lados: ['n', 's', 'l', 'o'], so_frente: ['n'], frente_laterais: ['n', 'l', 'o'] },
  z: { quatro_lados: ['n', 's', 'l', 'o'], so_frente: ['s'], frente_laterais: ['s', 'l', 'o'] },
};

/** Lados (cópia nova) do padrão de fita na peça desse eixo. Determinístico; nunca lança. */
export function ladosDoPresetFita(preset: PresetFita, eixo: Peca['eixo']): LadoFitaPeca[] {
  return [...LADOS_DO_PRESET_FITA[eixo][preset]];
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
      if (ov.faces !== undefined) {
        const faces: Partial<Record<FacePeca, AcabamentoFace>> = {};
        for (const [face, acabamento] of Object.entries(atualizado.faces ?? {})) {
          if (acabamento !== undefined) faces[face as FacePeca] = { ...acabamento };
        }
        for (const [face, acabamento] of Object.entries(ov.faces)) {
          if (acabamento === undefined) continue;
          faces[face as FacePeca] = { ...(faces[face as FacePeca] ?? {}), ...acabamento };
        }
        atualizado = { ...atualizado, faces };
      }
      if (ov.mapeamento !== undefined) atualizado = { ...atualizado, mapeamento: { ...ov.mapeamento } };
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
  return ov.material === undefined && ov.aparencia === undefined && ov.chapa === undefined && ov.faces === undefined && ov.mapeamento === undefined && ov.fita === undefined;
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

/** Aplica a aparência em uma peça sem sincronizar a caixaria (o chamador agrupa e sincroniza uma vez). */
function aplicarMaterialNaPeca(f: Familia, peca: Peca, materialId: string | undefined): void {
  const limpo = limparTexto(materialId);
  if (f.caixaria !== undefined && peca.id.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, peca.id);
    if (limpo === undefined) {
      delete entrada.material;
      delete entrada.aparencia;
    } else {
      entrada.material = limpo;
      delete entrada.aparencia;
    }
    limparEntradaSeVazia(f.caixaria, peca.id);
    return;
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
}

/** Define (ou restaura para o padrão com `undefined`) a APARÊNCIA de uma peça específica (`cx_*` ou livre). */
export function definirMaterialDaPeca(f: Familia, pecaId: string, materialId: string | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  aplicarMaterialNaPeca(f, peca, materialId);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) sincronizarCaixaria(f);
  return null;
}

/** Grupo visual de uma peça: o `grupo` externo (vão/parte) ou o papel quando ela não traz grupo. */
export function grupoDaPeca(p: Pick<Peca, 'grupo' | 'papel'>): string {
  return limparTexto(p.grupo) ?? p.papel;
}

export interface GrupoPecasFamilia {
  id: string;
  pecaIds: string[];
}

/** Grupos de peças da família, na ordem da primeira aparição; cada grupo lista os ids das peças (única definição). */
export function gruposDePecas(f: Pick<Familia, 'pecas'>): GrupoPecasFamilia[] {
  const mapa = new Map<string, string[]>();
  for (const p of f.pecas) {
    const id = grupoDaPeca(p);
    let lista = mapa.get(id);
    if (lista === undefined) mapa.set(id, (lista = []));
    if (!lista.includes(p.id)) lista.push(p.id);
  }
  return [...mapa.entries()].map(([id, pecaIds]) => ({ id, pecaIds }));
}

/**
 * Define (ou limpa) a aparência de TODAS as peças do grupo (mesmo `grupo` ou papel). Um único `executar` no editor vira
 * um passo de desfazer; a caixaria é sincronizada uma só vez no fim.
 */
export function definirMaterialDoGrupo(f: Familia, grupoId: string, materialId: string | undefined): string | null {
  const alvo = limparTexto(grupoId);
  if (alvo === undefined) return 'grupo vazio';
  const pecas = f.pecas.filter((p) => grupoDaPeca(p) === alvo);
  if (pecas.length === 0) return `grupo “${grupoId}” não tem peças`;
  let mexeCaixaria = false;
  for (const peca of pecas) {
    aplicarMaterialNaPeca(f, peca, materialId);
    if (f.caixaria !== undefined && peca.id.startsWith('cx_')) mexeCaixaria = true;
  }
  if (mexeCaixaria) sincronizarCaixaria(f);
  return null;
}

/**
 * Define (ou limpa) a escala (metros reais) e a rotação (graus) da textura de UMA peça. Campos ausentes voltam ao padrão
 * do material; a peça sem `mapeamento` fica igual a antes.
 */
export function definirMapeamentoDaPeca(f: Familia, pecaId: string, mapeamento: MapeamentoTexturaPeca | undefined): string | null {
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (peca === undefined) return `peça “${pecaId}” não existe`;
  const limpo = normalizarMapeamentoPeca(mapeamento);
  if (f.caixaria !== undefined && pecaId.startsWith('cx_')) {
    const entrada = garantirEntrada(f.caixaria, pecaId);
    if (limpo === undefined) delete entrada.mapeamento;
    else entrada.mapeamento = { ...limpo };
    limparEntradaSeVazia(f.caixaria, pecaId);
    sincronizarCaixaria(f);
    return null;
  }
  if (limpo === undefined) delete peca.mapeamento;
  else peca.mapeamento = { ...limpo };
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
    for (const lado of LADOS_DO_PRESET_FITA[peca.eixo][preset]) fita[lado] = limpo;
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
export function fitaSeguePreset(peca: { eixo: Peca['eixo']; fita?: FitaPeca | null }, preset: PresetFita, fitaId: string | undefined): boolean {
  const limpo = limparTexto(fitaId);
  const lados = LADOS_DO_PRESET_FITA[peca.eixo][preset];
  if (limpo === undefined) return Object.keys(peca.fita ?? {}).length === 0;
  const chaves = Object.keys(peca.fita ?? {});
  return chaves.length === lados.length && lados.every((lado) => peca.fita?.[lado] === limpo);
}

/**
 * Troca um material (`de`) por outro (`para`) em TODAS as peças, faces, corpos, funções, padrões do corpo e frentes que o
 * usam. A chapa de produção não é tocada. É uma única receita: no editor vira um passo de desfazer.
 */
export function substituirMaterialNaFamilia(f: Familia, de: string, para: string): string | null {
  const origem = limparTexto(de);
  const destino = limparTexto(para);
  if (origem === undefined) return 'material de origem vazio';
  if (destino === undefined) return 'material de destino vazio';
  if (origem === destino) return null;
  let mexeu = false;
  for (const p of f.pecas) {
    if (p.material === origem) { p.material = destino; mexeu = true; }
    if (p.aparencia === origem) { p.aparencia = destino; mexeu = true; }
    for (const face of Object.keys(p.faces ?? {}) as FacePeca[]) {
      const atual = p.faces?.[face];
      if (atual?.material === origem) { p.faces![face] = { ...atual, material: destino }; mexeu = true; }
    }
  }
  for (const c of f.corpos ?? []) {
    if (c.material === origem) { c.material = destino; mexeu = true; }
  }
  // Parâmetros de material/enum dos geradores: trocar a opção/valor padrão atualiza todas as peças que seguem o parâmetro.
  for (const p of f.parametros) {
    if (p.tipo !== 'material' && p.tipo !== 'enum') continue;
    if (p.padrao === origem) { p.padrao = destino; mexeu = true; }
    for (const opcao of p.opcoes ?? []) {
      if (opcao.valor === origem) { opcao.valor = destino; mexeu = true; }
    }
  }
  for (const tipo of f.tipos) {
    for (const chave of Object.keys(tipo.valores)) {
      if (tipo.valores[chave] === origem) { tipo.valores[chave] = destino; mexeu = true; }
    }
  }
  const cx = f.caixaria;
  if (cx !== undefined) {
    if (cx.materialCorpo === origem) { cx.materialCorpo = destino; mexeu = true; }
    if (cx.materiaisPorFuncao !== undefined) {
      for (const funcao of Object.keys(cx.materiaisPorFuncao) as FuncaoMaterial[]) {
        if (cx.materiaisPorFuncao[funcao] === origem) { cx.materiaisPorFuncao[funcao] = destino; mexeu = true; }
      }
    }
    if (cx.acabamentos !== undefined) {
      for (const entrada of Object.values(cx.acabamentos)) {
        if (entrada.material === origem) { entrada.material = destino; mexeu = true; }
        if (entrada.aparencia === origem) { entrada.aparencia = destino; mexeu = true; }
        const faces = entrada.faces;
        for (const face of Object.keys(faces ?? {}) as FacePeca[]) {
          const atual = faces?.[face];
          if (faces !== undefined && atual?.material === origem) { faces[face] = { ...atual, material: destino }; mexeu = true; }
        }
      }
    }
    for (const frente of cx.frentes?.frentes ?? []) {
      if (frente.material === origem) { frente.material = destino; mexeu = true; }
    }
  }
  if (mexeu && cx !== undefined) sincronizarCaixaria(f);
  return null;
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
