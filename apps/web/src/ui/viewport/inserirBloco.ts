/* eslint-disable max-lines -- inserção de blocos no viewport reúne transformação, prévia e commit no mesmo fluxo. */
import { cotaDaCaixaNaLaje,
  caixaLocalDoComponente,
  corposDoNivel,
  ehFamiliaPlaca,
  encaixarComponenteEletrico,
  encaixarNaParede,
  facesDasParedes,
  origemDaPecaCentradaNoPonto,
  planejarPlacaNoPonto,
  posarArrastado,
  resolverComponente,
  type CaixaLocal,
  type Corpo,
  type FaceDeParede,
} from '@hestia/engine';
import {
  comandosPresetParaPeca,
  familiaDaBiblioteca,
  inclinacaoNoTeto,
  levelElevation,
  newId,
  normalizarAngulo,
  zInicialNoNivel,
  ehFamiliaPlacaParametrica,
  modoPadraoDaPlaca,
  pontoNoMundo,
  type Component,
  type Familia,
  type HospedeiroDePeca,
  type Id,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado, ehLampadaAvulsa, hospedeiroDaPecaNoPonto } from '@hestia/tools';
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
  /** Cota (mm, relativa ao nível) do ponto apontado no 3D, quando a vista a conhece (parede/ponto elétrico a usam). */
  alturaCliqueMm?: number;
}

/** Pose que o gancho de prévia devolve: a MESMA que a gravação vai produzir (prévia = clique). `null` = não há como posicionar agora. */
export interface PosePrevia {
  x: number;
  y: number;
  z: number;
  rotation: number;
  /** Valores de instância que fazem parte da pose final (ex.: `hInst`, a altura de instalação do ponto elétrico). */
  values?: NonNullable<Component['values']>;
  /** Vínculo de hospedagem decidido pelo posicionador (placa na parede/porta/equipamento). */
  hospedeiro?: HospedeiroDePeca;
  /** Texto para a barra de status (o motivo de uma recusa ou o resumo da colocação). */
  status?: string;
}

/** Contexto do gancho de prévia: o ponto já resolvido pelo cálculo único (plano de trabalho, hospedagem, nível). */
export type ContextoPreviaBloco = Omit<ContextoConfirmacaoBloco, 'rascunho'> & { rascunho: Component; cameraPos?: Vec2 };
export type PosePreviaBloco = (ctx: ContextoPreviaBloco) => PosePrevia | null;

/**
 * Gancho opcional (M51): quem inicia a inserção assume a gravação (ex.: ponto elétrico dentro de caixa). Devolve o id
 * do elemento principal criado ou `null` quando não confirmou (a inserção continua ativa, com o status já explicado).
 */
export type AoConfirmarBloco = (ctx: ContextoConfirmacaoBloco) => Id | null;

/** Opções de quem inicia a inserção: gancho de gravação (M51) e tipo/valores já escolhidos (paletas do preventivo, M94). */
export interface OpcoesInsercaoBloco {
  aoConfirmar?: AoConfirmarBloco;
  /**
   * Prévia = clique (0.2.9): devolve a pose FINAL (a que o `aoConfirmar` vai gravar) para a prévia mostrar altura, caixa e
   * rotação reais, sem esperar o clique. Usa o mesmo planejador do `aoConfirmar`.
   */
  posePrevia?: PosePreviaBloco;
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
  posePrevia?: PosePreviaBloco;
  /** Projeto de onde a inserção nasceu (o gancho de prévia lê o projeto vivo dele). */
  store?: ProjectStore;
  /** Último ponto 3D (nível do plano de trabalho, cota relativa e altura do clique): refazer a prévia reaproveita o mesmo ponto. */
  ultimoNivel?: Id;
  ultimoZRel?: number;
  ultimaAlturaMm?: number;
  /** A peça de parede não coube no trecho entre quinas (aviso na barra de status). */
  naoCoube?: boolean;
  /** Lâmpada avulsa sobre soquete de outro tipo: aviso do tipo de lâmpada necessário. */
  avisoSoquete?: string;
}

