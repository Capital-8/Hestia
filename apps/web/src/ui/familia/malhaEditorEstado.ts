import { malhaLocalDoCorpo, type CorpoResolvido } from '@hestia/engine';
import {
  apagarFaces,
  centroDaSelecao,
  chanfrarArestas,
  definirMaterialFaces,
  dissolverVertices,
  ehMotivo,
  inserirLaco,
  insetFaces,
  mesclarVertices,
  mapaDeArestas,
  moverComSimetria,
  selecaoComSimetria,
  verticesDaSelecao,
  type EixoSimetria,
  type ResultadoOp,
  converterCorpoEmEditavel,
  converterPecaEmEditavel,
  definirVinco,
  extrudarFaces,
  gravarMalhaEditavel,
  malhaDoCorpoEditavel,
  NIVEL_MAX_SUBDIVISAO,
  VINCO_VIVO,
  type Corpo,
  type MalhaControle,
  type ModoSelecaoMalha,
  type SelecaoMalha,
  type Vec3,
} from '@hestia/model';
import { create } from 'zustand';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import { quadroDoCorpoResolvido, type QuadroMalha } from './malhaEditorGeo.ts';

/*
 * Estado e ações do EDITOR DE MALHA (etapa C). A seleção (modo + ids) vive aqui, fora do histórico; cada ação grava UM passo de
 * desfazer pelo modelo (`gravarMalhaEditavel`). O arrasto usa `useFamilia.previaMalha` e só grava ao soltar.
 */

export const DISTANCIA_EXTRUSAO_PADRAO_MM = 50;

interface EstadoMalhaSel {
  corpoId: string | null;
  modo: ModoSelecaoMalha;
  ids: string[];
  /** Distância (mm) usada pelo botão/tecla Extrudar. */
  distanciaExtrusao: number;
  distanciaInset: number;
  larguraChanfro: number;
  segmentosChanfro: number;
  /** Simetria ao vivo: o que se faz de um lado vale no espelho (plano no meio da malha). */
  simetria: EixoSimetria | null;
  /** Elemento sob o ponteiro (realce ao passar o mouse). */
  realce: string | null;
  definirRealce: (id: string | null) => void;
  definirModo: (modo: ModoSelecaoMalha) => void;
  definirSelecao: (corpoId: string | null, modo: ModoSelecaoMalha, ids: string[]) => void;
  limpar: () => void;
  definirDistancia: (mm: number) => void;
  definirParametro: (chave: 'distanciaInset' | 'larguraChanfro' | 'segmentosChanfro', valor: number) => void;
  definirSimetria: (eixo: EixoSimetria | null) => void;
}

export const useMalhaSel = create<EstadoMalhaSel>((set) => ({
  corpoId: null,
  modo: 'face',
  ids: [],
  distanciaExtrusao: DISTANCIA_EXTRUSAO_PADRAO_MM,
  distanciaInset: 20,
  larguraChanfro: 10,
  segmentosChanfro: 1,
  simetria: null,
  realce: null,
  definirRealce: (realce) => set({ realce }),
  definirModo: (modo) => set({ modo, ids: [], realce: null }),
  definirSelecao: (corpoId, modo, ids) => set({ corpoId, modo, ids }),
  limpar: () => set({ ids: [] }),
  definirDistancia: (mm) => set({ distanciaExtrusao: Number.isFinite(mm) ? mm : DISTANCIA_EXTRUSAO_PADRAO_MM }),
  definirParametro: (chave, valor) => set((s) => (Number.isFinite(valor) ? { ...s, [chave]: valor } : s)),
  definirSimetria: (eixo) => set({ simetria: eixo }),
}));

/** Soma (Shift/Ctrl) ou troca a seleção: clicar de novo num selecionado somado o retira. */
export function proximaSelecao(atual: readonly string[], id: string, somar: boolean): string[] {
  if (!somar) return [id];
  return atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id];
}

