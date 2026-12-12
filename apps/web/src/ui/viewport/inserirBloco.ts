import {
  caixaLocalDoComponente,
  corposDoNivel,
  encaixarNaParede,
  facesDasParedes,
  posarArrastado,
  resolverComponente,
  type CaixaLocal,
  type Corpo,
  type FaceDeParede,
} from '@hestia/engine';
import {
  familiaDaBiblioteca,
  levelElevation,
  newId,
  normalizarAngulo,
  zInicialNoNivel,
  type Component,
  type Familia,
  type Id,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { hospedeiroDaPecaNoPonto } from '@hestia/tools';
import type { Vec2 } from '@hestia/geom';
import { create } from 'zustand';
import { editor } from '../../editor/controller.ts';
import { t as traduzir, useI18n } from '../../editor/i18n.ts';
import { registrarComandoRepetivel } from '../../editor/recentCommands.ts';
import { useUi } from '../../editor/state.ts';
import { opcoesDeEncaixeAtuais } from '../../editor/encaixeComponente.ts';
import { faltantes } from '../familia/carregarNoProjeto.ts';

const CAIXA_VAZIA: CaixaLocal = { min: [0, 0, 0], max: [0, 0, 0] };

export type OrigemInsercaoBloco = 'arrasto' | 'clique';

/** O que o gancho `aoConfirmar` recebe ao confirmar: o ponto do cursor (e na parede, no 3D), o rascunho e o projeto. */
export interface ContextoConfirmacaoBloco {
  ponto: Vec2;
  pontoNaParede?: Vec2;
  rascunho: Component;
  levelId: Id;
  store: ProjectStore;
  /** Família em inserção (a da biblioteca ou a já presente no projeto). */
  familia: Familia;
}

/**
 * Gancho opcional (M51): quem inicia a inserção assume a gravação (ex.: ponto elétrico dentro de caixa). Devolve o id
 * do elemento principal criado ou `null` quando não confirmou (a inserção continua ativa, com o status já explicado).
 */
export type AoConfirmarBloco = (ctx: ContextoConfirmacaoBloco) => Id | null;

/** Opções de quem inicia a inserção: gancho de gravação (M51) e tipo/valores já escolhidos (paletas do preventivo, M94). */
export interface OpcoesInsercaoBloco {
  aoConfirmar?: AoConfirmarBloco;
  /** Tipo da família a usar no rascunho e em cada cópia seguinte (padrão: o `tipoPadrao`). */
  tipoId?: Id;
  /** Valores de instância já escolhidos: entram no rascunho e em cada cópia seguinte. */
  values?: NonNullable<Component['values']>;
}

/** Tipo e valores guardados na inserção ativa (derivados das opções). */
export interface ExtrasInsercaoBloco {
  typeId?: Id;
  values?: NonNullable<Component['values']>;
}

export interface InsercaoBlocoAtiva {
  familiaId: Id;
  familia: Familia;
  dependencias: Familia[];
  jaNoProjeto: boolean;
  origem: OrigemInsercaoBloco;
  rotacaoBase: number;
  mirrored: boolean;
  /** Tipo e valores injetados na instância (M94); ausente = padrão da família. */
  extras?: ExtrasInsercaoBloco;
  levelId: Id;
  projetoPrevia: Project;
  rascunho: Component;
  caixa: CaixaLocal;
  outros: Corpo[];
  faces: FaceDeParede[];
  ultimoPonto: Vec2 | null;
  ultimoSemEncaixe: boolean;
  ultimoPontoParede?: Vec2;
  ultimoCamPos?: Vec2;
  paredeSnap?: number;
  vizinhoSnap?: Id;
  aoConfirmar?: AoConfirmarBloco;
}

export interface OpcoesMoverInsercao {
  semEncaixe: boolean;
  pontoNaParede?: Vec2;
  cameraPos?: Vec2;
}

interface InsercaoBlocoStore {
  ativo: InsercaoBlocoAtiva | null;
}

export const useInsercaoBloco = create<InsercaoBlocoStore>(() => ({
  ativo: null,
}));

function comFamiliasNoProjeto(p: Project, familias: readonly Familia[]): Project {
  const componentFamilies = { ...(p.componentFamilies ?? {}) };
  for (const f of familias) componentFamilies[f.id] = f;
  return { ...p, componentFamilies };
}

function criarRascunho(id: Id, familyId: Id, levelId: Id, extras?: ExtrasInsercaoBloco): Component {
  return {
    id,
    kind: 'component',
    familyId,
    typeId: extras?.typeId ?? null,
    levelId,
    order: 0,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
    ...(extras?.values ? { values: { ...extras.values } } : {}),
  };
}

/**
 * Rascunho já na altura de nascimento do nível: a luminária de teto entra presa ao forro/pé-direito (`zInicialNoNivel`,
 * ficha W57); piso, parede e móveis continuam em z = 0. A arandela de parede tem a altura na própria geometria da família
 * (`hInst`), por isso também fica em z = 0.
 */
function criarRascunhoNoNivel(projeto: Project, familia: Familia, levelId: Id, id: Id, extras?: ExtrasInsercaoBloco): Component {
  const rascunho = criarRascunho(id, familia.id, levelId, extras);
  const z = zInicialNoNivel(projeto, familia, levelId, resolverComponente(projeto, rascunho).env);
  return z === null ? rascunho : { ...rascunho, z };
}

function textoStatusInsercao(familia: Familia, parede?: number, vizinho?: Id, semEncaixe?: boolean): string {
  const lang = useI18n.getState().lang;
  const estado = semEncaixe
    ? traduzir(lang, 'm44_insercao_livre')
    : parede !== undefined
      ? traduzir(lang, 'm44_insercao_parede')
      : vizinho !== undefined
        ? traduzir(lang, 'm44_insercao_vizinho')
        : traduzir(lang, 'm44_insercao_mover');
  return `${familia.nome}: ${estado} · ${traduzir(lang, 'm44_insercao_girar')} · ${traduzir(lang, 'm44_insercao_alt')} · ${traduzir(lang, 'm44_insercao_esc')}`;
}

/** Inicia a inserção ao vivo de uma família da biblioteca (por arrasto do cartão ou por clique). */
export function iniciarInsercaoBloco(
  familiaId: Id,
  origem: OrigemInsercaoBloco,
  store: ProjectStore = editor.store,
  opcoes: OpcoesInsercaoBloco = {},
): boolean {
  const projeto = store.project;
  const levelId = useUi.getState().levelId;
  if (!projeto.levels.some((l) => l.id === levelId)) {
    useUi.setState({ status: 'Nível ativo não encontrado para inserir o módulo.' });
    return false;
  }

  const existente = projeto.componentFamilies?.[familiaId];
  const familia = existente ?? familiaDaBiblioteca(familiaId);
  if (!familia) {
    useUi.setState({ status: `Família não encontrada: ${familiaId}.` });
    return false;
  }

  const dependencias = existente ? [] : faltantes(store, familia);
  const projetoPrevia = comFamiliasNoProjeto(projeto, [...dependencias, ...(existente ? [] : [familia])]);
  const id = newId('cm');
  const extras: ExtrasInsercaoBloco | undefined = opcoes.tipoId || opcoes.values
    ? { ...(opcoes.tipoId ? { typeId: opcoes.tipoId } : {}), ...(opcoes.values ? { values: opcoes.values } : {}) }
    : undefined;
  const rascunho = criarRascunhoNoNivel(projetoPrevia, familia, levelId, id, extras);
  const caixa = caixaLocalDoComponente(projetoPrevia, rascunho) ?? CAIXA_VAZIA;
  const outros = corposDoNivel(projetoPrevia, levelId, new Set([id]));
  const faces = facesDasParedes(projetoPrevia, levelId);

  if (store === editor.store && editor.activeTool.id !== 'select') {
    editor.setTool('select');
  }
  // "Repetir último comando" (Espaço/menu): a colocação da biblioteca não tem ToolId, então guarda o que reabrir.
  // O arrasto da paleta repete como clique (o arrasto é só o gesto de pegar o cartão).
  if (store === editor.store) {
    const origemRepetida: OrigemInsercaoBloco = origem === 'arrasto' ? 'clique' : origem;
    registrarComandoRepetivel({
      label: familia.nome,
      // Durante a colocação o Espaço gira a peça (ViewportCanvas); repetir só depois do Esc.
      podeRepetir: () => useInsercaoBloco.getState().ativo === null,
      run: () => { iniciarInsercaoBloco(familiaId, origemRepetida, store, opcoes); },
    });
  }

  useInsercaoBloco.setState({
    ativo: {
      familiaId: familia.id,
      familia,
      dependencias,
      jaNoProjeto: Boolean(existente),
      origem,
      rotacaoBase: 0,
      mirrored: false,
      ...(extras ? { extras } : {}),
      levelId,
      projetoPrevia,
      rascunho,
      caixa,
      outros,
      faces,
      ultimoPonto: null,
      ultimoSemEncaixe: false,
      ...(opcoes.aoConfirmar ? { aoConfirmar: opcoes.aoConfirmar } : {}),
    },
  });
  useUi.setState((s) => ({
    status: `${familia.nome}: ${traduzir(useI18n.getState().lang, 'm44_insercao_posicionar')} · ${traduzir(useI18n.getState().lang, 'm44_insercao_girar')} · ${traduzir(useI18n.getState().lang, 'm44_insercao_esc')}`,
    previewTick: s.previewTick + 1,
  }));
  return true;
}

/** Atualiza a prévia ao vivo da inserção aplicando encaixe em parede e móveis vizinhos. */
export function moverInsercaoBloco(ponto: Vec2, opcoes: OpcoesMoverInsercao): InsercaoBlocoAtiva | null {
  const cur = useInsercaoBloco.getState().ativo;
  if (!cur) return null;

  const elevacao = levelElevation(cur.projetoPrevia, cur.levelId);
  // Seletor de encaixe da interface: `opcoes.semEncaixe` é só o Alt; o modo Livre e o vizinho vêm do seletor.
  const enc = opcoesDeEncaixeAtuais(opcoes.semEncaixe);
  const resultado = posarArrastado(
    {
      alvo: {
        id: cur.rascunho.id,
        pose: { x: ponto.x, y: ponto.y, rotation: cur.rotacaoBase, mirrored: cur.mirrored, z: elevacao },
        caixa: cur.caixa,
      },
      outros: cur.outros,
      faces: cur.faces,
    },
    {
      semEncaixe: enc.semEncaixe,
      encaixeVizinho: enc.encaixeVizinho,
      distanciaParede: 0.75,
      ...(opcoes.pontoNaParede ? { pontoNaParede: opcoes.pontoNaParede } : {}),
      ...(opcoes.cameraPos ? { cameraPos: opcoes.cameraPos } : {}),
    },
  );

  const proximo: InsercaoBlocoAtiva = {
    ...cur,
    ultimoPonto: { ...ponto },
    ultimoSemEncaixe: opcoes.semEncaixe,
    ...(opcoes.pontoNaParede ? { ultimoPontoParede: { ...opcoes.pontoNaParede } } : { ultimoPontoParede: undefined }),
    ...(opcoes.cameraPos ? { ultimoCamPos: { ...opcoes.cameraPos } } : { ultimoCamPos: undefined }),
    paredeSnap: resultado.parede,
    vizinhoSnap: resultado.vizinho,
    rascunho: {
      ...cur.rascunho,
      x: resultado.pose.x,
      y: resultado.pose.y,
      rotation: resultado.pose.rotation,
      mirrored: resultado.pose.mirrored,
    },
  };
  useInsercaoBloco.setState({ ativo: proximo });
  useUi.setState((s) => ({
    status: textoStatusInsercao(cur.familia, resultado.parede, resultado.vizinho, enc.semEncaixe),
    previewTick: s.previewTick + 1,
  }));
  return proximo;
}

/** Gira o bloco em inserção (em radianos) e recalcula a prévia no último ponto. */
export function girarInsercaoBloco(delta: number): void {
  const cur = useInsercaoBloco.getState().ativo;
  if (!cur) return;
  const rotacaoBase = normalizarAngulo(cur.rotacaoBase + delta);
  const atualizado: InsercaoBlocoAtiva = {
    ...cur,
    rotacaoBase,
    rascunho: { ...cur.rascunho, rotation: rotacaoBase },
  };
  useInsercaoBloco.setState({ ativo: atualizado });
  if (!cur.ultimoPonto) {
    useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    return;
  }
  // Peça já encaixada gira em torno da própria pose (não do cursor solto): depois do giro o encaixe é refeito e a face
  // mais próxima das costas giradas pode ser outra (até 4 paredes). Se nenhuma serve, volta para a parede de antes com
  // as costas nela — a peça nunca sai da parede com a caixa acoplada virada para o lado errado.
  const ponto = cur.paredeSnap !== undefined && !cur.ultimoSemEncaixe ? { x: cur.rascunho.x, y: cur.rascunho.y } : cur.ultimoPonto;
  const proximo = moverInsercaoBloco(ponto, {
    semEncaixe: atualizado.ultimoSemEncaixe,
    ...(atualizado.ultimoPontoParede ? { pontoNaParede: atualizado.ultimoPontoParede } : {}),
    ...(atualizado.ultimoCamPos ? { cameraPos: atualizado.ultimoCamPos } : {}),
  });
  if (cur.paredeSnap === undefined || cur.ultimoSemEncaixe) return;
  if (proximo && proximo.paredeSnap !== undefined) {
    // Mesma parede e mesma orientação: o giro não pode deslizar a peça ao longo dela (o encaixe preserva o centro,
    // que muda de projeção ao girar). Mantém a pose encaixada e só sincroniza a base do próximo giro.
    const mesmaFace = proximo.paredeSnap === cur.paredeSnap;
    const mesmoGiro = Math.abs(normalizarAngulo(proximo.rascunho.rotation - cur.rascunho.rotation)) < 1e-9;
    const ativo = {
      ...proximo,
      rotacaoBase: proximo.rascunho.rotation,
      ...(mesmaFace && mesmoGiro ? { rascunho: { ...proximo.rascunho, x: cur.rascunho.x, y: cur.rascunho.y } } : {}),
    };
    useInsercaoBloco.setState({ ativo });
    return;
  }
  const base = proximo ?? atualizado;
  const elevacao = levelElevation(cur.projetoPrevia, cur.levelId);
  const enc = encaixarNaParede(
    { x: cur.rascunho.x, y: cur.rascunho.y, rotation: rotacaoBase, mirrored: cur.mirrored, z: elevacao },
    cur.caixa,
    cur.faces,
    Number.POSITIVE_INFINITY,
    { faceTravada: cur.paredeSnap },
  );
  const rot = enc ? enc.pose.rotation : cur.rotacaoBase;
  const x = enc ? enc.pose.x : cur.rascunho.x;
  const y = enc ? enc.pose.y : cur.rascunho.y;
  const parede = enc ? enc.face : cur.paredeSnap;
  const ativo: InsercaoBlocoAtiva = {
    ...base,
    rotacaoBase: rot,
    paredeSnap: parede,
    vizinhoSnap: undefined,
    rascunho: { ...base.rascunho, x, y, rotation: rot },
  };
  useInsercaoBloco.setState({ ativo });
  useUi.setState((s) => ({
    status: textoStatusInsercao(cur.familia, parede, undefined, false),
    previewTick: s.previewTick + 1,
  }));
}

/**
 * Confirma a inserção do bloco na pose atual da prévia. Por padrão a ferramenta CONTINUA ativa para a próxima peça
 * (como Parede e Porta); só sai com Esc ou com `manterAtivo = false` (o gesto de arrastar o cartão da paleta).
 */
export function confirmarInsercaoBloco(manterAtivo = true, store: ProjectStore = editor.store): Id | null {
  const cur = useInsercaoBloco.getState().ativo;
  if (!cur || !cur.ultimoPonto) {
    cancelarInsercaoBloco();
    return null;
  }

  if (cur.aoConfirmar) {
    const idCriado = cur.aoConfirmar({
      ponto: cur.ultimoPonto,
      ...(cur.ultimoPontoParede ? { pontoNaParede: cur.ultimoPontoParede } : {}),
      rascunho: cur.rascunho,
      levelId: cur.levelId,
      store,
      familia: cur.familia,
    });
    if (idCriado === null) return null;
    if (!manterAtivo) {
      useInsercaoBloco.setState({ ativo: null });
      return idCriado;
    }
    const projetoNovo = store.project;
    const novoId = newId('cm');
    // Tipo e valores escolhidos (altura do extintor, tipo do ponto…) valem para as próximas peças também.
    const rascunhoNovo = { ...criarRascunhoNoNivel(projetoNovo, cur.familia, cur.levelId, novoId, cur.extras), rotation: cur.rotacaoBase, mirrored: cur.mirrored };
    useInsercaoBloco.setState({
      ativo: {
        ...cur,
        jaNoProjeto: true,
        dependencias: [],
        origem: 'clique',
        projetoPrevia: projetoNovo,
        rascunho: rascunhoNovo,
        outros: corposDoNivel(projetoNovo, cur.levelId, new Set([novoId])),
      },
    });
    return idCriado;
  }

  const componente = structuredClone(cur.rascunho);
  if (!cur.aoConfirmar) {
    const hospedeiro = hospedeiroDaPecaNoPonto(store.project, cur.levelId, cur.familia, componente);
    if (hospedeiro) componente.hospedeiro = hospedeiro;
  }
  try {
    store.transaction('Inserir bloco da biblioteca', () => {
      if (!cur.jaNoProjeto) {
        for (const dep of cur.dependencias) store.exec({ type: 'upsertFamily', family: structuredClone(dep) });
        store.exec({ type: 'upsertFamily', family: structuredClone(cur.familia) });
      }
      store.exec({ type: 'addComponent', component: componente });
    });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : 'Não foi possível inserir o módulo.' });
    useInsercaoBloco.setState({ ativo: null });
    return null;
  }

  useUi.setState((s) => ({
    selection: [componente.id],
    selectedLevel: null,
    status: manterAtivo
      ? `${cur.familia.nome} inserido · clique para colocar outro ou Esc para concluir`
      : `${cur.familia.nome} inserido.`,
    previewTick: s.previewTick + 1,
  }));

  if (!manterAtivo) {
    useInsercaoBloco.setState({ ativo: null });
    return componente.id;
  }

  const novoId = newId('cm');
  const novoProjeto = store.project;
  const novoRascunho = { ...criarRascunhoNoNivel(novoProjeto, cur.familia, cur.levelId, novoId, cur.extras), rotation: cur.rotacaoBase, mirrored: cur.mirrored };
  const outros = corposDoNivel(novoProjeto, cur.levelId, new Set([novoId]));
  useInsercaoBloco.setState({
    ativo: {
      ...cur,
      jaNoProjeto: true,
      dependencias: [],
      origem: 'clique',
      projetoPrevia: novoProjeto,
      rascunho: novoRascunho,
      outros,
      ultimoPonto: cur.ultimoPonto,
    },
  });
  return componente.id;
}

/** Cancela a inserção em andamento e limpa a prévia da cena. */
export function cancelarInsercaoBloco(): void {
  if (!useInsercaoBloco.getState().ativo) return;
  useInsercaoBloco.setState({ ativo: null });
  useUi.setState((s) => ({ status: '', previewTick: s.previewTick + 1 }));
}