export interface OpcoesMoverInsercao {
  semEncaixe: boolean;
  pontoNaParede?: Vec2;
  cameraPos?: Vec2;
  /** 3D: nível do plano de trabalho onde a peça nasce (a regra de nível: nunca o ativo com z deslocado). */
  nivelId?: Id;
  /** 3D: cota (m) relativa a esse nível, quando o cursor está numa superfície acima do plano (ex.: sobre uma bancada). */
  zRel?: number;
  /** 3D: cota (mm) do ponto apontado, relativa ao nível (altura do clique na parede). */
  alturaCliqueMm?: number;
  /** Alcance do encaixe na parede quando a peça já está na parede e gira (mantém a face sem soltar a peça). */
  distanciaParede?: number;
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
  const rascunhoBase = criarRascunho(id, familia.id, levelId, extras);
  const inclinacaoTeto = inclinacaoNoTeto(familia);
  const rascunho: Component = inclinacaoTeto && !rascunhoBase.inclinacao ? { ...rascunhoBase, inclinacao: inclinacaoTeto } : rascunhoBase;
  const z = zInicialNoNivel(projeto, familia, levelId, resolverComponente(projeto, rascunho).env);
  return z === null ? rascunho : { ...rascunho, z };
}

function textoStatusInsercao(familia: Familia, parede?: number, vizinho?: Id, semEncaixe?: boolean, naoCoube?: boolean): string {
  const lang = useI18n.getState().lang;
  if (naoCoube) return `${familia.nome}: ${traduzir(lang, 'm44_insercao_nao_cabe')}`;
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
  // Placa nova grava o modo padrão da família: sem o campo, a face segue o desenho dos projetos antigos (só a figura).
  const valores = ehFamiliaPlacaParametrica(familia) && opcoes.values?.modo === undefined
    ? { ...(opcoes.values ?? {}), modo: modoPadraoDaPlaca(familia) }
    : opcoes.values;
  const extras: ExtrasInsercaoBloco | undefined = opcoes.tipoId || valores
    ? { ...(opcoes.tipoId ? { typeId: opcoes.tipoId } : {}), ...(valores ? { values: valores } : {}) }
    : undefined;
  const posePreviaBase = opcoes.posePrevia ?? (ehFamiliaPlaca(familia) ? (ctx: ContextoPreviaBloco): PosePrevia | null => {
    const p = ctx.store.project;
    const projeto: Project = p.componentFamilies?.[ctx.familia.id]
      ? p
      : { ...p, componentFamilies: { ...(p.componentFamilies ?? {}), [ctx.familia.id]: ctx.familia } };
    const pos = planejarPlacaNoPonto(projeto, ctx.levelId, ctx.familia, ctx.rascunho, ctx.ponto, {
      ...(ctx.cameraPos ? { cameraPos: ctx.cameraPos } : {}),
    });
    if (!pos) return null;
    const lang = useI18n.getState().lang;
    const status = pos.avisos.includes('sobre_porta_na_folha')
      ? traduzir(lang, 'placa_pos_folha')
      : pos.avisos.includes('placa_suspensa')
        ? traduzir(lang, 'placa_pos_suspensa')
        : undefined;
    return {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      values: {
        ...(ctx.rascunho.values ?? {}),
        L: pos.L,
        A: pos.A,
        hInst: pos.hInstMm,
        montagem: pos.montagem,
        conteudo: pos.conteudo,
      },
      ...(pos.hospedeiro ? { hospedeiro: pos.hospedeiro } : {}),
      ...(status ? { status } : {}),
    };
  } : undefined);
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
      ...(posePreviaBase ? { posePrevia: posePreviaBase } : {}),
      store,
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
  const atual = useInsercaoBloco.getState().ativo;
  if (!atual) return null;
  // Regra de nível (3D): a peça nasce no nível do plano de trabalho; ao trocar, corpos, faces e o rascunho passam para esse nível.
  const cur = opcoes.nivelId && opcoes.nivelId !== atual.levelId && atual.projetoPrevia.levels.some((l) => l.id === opcoes.nivelId)
    ? trocarNivelDaInsercao(atual, opcoes.nivelId)
    : atual;

  const elevacao = levelElevation(cur.projetoPrevia, cur.levelId);
  // Peça com origem no centro nasce centrada no ponto do cursor (a caixa local e a geometria não mudam).
  const rascunhoDaPose: Component = { ...cur.rascunho, x: 0, y: 0, rotation: cur.rotacaoBase, mirrored: cur.mirrored };
  const origem = origemDaPecaCentradaNoPonto(cur.projetoPrevia, cur.familia, rascunhoDaPose, ponto, cur.caixa);
  // Seletor de encaixe da interface: `opcoes.semEncaixe` é só o Alt; o modo Livre e o vizinho vêm do seletor.
  const enc = opcoesDeEncaixeAtuais(opcoes.semEncaixe);
  const resultado = posarArrastado(
    {
      alvo: {
        id: cur.rascunho.id,
        pose: { x: origem.x, y: origem.y, rotation: cur.rotacaoBase, mirrored: cur.mirrored, z: elevacao },
        caixa: cur.caixa,
      },
      outros: cur.outros,
      faces: cur.faces,
    },
    {
      semEncaixe: enc.semEncaixe,
      encaixeVizinho: enc.encaixeVizinho,
      ...(opcoes.distanciaParede !== undefined ? { distanciaParede: opcoes.distanciaParede } : {}),
      ...(opcoes.pontoNaParede ? { pontoNaParede: opcoes.pontoNaParede } : {}),
      ...(opcoes.cameraPos ? { cameraPos: opcoes.cameraPos } : {}),
    },
  );

  const proximo: InsercaoBlocoAtiva = {
    ...cur,
    ultimoPonto: { ...ponto },
    ultimoSemEncaixe: opcoes.semEncaixe,
    ultimoNivel: cur.levelId,
    ultimoZRel: opcoes.zRel,
    ultimaAlturaMm: opcoes.alturaCliqueMm,
    naoCoube: resultado.naoCoube === true,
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
      // Superfície acima do plano (bancada, laje do nível): a cota apontada vale; sem ela, a altura de nascimento do nível.
      ...(opcoes.zRel !== undefined && Math.abs(opcoes.zRel) > 1e-9 ? { z: opcoes.zRel } : {}),
    },
  };
  // Prévia = clique: o gancho devolve a pose FINAL (a do planejador que também grava) e ela vira o rascunho mostrado.
  let status: string = textoStatusInsercao(cur.familia, resultado.parede, resultado.vizinho, enc.semEncaixe, resultado.naoCoube);
  if (cur.posePrevia) {
    const pose = cur.posePrevia({
      ponto: { ...ponto },
      ...(opcoes.pontoNaParede ? { pontoNaParede: { ...opcoes.pontoNaParede } } : {}),
      rascunho: proximo.rascunho,
      levelId: cur.levelId,
      store: cur.store ?? editor.store,
      familia: cur.familia,
      ...(opcoes.cameraPos ? { cameraPos: { ...opcoes.cameraPos } } : {}),
      ...(opcoes.alturaCliqueMm !== undefined ? { alturaCliqueMm: opcoes.alturaCliqueMm } : {}),
    });
    if (pose) {
      const base = { ...proximo.rascunho };
      delete base.hospedeiro;
      proximo.rascunho = {
        ...base,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        rotation: pose.rotation,
        ...(pose.values ? { values: { ...(proximo.rascunho.values ?? {}), ...pose.values } } : {}),
        ...(pose.hospedeiro ? { hospedeiro: pose.hospedeiro } : {}),
      };
      if (pose.status) status = pose.status;
    }
  }
  // Caixa de teto com laje de concreto acima vai na laje (sem cota apontada).
  if (opcoes.zRel === undefined || Math.abs(opcoes.zRel) <= 1e-9) {
    const naLaje = cotaDaCaixaNaLaje(cur.store?.project ?? cur.projetoPrevia, cur.familia, cur.levelId, proximo.rascunho);
    if (naLaje) proximo.rascunho = { ...proximo.rascunho, z: naLaje.z };
  }
  // Lâmpada avulsa: encaixa no soquete compatível próximo; sem alvo, apoia no forro/superfície (T8 deitada) e avisa.
  // A pose ajustada da prévia não gruda nos movimentos seguintes: cada movimento parte da cota apontada (ou do plano do nível).
  // Soquete de outro tipo não recebe a lâmpada e mostra ao usuário qual tipo ele aceita.
  if (ehLampadaAvulsa(cur.familia)) {
    const semInclinacao = { ...proximo.rascunho };
    delete semInclinacao.inclinacao;
    proximo.rascunho = { ...semInclinacao, z: opcoes.zRel ?? 0, rotation: cur.rotacaoBase, mirrored: cur.mirrored };
  }
  const encaixe = ajustarLampadaAoSoqueteDetalhado(cur.store?.project ?? cur.projetoPrevia, cur.familia, proximo.rascunho, { levelId: cur.levelId });
  proximo.rascunho = encaixe.componente;
  if (encaixe.situacao === 'soquete_incompativel' && encaixe.tipoNecessario !== undefined) {
    proximo.avisoSoquete = traduzir(useI18n.getState().lang, 'mep_lampada_soquete_incompativel', { tipo: encaixe.tipoNecessario });
    status = proximo.avisoSoquete;
  } else if (encaixe.situacao === 'solta') {
    proximo.avisoSoquete = traduzir(useI18n.getState().lang, 'mep_lampada_fora_soquete');
    status = proximo.avisoSoquete;
  } else {
    delete proximo.avisoSoquete;
  }
  useInsercaoBloco.setState({ ativo: proximo });
  useUi.setState((s) => ({ status, previewTick: s.previewTick + 1 }));
  return proximo;
}