export function selecaoAtual(): SelecaoMalha {
  const s = useMalhaSel.getState();
  return { modo: s.modo, ids: s.ids };
}

/** Corpo editável selecionado no editor (ou `undefined`). */
export function corpoEditavelSelecionado(): Corpo | undefined {
  const id = useCorpoSel.getState().id;
  if (id === null) return undefined;
  const c = useFamilia.getState().familia().corpos?.find((x) => x.id === id);
  return c?.forma.tipo === 'malhaEditavel' ? c : undefined;
}

/** Corpo resolvido (primeira cópia) e seu quadro; usa a prévia, se houver. */
export function quadroDoCorpo(corpoId: string): QuadroMalha | null {
  const c = resolucaoCorrente().corpos?.find((x) => x.id === corpoId);
  return quadroDoCorpoResolvido(c);
}

function medidasMm(corpoId: string): Vec3 | null {
  const q = quadroDoCorpo(corpoId);
  return q === null ? null : [q.dimensoes[0] * 1000, q.dimensoes[1] * 1000, q.dimensoes[2] * 1000];
}

/** Malha de controle do corpo, com a prévia do arrasto no lugar quando houver. */
export function malhaDoCorpoId(corpoId: string): MalhaControle | null {
  const previa = useFamilia.getState().previaMalha;
  if (previa !== null && previa.corpoId === corpoId) return previa.malha;
  return malhaDoCorpoEditavel(useFamilia.getState().familia().corpos?.find((c) => c.id === corpoId));
}

function gravar(corpoId: string, rotulo: string, malha: MalhaControle, subdivisao?: number): string | null {
  return useFamilia.getState().executar(rotulo, (f) => gravarMalhaEditavel(f, corpoId, malha, subdivisao));
}

/** Grava o resultado do arrasto (um passo) e apaga a prévia. */
export function gravarArrasto(corpoId: string, malha: MalhaControle): string | null {
  const motivo = gravar(corpoId, 'Mover na malha', malha);
  useFamilia.setState({ previaMalha: null });
  return motivo;
}

export function definirPrevia(corpoId: string, malha: MalhaControle | null): void {
  useFamilia.setState({ previaMalha: malha === null ? null : { corpoId, malha } });
}

/** Extrude as faces selecionadas. Sem face selecionada, devolve o motivo. */
export function extrudarSelecao(corpoId: string, distanciaMm: number): string | null {
  const s = useMalhaSel.getState();
  if (s.modo !== 'face' || s.ids.length === 0) return 'selecione uma ou mais faces para extrudar';
  const malha = malhaDoCorpoId(corpoId);
  const esc = medidasMm(corpoId);
  if (malha === null || esc === null) return 'o corpo não está disponível';
  const r = extrudarFaces(malha, selecaoComSimetria(malha, { modo: 'face', ids: s.ids }, s.simetria).ids.map(Number), distanciaMm, esc);
  if (r === null) return 'nada para extrudar';
  return gravar(corpoId, 'Extrudar face', r.malha);
}

/** Leva o centro da seleção a `valorMm` no eixo `eixo`, medido a partir do canto do corpo. */
export function definirPosicaoSelecao(corpoId: string, eixo: 0 | 1 | 2, valorMm: number): string | null {
  const s = useMalhaSel.getState();
  const malha = malhaDoCorpoId(corpoId);
  const esc = medidasMm(corpoId);
  if (malha === null || esc === null || s.ids.length === 0) return 'selecione algo para mover';
  const atual = centroDaSelecaoLocalMm(malha, { modo: s.modo, ids: s.ids }, esc);
  const alvo: Vec3 = [atual[0] / esc[0], atual[1] / esc[1], atual[2] / esc[2]];
  alvo[eixo] = esc[eixo] > 0 ? valorMm / esc[eixo] : 0;
  const c = centroDaSelecao(malha, { modo: s.modo, ids: s.ids });
  const delta: Vec3 = [alvo[0] - c[0], alvo[1] - c[1], alvo[2] - c[2]];
  return gravar(corpoId, 'Mover na malha', moverComSimetria(malha, verticesDaSelecao(malha, { modo: s.modo, ids: s.ids }), delta, s.simetria));
}


