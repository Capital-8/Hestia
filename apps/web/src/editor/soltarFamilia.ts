import {
  caixaLocalDoComponente,
  corposDoNivel,
  facesDasParedes,
  cotaDaCaixaNaLaje,
  planejarCaixaDeTeto,
  origemDaPecaCentradaNoPonto,
  posarArrastado,
  resolverComponente,
  type CaixaLocal,
  type Corpo,
  type EntradaArrasto,
  type FaceDeParede,
  type OpcoesArrasto,
  type ResultadoArrasto,
} from '@hestia/engine';
import { familiaDaBiblioteca, levelElevation, newId, zInicialNoNivel, type Component, type Familia, type Id, type Project, type ProjectStore } from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado } from '@hestia/tools';
import { screenToWorld, type Viewport } from '@hestia/render';
import type { Camera } from 'three';
import { t as traduzir, useI18n, type Dict } from './i18n.ts';

/** Texto da frente de móveis no idioma ativo (função fora do React). */
const tm = (key: keyof Dict, args?: Record<string, string | number>): string => traduzir(useI18n.getState().lang, key, args);
import type { Vec2 } from '@hestia/geom';
import { useUi } from './state.ts';
import { faltantes } from '../ui/familia/carregarNoProjeto.ts';
import { pontoNoPlanoHorizontal } from '../ui/viewport/planoHorizontal.ts';

/*
 * Soltar uma família da paleta no canvas (F3-biblioteca): converte o ponto da vista em ponto do mundo, carrega a família
 * (com as dependências) quando ela ainda não está no projeto e insere a instância já encaixada em parede/vizinho, num só
 * passo de desfazer. A lógica é pura: o DOM e o three.js entram só pela conversão do ponto e pelas dependências injetáveis.
 */

/** Tipo do `dataTransfer` usado pela paleta; o canvas só aceita solturas com este tipo. */
export const TIPO_DRAG_FAMILIA = 'application/x-hestia-familia';

/** Cópia de emergência para componente sem peças: mantém a inserção utilizável sem encaixe geométrico. */
const CAIXA_VAZIA: CaixaLocal = { min: [0, 0, 0], max: [0, 0, 0] };

/** Dependências do soltar; nos testes podem ser trocadas por versões simuladas (como em `arrasto3d.ts`). */
export interface DepsSoltarFamilia {
  caixaLocalDoComponente: (p: Project, c: Component) => CaixaLocal | null;
  corposDoNivel: (p: Project, levelId: Id, excluir: ReadonlySet<Id>) => Corpo[];
  facesDasParedes: (p: Project, levelId: Id) => FaceDeParede[];
  posarArrastado: (entrada: EntradaArrasto, opcoes?: OpcoesArrasto) => ResultadoArrasto;
  familiaDaBiblioteca: (id: Id) => Familia | undefined;
  newId: (prefix: string) => Id;
  /** Seleciona o componente recém-criado. */
  selecionar: (ids: Id[]) => void;
  /** Mensagem para a barra de status. */
  avisar: (mensagem: string) => void;
}

const DEPS_REAIS: DepsSoltarFamilia = {
  caixaLocalDoComponente,
  corposDoNivel,
  facesDasParedes,
  posarArrastado,
  familiaDaBiblioteca,
  newId,
  selecionar: (ids) => useUi.setState({ selection: ids, selectedLevel: null }),
  avisar: (mensagem) => useUi.setState({ status: mensagem }),
};

export interface SoltarFamiliaArgs {
  store: ProjectStore;
  familiaId: Id;
  levelId: Id;
  /** Ponto do mundo (m) onde o móvel cai; a vista já converteu o ponteiro. */
  ponto: Vec2;
  /** Ponto (x, y) da parede sob o cursor no 3D, para priorizar encaixe nessa parede. */
  paredeAlvo?: Vec2;
  cameraPos?: Vec2;
  deps?: Partial<DepsSoltarFamilia>;
}

export type ResultadoSoltura =
  | { ok: true; id: Id; parede?: number; vizinho?: Id }
  | { ok: false; erro: string };