/** Passa a inserção para o nível `nivelId`: rascunho, corpos vizinhos e faces de parede daquele nível. */
function trocarNivelDaInsercao(cur: InsercaoBlocoAtiva, nivelId: Id): InsercaoBlocoAtiva {
  const rascunho = { ...criarRascunhoNoNivel(cur.projetoPrevia, cur.familia, nivelId, cur.rascunho.id, cur.extras), rotation: cur.rotacaoBase, mirrored: cur.mirrored };
  return {
    ...cur,
    levelId: nivelId,
    rascunho,
    caixa: caixaLocalDoComponente(cur.projetoPrevia, rascunho) ?? cur.caixa,
    outros: corposDoNivel(cur.projetoPrevia, nivelId, new Set([cur.rascunho.id])),
    faces: facesDasParedes(cur.projetoPrevia, nivelId),
  };
}

/**
 * Refaz a prévia no último ponto com os mesmos parâmetros (teclas Ctrl/Alt/Shift mudaram, o plano de trabalho mudou, R girou).
 * A prévia nunca fica velha em relação ao que o clique gravaria.
 */
export function refazerPreviaInsercao(): void {
  const cur = useInsercaoBloco.getState().ativo;
  if (!cur?.ultimoPonto) return;
  moverInsercaoBloco(cur.ultimoPonto, {
    semEncaixe: cur.ultimoSemEncaixe,
    ...(cur.paredeSnap === undefined ? {} : { distanciaParede: 0.75 }),
    ...(cur.ultimoPontoParede ? { pontoNaParede: cur.ultimoPontoParede } : {}),
    ...(cur.ultimoCamPos ? { cameraPos: cur.ultimoCamPos } : {}),
    ...(cur.ultimoNivel ? { nivelId: cur.ultimoNivel } : {}),
    ...(cur.ultimoZRel !== undefined ? { zRel: cur.ultimoZRel } : {}),
    ...(cur.ultimaAlturaMm !== undefined ? { alturaCliqueMm: cur.ultimaAlturaMm } : {}),
  });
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
    ...(cur.paredeSnap === undefined ? {} : { distanciaParede: 0.75 }),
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
    status: textoStatusInsercao(cur.familia, parede, undefined, false, proximo?.naoCoube),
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
      ...(cur.ultimaAlturaMm !== undefined ? { alturaCliqueMm: cur.ultimaAlturaMm } : {}),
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

  let componente = structuredClone(cur.rascunho);
  let caixaDaPeca: Id | undefined;
  if (!cur.aoConfirmar && !cur.posePrevia) {
    const hospedeiro = hospedeiroDaPecaNoPonto(store.project, cur.levelId, cur.familia, componente);
    if (hospedeiro) {
      let h = hospedeiro;
      // O encaixe da biblioteca posiciona o rascunho pela caixa; o vínculo de parede guarda a posição do CENTRO ao longo
      // da face (o ponto de origem local pode ser uma borda). Projeta o centro da caixa na parede para não deslocar a peça.
      if (h.tipo === 'parede') {
        const parede = store.project.elements[h.id];
        if (parede?.kind === 'wall') {
          const cx = (cur.caixa.min[0] + cur.caixa.max[0]) / 2;
          const cy = (cur.caixa.min[1] + cur.caixa.max[1]) / 2;
          const centro = pontoNoMundo(componente, { x: cx, y: cy, z: 0 });
          const dx = parede.b.x - parede.a.x;
          const dy = parede.b.y - parede.a.y;
          const comprimento = Math.hypot(dx, dy);
          if (comprimento > 1e-9) {
            const aoLongo = ((centro.x - parede.a.x) * dx + (centro.y - parede.a.y) * dy) / comprimento;
            h = { ...h, aoLongo: Math.min(comprimento, Math.max(0, aoLongo)) };
          }
        }
      }
      componente.hospedeiro = h;
    }
  }
  // Tomada/interruptor vêm com a caixa; soltos sobre uma caixa avulsa (ou o contrário) encaixam e andam juntos.
  if (cur.familia.caixaEmbutida !== undefined) componente.caixaEmbutida = true;
  if (cur.familia.hospedagem === 'parede') {
    const enc = encaixarComponenteEletrico(store.project, componente, cur.familia);
    componente = enc.componente;
    if (enc.contraparte?.tipo === 'caixa' && cur.familia.caixaEmbutida !== undefined) componente.caixaId = enc.contraparte.id;
    if (enc.contraparte?.tipo === 'peca' && (cur.familia.id === 'fam_caixa_4x2' || cur.familia.id === 'fam_caixa_4x4')) caixaDaPeca = enc.contraparte.id;
  }
  try {
    store.transaction('Inserir bloco da biblioteca', () => {
      if (!cur.jaNoProjeto) {
        for (const dep of cur.dependencias) store.exec({ type: 'upsertFamily', family: structuredClone(dep) });
        store.exec({ type: 'upsertFamily', family: structuredClone(cur.familia) });
      }
      // Peça de incêndio (placa, extintor, hidrante...): a disciplina Preventivo entra na mesma transação, para nunca cair em Hidrossanitário.
      for (const c of comandosPresetParaPeca(store.project, cur.familia.id, cur.levelId, useI18n.getState().lang)) store.exec(c, undefined, useI18n.getState().lang);
      store.exec({ type: 'addComponent', component: componente });
      if (caixaDaPeca !== undefined) store.exec({ type: 'setCaixaDoDispositivo', dispositivoId: caixaDaPeca, caixaId: componente.id });
    });
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : 'Não foi possível inserir o módulo.' });
    useInsercaoBloco.setState({ ativo: null });
    return null;
  }

  const lang = useI18n.getState().lang;
  const aviso = cur.naoCoube ? `${traduzir(lang, 'm44_insercao_nao_cabe')} · ` : '';
  const avisoSoquete = cur.avisoSoquete ? `${cur.avisoSoquete} · ` : '';
  const mensagem = manterAtivo
    ? traduzir(lang, 'm44_insercao_feita_continuar', { nome: cur.familia.nome })
    : traduzir(lang, 'm44_insercao_feita', { nome: cur.familia.nome });
  useUi.setState((s) => ({
    selection: [componente.id],
    selectedLevel: null,
    status: `${aviso}${avisoSoquete}${mensagem}`,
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