/** Centro da seleção em mm a partir do canto do corpo (o que os campos X/Y/Z mostram). */
export function centroDaSelecaoLocalMm(malha: MalhaControle, sel: SelecaoMalha, esc: Vec3): Vec3 {
  const c = centroDaSelecao(malha, sel);
  return [c[0] * esc[0], c[1] * esc[1], c[2] * esc[2]];
}

/** Marca (ou solta) as arestas selecionadas como vivas, para a subdivisão não arredondá-las. */
export function vincarSelecao(corpoId: string, vincar: boolean): string | null {
  const s = useMalhaSel.getState();
  if (s.modo !== 'aresta' || s.ids.length === 0) return 'selecione uma ou mais arestas';
  const malha = malhaDoCorpoId(corpoId);
  if (malha === null) return 'o corpo não está disponível';
  return gravar(corpoId, vincar ? 'Vincar arestas' : 'Soltar vinco', definirVinco(malha, selecaoComSimetria(malha, { modo: 'aresta', ids: s.ids }, s.simetria).ids, vincar ? VINCO_VIVO : 0));
}

export function definirSubdivisao(corpoId: string, nivel: number): string | null {
  const malha = malhaDoCorpoId(corpoId);
  if (malha === null) return 'o corpo não está disponível';
  return gravar(corpoId, 'Subdividir', malha, Math.max(0, Math.min(NIVEL_MAX_SUBDIVISAO, Math.round(nivel))));
}

/** Seleciona o corpo e deixa o editor pronto no modo face. */
function prepararEdicao(corpoId: string): void {
  selecionarCorpo(corpoId);
  useMalhaSel.getState().definirSelecao(corpoId, 'face', []);
}

/** Peça selecionada → malha editável (um passo de desfazer), no mesmo lugar e material. */
export function converterPecaSelecionada(): string | null {
  const id = useFamilia.getState().sel;
  if (id === null) return 'selecione uma peça';
  const motivo = useFamilia.getState().executar('Converter para editável', (f) => converterPecaEmEditavel(f, id));
  if (motivo === null) prepararEdicao(id);
  return motivo;
}

/** Converte a peça selecionada e, se o modelo recusar, mostra o motivo na faixa de aviso. */
export function converterPecaSelecionadaComAviso(): void {
  const motivo = converterPecaSelecionada();
  if (motivo !== null) useAvisoDesfazer.getState().mostrar(motivo, () => undefined, 6000);
  else useAvisoDesfazer.getState().mostrar('Convertida em malha editável. Clique numa face no 3D e arraste, ou use E para extrudar; Ctrl+Z desfaz', () => useFamilia.getState().desfazer(), 8000);
}

/** Corpo resolvido pelo id (primeira cópia). */
function corpoResolvido(corpoId: string): CorpoResolvido | undefined {
  return resolucaoCorrente().corpos?.find((c) => c.id === corpoId);
}

/** Corpo paramétrico selecionado → malha editável com as medidas de agora. */
export function converterCorpo(corpoId: string): string | null {
  const resolvido = corpoResolvido(corpoId);
  if (resolvido === undefined) return 'o corpo não gerou malha (veja os erros da família)';
  const r = malhaLocalDoCorpo(resolvido);
  if (!r.ok) return r.erro;
  const motivo = useFamilia.getState().executar('Converter para editável', (f) => converterCorpoEmEditavel(f, corpoId, r.malha.positions, r.malha.indices));
  if (motivo === null) prepararEdicao(corpoId);
  return motivo;
}