/** Id da família carregado pelo `dataTransfer`, ou null quando o arrasto não é da paleta. */
export function idDaFamiliaArrastada(dt: DataTransfer | null): Id | null {
  const id = dt?.getData(TIPO_DRAG_FAMILIA).trim();
  return id ? id : null;
}

/** Aceita (e marca como cópia) só o arrasto de família da paleta. */
export function prepararArrastoDeFamilia(e: { dataTransfer: DataTransfer; preventDefault: () => void }): void {
  if (!e.dataTransfer.types.includes(TIPO_DRAG_FAMILIA)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
}

/**
 * Ponto do mundo sob o ponteiro para a vista ativa: planta pelo `screenToWorld`; 3D pelo plano horizontal na elevação do
 * nível. Corte/prancha e 3D sem câmera devolvem null (soltar ali não faz nada).
 */
export function pontoDeSolturaDaVista(
  view: string,
  pontoLocal: Vec2,
  tamanho: { width: number; height: number },
  camera: Camera,
  viewport: Viewport | null,
  projeto: Project,
  levelId: Id,
): Vec2 | null {
  if (view === '3d') {
    const ndc = { x: (pontoLocal.x / tamanho.width) * 2 - 1, y: 1 - (pontoLocal.y / tamanho.height) * 2 };
    return pontoNoPlanoHorizontal(camera, ndc, levelElevation(projeto, levelId));
  }
  if (view !== 'plan' || !viewport) return null;
  return screenToWorld(viewport, pontoLocal);
}

export interface SoltarDaPaletaArgs {
  familiaId: Id;
  view: string;
  pontoLocal: Vec2;
  tamanho: { width: number; height: number };
  camera: Camera;
  viewport: Viewport | null;
  projeto: Project;
  store: ProjectStore;
  levelId: Id;
  paredeAlvo?: Vec2;
}

/** Ponte do canvas: converte o ponto local da vista e entrega a soltura; fora da planta/3D não faz nada. */
export function soltarDaPaleta({ familiaId, view, pontoLocal, tamanho, camera, viewport, projeto, store, levelId, paredeAlvo }: SoltarDaPaletaArgs): ResultadoSoltura | null {
  const ponto = paredeAlvo ?? pontoDeSolturaDaVista(view, pontoLocal, tamanho, camera, viewport, projeto, levelId);
  const cameraPos = view === '3d' ? { x: camera.position.x, y: camera.position.y } : undefined;
  return ponto ? soltarFamilia({ store, familiaId, levelId, ponto, paredeAlvo, cameraPos }) : null;
}

function projetoComFamilias(p: Project, familias: readonly Familia[]): Project {
  const componentFamilies = { ...(p.componentFamilies ?? {}) };
  for (const familia of familias) componentFamilies[familia.id] = familia;
  return { ...p, componentFamilies };
}

function mensagemDeInsercao(familia: Familia, resultado: ResultadoArrasto): string {
  if (resultado.parede !== undefined) return tm('mov_encaixado_familia', { nome: familia.nome });
  if (resultado.vizinho !== undefined) return tm('mov_colado_familia', { nome: familia.nome });
  return tm('mov_inserido_familia', { nome: familia.nome });
}

/**
 * Solta a família no ponto: valida nível e família, resolve a caixa com a família já disponível (para o encaixe), posa pelo
 * `posarArrastado` e grava a carga da família + a instância numa única transação. Devolve o id criado ou o motivo do erro.
 */
export function soltarFamilia({ store, familiaId, levelId, ponto, paredeAlvo, cameraPos, deps }: SoltarFamiliaArgs): ResultadoSoltura {
  const d: DepsSoltarFamilia = { ...DEPS_REAIS, ...deps };
  const projeto = store.project;

  if (!projeto.levels.some((nivel) => nivel.id === levelId)) {
    const erro = tm('mov_nivel_ativo_nao_encontrado');
    d.avisar(erro);
    return { ok: false, erro };
  }

  const existente = projeto.componentFamilies?.[familiaId];
  const daBiblioteca = existente ? null : d.familiaDaBiblioteca(familiaId);
  const familia = existente ?? daBiblioteca;
  if (!familia) {
    const erro = tm('mov_familia_nao_encontrada', { id: familiaId });
    d.avisar(erro);
    return { ok: false, erro };
  }

  const dependencias = existente ? [] : faltantes(store, familia);
  // A caixa e o entorno precisam enxergar a família antes de ela entrar no projeto: resolve num rascunho só de leitura.
  const projetoDaPose = projetoComFamilias(projeto, [...dependencias, ...(existente ? [] : [familia])]);

  const id = d.newId('cm');
  const rascunho: Component = {
    id,
    kind: 'component',
    familyId: familia.id,
    typeId: null,
    levelId,
    order: 0,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
  };
  const caixa = d.caixaLocalDoComponente(projetoDaPose, rascunho) ?? CAIXA_VAZIA;
  const origem = origemDaPecaCentradaNoPonto(projetoDaPose, familia, rascunho, ponto, caixa);
  rascunho.x = origem.x;
  rascunho.y = origem.y;
  const outros = d.corposDoNivel(projetoDaPose, levelId, new Set<Id>([id]));
  const faces = d.facesDasParedes(projetoDaPose, levelId);
  const resultado = d.posarArrastado({
    alvo: {
      id,
      pose: { x: origem.x, y: origem.y, rotation: 0, mirrored: false, z: levelElevation(projeto, levelId) },
      caixa,
    },
    outros,
    faces,
  }, {
    distanciaParede: 1,
    ...(paredeAlvo ? { pontoNaParede: paredeAlvo } : {}),
    ...(cameraPos ? { cameraPos } : {}),
  });

  const componente: Component = {
    ...rascunho,
    x: resultado.pose.x,
    y: resultado.pose.y,
    rotation: resultado.pose.rotation,
    mirrored: resultado.pose.mirrored,
  };
  // Luminária de teto nasce presa ao forro do nível (ficha W57): o `z` é local ao nível, como no `ComponentTool`.
  const zTeto = cotaDaCaixaNaLaje(projetoDaPose, familia, levelId, resultado.pose)?.z
    ?? zInicialNoNivel(projetoDaPose, familia, levelId, resolverComponente(projetoDaPose, rascunho).env);
  if (zTeto !== null) componente.z = zTeto;
  const encaixe = ajustarLampadaAoSoqueteDetalhado(projetoDaPose, familia, componente, { levelId });
  const posicionado = encaixe.componente;
  componente.x = posicionado.x;
  componente.y = posicionado.y;
  componente.z = posicionado.z;
  componente.rotation = posicionado.rotation;
  if (posicionado.inclinacao !== undefined) componente.inclinacao = posicionado.inclinacao;

  let lajeFina = false;
  try {
    store.transaction('mov_undo_soltar', () => {
      for (const dependencia of dependencias) store.exec({ type: 'upsertFamily', family: structuredClone(dependencia) });
      if (!existente) store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
      store.exec({ type: 'addComponent', component: componente });
      // Luminária de teto liga em caixa: a octogonal entra no forro junto (opção "Caixa octogonal no forro" da ferramenta).
      if (useUi.getState().options.caixaNoForro !== false) {
        const plano = planejarCaixaDeTeto(store.project, componente, d.newId);
        if (plano) for (const cmd of plano.comandos) store.exec(cmd);
        lajeFina = plano?.aviso !== undefined;
      }
    });
  } catch (e) {
    const erro = e instanceof Error ? e.message : tm('mov_soltar_falhou');
    d.avisar(erro);
    return { ok: false, erro };
  }

  d.selecionar([id]);
  const avisoSoquete = encaixe.situacao === 'soquete_incompativel' && encaixe.tipoNecessario !== undefined
    ? tm('mep_lampada_soquete_incompativel', { tipo: encaixe.tipoNecessario })
    : encaixe.situacao === 'solta'
      ? tm('mep_lampada_fora_soquete')
      : undefined;
  const mensagem = mensagemDeInsercao(familia, resultado);
  d.avisar([mensagem, avisoSoquete, lajeFina ? tm('mep_caixa_laje_fina') : undefined].filter((x) => x !== undefined).join(' '));
  return {
    ok: true,
    id,
    ...(resultado.parede !== undefined ? { parede: resultado.parede } : {}),
    ...(resultado.vizinho !== undefined ? { vizinho: resultado.vizinho } : {}),
  };
}
