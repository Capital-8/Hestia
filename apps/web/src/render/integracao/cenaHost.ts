/**
 * Ponte projeto → contrato de cena da sessão de render (F1.13 ligando F1.12/F1.14).
 *
 * A cena é a **mesma** `SceneSnapshot` de `packages/plugin-api/src/scene.ts`, montada a partir da
 * projeção que os plugins já usam (`plugins/sceneExport.ts`) — não existe segunda forma de cena.
 * Sem a malha da cena 3D montada (a view Render é palco inteiro e não tem um `Object3D` do editor),
 * as entidades vão com `mesh: null`; o backend recebe a lista completa e a geometria entra quando a
 * extração da cena viva for ligada (dívida declarada em `docs/render/DESVIOS.md`, `DV-72`).
 *
 * O settings é o canônico do fio (`renderSettingsOf`, F1.16): o painel só contribui com a qualidade de
 * sessão (preset/TAA/maxFps), nunca com campos do projeto. O rascunho de captura espelha `output`.
 */

import { agoraMs, diag } from './diagRender.ts';
import { projetoIgualSemRender } from './cacheCena.ts';
import { contarCenaMontada } from './metricasRender.ts';
import { comGramado } from './cenaGramado.ts';
import {
  RENDER_CONTRACT,
  SCENE_AXES,
  SCENE_UNITS,
  type RenderCamera,
  type RenderSettings,
  type SceneEntity,
  type SceneMesh,
  type SceneSnapshot,
  type StillFormat,
} from '@hestia/plugin-api';
import {
  applyRender,
  RENDER_DESKTOP_LIMITS,
  renderOf,
  renderSettingsOf,
  view3dOf,
  type Project,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import { resolveLevelTs } from '@hestia/engine';
import { ModelScene, conteudoDeVegetacao } from '@hestia/render';
import type { Object3D } from 'three';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { texturas3d } from '../../editor/texturas3d.ts';
import { visibilityOf } from '../../editor/viewVisibility.ts';
import { baseAtual, carregarCatalogo, catalogoEmCache } from '../../editor/texturasOnline.ts';
import { buildSceneContent, contextoDeExtracao, extractElementMeshes } from '../../plugins/sceneExport.ts';
import { CacheExtracaoCena } from '../../plugins/cacheExtracaoCena.ts';
import { ResolucaoCancelada } from '@hestia/engine/src/worker/protocolo.ts';
import { criarClienteCena, type ClienteCena } from './cenaWorker.ts';
import { extrairComponentesLocais, usarInstanciasComponentes } from './componentesLocais.ts';
import { emDesktopComRender } from '../portaTauri.ts';
import { avisoDeTexturaDeBloco, texturaLocalDeBloco } from './texturasBlocos.ts';
import { resolverTexturasJaEmCache } from './armazemTexturas.ts';
import { completarMapasDaBiblioteca, imagemUsaCatalogo } from './complementosTextura.ts';
import { categoriasOcultasDe, type EstadoDaVista } from './sceneVisibilidade.ts';
import type { RenderCaptureDraft } from '../session/types.ts';
import type { RenderViewSessionState } from '../../editor/renderView.ts';

export interface OpcoesCena {
  camera: RenderCamera;
  /** Contador que cresce a cada cena publicada (nunca volta atrás na mesma sessão). */
  revision: number;
  /** Identificador estável do projeto (pasta da biblioteca ou nome). */
  projectId?: string | null;
}

/**
 * Cena de onde o render extrai as malhas: a vista 3D viva quando existe (mais barata) ou uma `ModelScene`
 * headless montada a partir do projeto (abertura fria, DV-72). A headless é cacheada por conteúdo do projeto
 * (W72: `render` não conta — mexer num controle do painel não refaz a cena) E pelo estado de visibilidade (A5):
 * a visibilidade não muda o projeto, mas muda o que a cena desenha.
 */
let headless: { projectId: string; projeto: Project; visibilidade: string; semComponentes: boolean; cena: ModelScene } | null = null;
const cacheExtracao = new CacheExtracaoCena();

/** Estatísticas do cache incremental de extração por entidade (diagnóstico/benchmark). */
export function estatisticasCacheExtracaoCena(): { acertos: number; faltas: number; tamanho: number } {
  return cacheExtracao.estatisticas();
}

/** Limpa `ModelScene` headless e cache de extração (ex.: troca de projeto/testes). */
export function limparCacheCenaHost(): void {
  headless?.cena.dispose();
  headless = null;
  cacheExtracao.limpar();
}

/** Chave estável do estado de visibilidade que a cena 3D usa (determinística: listas ordenadas). */
export function chaveDeVisibilidade(visibilidade?: EstadoDaVista): string {
  const ocultos = visibilidade?.ocultos;
  const categorias = visibilidade?.categoriasOcultas;
  return `${ocultos && ocultos.size > 0 ? [...ocultos].sort().join(',') : ''}|${categorias && categorias.size > 0 ? [...categorias].sort().join(',') : ''}`;
}

function cenaFonte(p: Project, visibilidade: EstadoDaVista | undefined, projectId: string, semComponentes = false): Object3D | null {
  // A cena da vista 3D NÃO é usada: ela só é montada quando a vista aparece e fica vazia/desatualizada
  // enquanto o usuário edita na planta — o render recebia "23 entidades, 0 com malha" e a construção
  // sumia (teste no app, 2026-11-27). Reaproveitamos a `ModelScene` headless no mesmo projeto para
  // preservar o `CacheMalhas` por nível em vez de recriar tudo a cada edição.
  const chave = chaveDeVisibilidade(visibilidade);
  const ocultos = visibilidade?.ocultos;
  const mesmoProjeto = headless !== null && headless.projectId === projectId;
  try {
    if (
      !headless ||
      !mesmoProjeto ||
      !projetoIgualSemRender(headless.projeto, p, ['render', 'vento']) ||
      headless.visibilidade !== chave ||
      headless.semComponentes !== semComponentes
    ) {
      const cena = mesmoProjeto ? headless!.cena : new ModelScene({ moveis: { sincrono: true } });
      if (!mesmoProjeto && headless) {
        headless.cena.dispose();
        cacheExtracao.limpar();
      }
      cena.texturas = texturas3d;
      const doEditor = editor.project === p;
      const niveis = p.levels.map((l) => (doEditor ? editor.resolved(l.id) : resolveLevelTs(p, l.id)));
      cena.update(p, niveis, {
        edges: false,
        shadows: true,
        dark: false,
        semArestas: true,
        semComponentes,
        ...(ocultos && ocultos.size > 0 ? { hidden: ocultos } : {}),
      });
      headless = { projectId, projeto: p, visibilidade: chave, semComponentes, cena };
    }
    return headless.cena.scene;
  } catch {
    return null;
  }
}

/**
 * Visibilidade da vista que o render espelha (A5): a vista 3D, a mesma que `ViewportCanvas` passa ao `ModelScene`.
 * Ocultar na vista (Hide in View permanente + temporário, isolamento e Reveal) sai de `visibilityOf` com a vista forçada
 * para 3D (o render é uma aba própria; a planta ativa não pode ditar o que ele mostra), e as categorias desligadas saem
 * de `view3dOf(p).overrides` — é o `shown('generic')` que esconde móveis e componentes na cena 3D.
 * Níveis: o 3D monta todos os níveis do projeto, então nenhum nível é filtrado aqui.
 */
export function estadoDaVistaDeRender(p: Project, st: ReturnType<typeof useUi.getState> = useUi.getState()): EstadoDaVista {
  const vis = visibilityOf(p, { ...st, view: '3d' });
  return { ocultos: vis.hidden, categoriasOcultas: categoriasOcultasDe(view3dOf(p)) };
}

/**
 * Catálogo e base de texturas da cena, do mesmo lugar que `plugins/appPorts.ts` usa. Só o desktop
 * recebe texturas `https://` (o web/WASM fica congelado); sem catálogo em memória o comportamento é
 * o atual (cena sem `textures`). O download é disparado aqui e a view reenvia a cena quando ele chega.
 */
function texturasDaCena(p: Project): { catalogo: ReturnType<typeof catalogoEmCache>; base: string; procedurais: boolean } {
  // Web/WASM fica congelado (DV-76): sem o armazém do app nativo não há onde gravar o PNG procedural.
  if (!emDesktopComRender()) return { catalogo: null, base: '', procedurais: false };
  const base = baseAtual();
  const catalogo = catalogoEmCache(base);
  // W56: `basica:<id>` também usa o catálogo (normal/rugosidade complementares), não só `catalogo:<id>`.
  if (!catalogo && Object.values(p.materials).some((m) => imagemUsaCatalogo(m.aparencia?.textura?.imagemId))) {
    carregarCatalogo(fetch, base).catch(() => undefined);
  }
  // B3.6: no desktop as procedurais (`comp_*`, `proc:`, `basica:`) entram por padrão e o armazém as grava em PNG.
  return { catalogo, base, procedurais: true };
}

/** Primeiro terreno visível com geometria para suprimir o plano de fallback sobre piscinas escavadas e declives. */
export function terrenoDaCena(
  entities: readonly Pick<SceneEntity, 'id' | 'kind' | 'visible' | 'mesh'>[],
): string | undefined {
  return entities.find((e) => e.visible && e.kind === 'terrain' && (e.mesh?.indexCount ?? 0) > 0)?.id;
}

/** Cena do projeto para `scene.snapshot`/`definirCena`. Nunca lança: projeto vazio vira cena vazia. */
export function montarCenaDoProjeto(p: Project, opcoes: OpcoesCena): SceneSnapshot {
  return montarCena(p, opcoes, estadoDaVistaDeRender(p), null);
}

/**
 * Mesma cena de `montarCenaDoProjeto`, com a geometria extraída fora da thread principal quando há worker (`cenaWorker.ts`):
 * a thread principal só junta materiais, blocos, luzes e texturas. Sem worker, ou se ele falhar, monta no caminho síncrono
 * (o resultado é o mesmo). Rejeita com `ResolucaoCancelada` quando um pedido mais novo substituiu este: quem chama descarta.
 */
export async function montarCenaDoProjetoAsync(p: Project, opcoes: OpcoesCena, cliente: ClienteCena | null = clienteDaCena()): Promise<SceneSnapshot> {
  const visibilidade = estadoDaVistaDeRender(p);
  if (!cliente?.disponivel) return montarCena(p, opcoes, visibilidade, null);
  let malhas: Map<string, SceneMesh>;
  try {
    malhas = await cliente.extrair(p, [...(visibilidade.ocultos ?? [])]);
  } catch (e) {
    if (e instanceof ResolucaoCancelada) throw e;
    diag(`montarCena: worker de cena falhou (${e instanceof Error ? e.message : String(e)}); montando na thread principal`);
    return montarCena(p, opcoes, visibilidade, null);
  }
  // Cede um tick após reidratação das malhas antes de juntar materiais/blocos/texturas.
  await new Promise<void>((r) => setTimeout(r, 0));
  return montarCena(p, opcoes, visibilidade, malhas, cliente.ultimaVegetacao, cliente.ultimosTransforms);
}

/** O cliente do worker de cena do app (criado na primeira vez; indisponível sem `Worker`). */
let clientePadrao: ClienteCena | null = null;
export function clienteDaCena(): ClienteCena {
  clientePadrao ??= criarClienteCena();
  return clientePadrao;
}

/** Troca o cliente do worker de cena (testes: worker simulado). `null` volta ao cliente do app, criado sob demanda. */
export function definirClienteDaCena(cliente: ClienteCena | null): void {
  clientePadrao?.desligar();
  clientePadrao = cliente;
}

/** Cancela o pedido de cena em andamento no worker (a promessa dele rejeita com `ResolucaoCancelada`). */
export function cancelarCenaEmVoo(): void {
  clientePadrao?.cancelar();
}

/** O worker de cena está ligado? Quando não, `montarCenaDoProjeto` (síncrono) é o caminho. */
export function cenaEmWorkerDisponivel(): boolean {
  return clienteDaCena().disponivel;
}

function montarCena(
  p: Project,
  opcoes: OpcoesCena,
  visibilidade: EstadoDaVista,
  malhas: ReadonlyMap<string, SceneMesh> | null,
  vegetacaoPronta?: ReturnType<typeof conteudoDeVegetacao> | null,
  transformsProntos?: ReadonlyMap<string, number[]> | null,
): SceneSnapshot {
  contarCenaMontada();
  const t0 = agoraMs();
  // DV-72: o render não depende de a Vista 3D ter sido aberta; na abertura fria monta a cena headless.
  // W9: os blocos levam a textura embutida só no desktop (o cache de texturas é do app nativo); web/WASM fica congelado.
  // A5: a visibilidade da vista 3D (ocultos, categorias desligadas) vale para blocos e componentes da biblioteca.
  const projectId = opcoes.projectId && opcoes.projectId !== '' ? opcoes.projectId : `projeto:${p.name}`;
  let malhasEfetivas = malhas;
  let transformsEfetivos = transformsProntos ?? undefined;
  let fonte: Object3D | null = null;
  if (!malhas) {
    const { materialPrincipal, materiaisValidos } = contextoDeExtracao(p);
    let comp: { meshes: Map<string, SceneMesh>; transforms: Map<string, number[]> } | null = null;
    if (usarInstanciasComponentes()) {
      try {
        comp = extrairComponentesLocais(p, visibilidade?.ocultos, visibilidade?.categoriasOcultas, materiaisValidos);
      } catch {
        comp = null;
      }
    }
    fonte = cenaFonte(p, visibilidade, projectId, comp !== null);
    if (comp && fonte) {
      const extraidas = extractElementMeshes(fonte, (id) => materialPrincipal.get(id) ?? null, materiaisValidos, cacheExtracao);
      for (const [id, mesh] of comp.meshes) extraidas.set(id, mesh);
      malhasEfetivas = extraidas;
      transformsEfetivos = comp.transforms;
      fonte = null;
    }
  }
  const t1 = agoraMs();
  const texturas = texturasDaCena(p);
  const bruto = buildSceneContent(
    p,
    fonte,
    texturas,
    emDesktopComRender() ? { resolver: texturaLocalDeBloco, aviso: (a) => avisoDeTexturaDeBloco(a) } : false,
    {},
    visibilidade,
    cacheExtracao,
    malhasEfetivas ?? undefined,
    transformsEfetivos,
  );
  // W56: `basica:` ganha normal/rugosidade do catálogo homônimo e dos `.webp` locais empacotados (só no desktop).
  const conteudo = completarMapasDaBiblioteca(bruto, p, { ...texturas, locais: emDesktopComRender() });
  const luzes = conteudo.lights ?? [];
  diag(`montarCena: visibilidade+cenaFonte ${Math.round(t1 - t0)} ms, buildSceneContent ${Math.round(agoraMs() - t1)} ms: entidades=${conteudo.entities.length} materiais=${conteudo.materials.length} texturas=${conteudo.textures.length} luzes=${luzes.length}`);
  // Vegetação por instâncias (0.3.0): ativos por espécie, uma entidade por planta e o vento da cena.
  const vegetacao = vegetacaoPronta ?? conteudoDeVegetacao(p, visibilidade.ocultos);
  const comVegetacao = vegetacao.entities.length > 0;
  const entidades = comVegetacao ? [...conteudo.entities, ...(vegetacao.entities as unknown as SceneEntity[])] : conteudo.entities;
  const materiais = comVegetacao ? [...conteudo.materials, ...(vegetacao.materials as unknown as typeof conteudo.materials)] : conteudo.materials;
  const texturasCena = comVegetacao ? [...conteudo.textures, ...(vegetacao.textures as unknown as typeof conteudo.textures)] : conteudo.textures;
  const terrainEntityId = terrenoDaCena(entidades);
  const cena = {
    contract: RENDER_CONTRACT,
    projectId,
    projectName: p.name,
    revision: opcoes.revision,
    units: SCENE_UNITS,
    axes: SCENE_AXES,
    // O hash de cena é validado no formato pelo Rust; a cena viva do Hestia ainda não tem
    // canonicalizador TS (F1.5 cobre settings). Valor válido + DV-74 até F2.
    sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
    entities: entidades,
    materials: materiais,
    textures: texturasCena,
    // units-ok: comentario tecnico sobre unidade do contrato 1.3
    // 1.3: luzes artificiais (cd/cd/m²) já convertidas; ausente sem luminária, como nos snapshots anteriores.
    ...(luzes.length > 0 ? { lights: luzes } : {}),
    camera: opcoes.camera,
    terrain: {
      ...(terrainEntityId ? { entityId: terrainEntityId } : {}),
      planeFallback: { color: '#9d9c96', roughness: 0.95 },
    },
    overrides: comGramado(p, materiais, comVegetacao ? (vegetacao.overrides as SceneSnapshot['overrides']) : {}),
  };
  return resolverTexturasJaEmCache(cena);
}

/** Settings do fio a partir do projeto + preferências de sessão do painel. Pode lançar em bloco `newer`. */
export function montarSettingsDoProjeto(p: Project, sessao: RenderViewSessionState): RenderSettings {
  return renderSettingsOf(
    p,
    {
      quality: {
        preview: sessao.preview,
        temporalAA: sessao.temporalAA,
        maxFps: sessao.maxFps,
        ...(sessao.previewFog === false ? { previewFog: false } : {}),
      },
    },
    { limits: RENDER_DESKTOP_LIMITS },
  );
}

/**
 * Settings de **prévia** durante o arrasto (W34): aplica o patch numa cópia do projeto, sem tocar no
 * documento nem criar undo. `applyRender` valida o candidato como o comando faria; valor inválido
 * lança e a prévia é ignorada (o commit continua sendo a fonte da verdade).
 */
export function montarSettingsComPatch(
  p: Project,
  sessao: RenderViewSessionState,
  patch: RenderDeepPartial<ProjectRender>,
): RenderSettings {
  const copia: Project = { ...p, render: renderOf(p) };
  applyRender(copia, patch);
  return montarSettingsDoProjeto(copia, sessao);
}

/**
 * F1.20/D5: a captura só pede os formatos que o host produz nesta fase (o painel já mostra só esses).
 * O default do schema inclui EXR, que o sidecar da F1 recusa (`unsupported_feature`); sem nenhum formato
 * do projeto anunciado, usa o conjunto anunciado.
 */
export function formatosDaCaptura(formatosDoProjeto: readonly StillFormat[], anunciados: readonly string[]): StillFormat[] {
  const mantidos = formatosDoProjeto.filter((formato) => anunciados.includes(formato));
  if (mantidos.length > 0) return mantidos;
  return anunciados.filter((formato): formato is StillFormat => formato === 'png' || formato === 'exr');
}

/** Rascunho de captura (`output` do projeto); o painel ajusta depois com `iniciarStill(patch)`. */
export function rascunhoDeCaptura(p: Project): Partial<RenderCaptureDraft> {
  const output = renderOf(p).output;
  return {
    width: output.width,
    height: output.height,
    formats: output.formats.map((f) => f as StillFormat),
    samples: output.samples,
    ...(output.untilStopped ? { untilStopped: true } : {}),
    alpha: output.alpha,
    ...(output.dir ? { dir: output.dir } : {}),
    ...(output.basename ? { basename: output.basename } : {}),
  };
}