/** Aplica uma operação de modelagem à malha do corpo e grava UM passo; devolve o motivo da recusa ou `null`. */
function aplicarOp(corpoId: string, rotulo: string, exigeModo: ModoSelecaoMalha, mensagem: string, op: (m: MalhaControle, sel: SelecaoMalha, esc: Vec3) => ResultadoOp): string | null {
  const s = useMalhaSel.getState();
  if (s.modo !== exigeModo || s.ids.length === 0) return mensagem;
  const malha = malhaDoCorpoId(corpoId);
  const esc = medidasMm(corpoId);
  if (malha === null || esc === null) return 'o corpo não está disponível';
  const r = op(malha, selecaoComSimetria(malha, { modo: s.modo, ids: s.ids }, s.simetria), esc);
  if (ehMotivo(r)) return r;
  return gravar(corpoId, rotulo, r.malha);
}

export function insetSelecao(corpoId: string, distanciaMm: number): string | null {
  return aplicarOp(corpoId, 'Inset de face', 'face', 'selecione uma ou mais faces para o inset', (m, sel) => insetFaces(m, sel.ids.map(Number), distanciaMm, medidasMm(corpoId)!));
}

export function apagarFacesSelecao(corpoId: string): string | null {
  const motivo = aplicarOp(corpoId, 'Apagar face', 'face', 'selecione uma ou mais faces para apagar', (m, sel) => apagarFaces(m, sel.ids.map(Number)));
  if (motivo === null) useMalhaSel.getState().limpar();
  return motivo;
}

export function chanfrarSelecao(corpoId: string, larguraMm: number, segmentos: number): string | null {
  return aplicarOp(corpoId, 'Chanfrar arestas', 'aresta', 'selecione uma ou mais arestas para chanfrar', (m, sel, esc) => chanfrarArestas(m, sel.ids, larguraMm, segmentos, esc));
}

export function inserirLacoSelecao(corpoId: string): string | null {
  const s = useMalhaSel.getState();
  const motivo = aplicarOp(corpoId, 'Inserir laço de aresta', 'aresta', 'selecione uma aresta para o laço', (m, sel) => {
    let atual: ResultadoOp = inserirLaco(m, sel.ids[0]!);
    if (ehMotivo(atual)) return atual;
    // o laço do lado espelhado, se a aresta espelhada ainda existe (um laço que já a cruzou a cortou junto)
    for (const id of sel.ids.slice(1)) {
      if (!mapaDeArestas(atual.malha).has(id)) continue;
      const r = inserirLaco(atual.malha, id);
      if (!ehMotivo(r)) atual = r;
    }
    return atual;
  });
  if (motivo === null) s.limpar();
  return motivo;
}

export function mesclarSelecao(corpoId: string): string | null {
  const motivo = aplicarOp(corpoId, 'Mesclar vértices', 'vertice', 'selecione dois ou mais vértices para mesclar', (m, sel) => mesclarVertices(m, sel.ids.map(Number)));
  if (motivo === null) useMalhaSel.getState().limpar();
  return motivo;
}

export function dissolverSelecao(corpoId: string): string | null {
  const motivo = aplicarOp(corpoId, 'Dissolver vértices', 'vertice', 'selecione vértices para dissolver', (m, sel) => dissolverVertices(m, sel.ids.map(Number)));
  if (motivo === null) useMalhaSel.getState().limpar();
  return motivo;
}

/** Material (da biblioteca) das faces selecionadas; `null` volta ao material do corpo. */
export function materialDasFaces(corpoId: string, material: string | null): string | null {
  const s = useMalhaSel.getState();
  if (s.modo !== 'face' || s.ids.length === 0) return 'selecione uma ou mais faces';
  const malha = malhaDoCorpoId(corpoId);
  if (malha === null) return 'o corpo não está disponível';
  const faces = selecaoComSimetria(malha, { modo: 'face', ids: s.ids }, s.simetria).ids.map(Number);
  return gravar(corpoId, 'Material da face', definirMaterialFaces(malha, faces, material));
}
