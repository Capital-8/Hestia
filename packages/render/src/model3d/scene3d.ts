/* eslint-disable max-lines -- a cena 3D reúne o port GPU (faixas/sombras) e o alizar/esquadrias do plano; extrair depois. */
import * as THREE from 'three';
import { servicoMassa, entradaMassaDoProjeto, massasDoProjeto, servicoCortina, temTerreno, type MalhaTerreno, esquadriasDaCortina, modeloDaEsquadriaCortina, paredesCortina, temCortina, servicoGuardaCorpo, ServicoGuardaCorpo, applyPartialStructure, frameOfWall, openingGeometry, junctionOfWalls, pisoOuLajeNaFaixa, type JunctionLevel, type ResolvedWall, resolveCeilings, junctionLevel, resolveFloors, resolveRamps, resolveRoofs, resolveSlabs, resolveStairs, stairArrivalTop, type ResolvedLevel } from '@hestia/engine';
import { aplicarTexturaDoMaterial, ehFamiliaPlacaParametrica, lerMapeamento, lerVeio, materialComMapeamento, materialComVeio, apresentacaoDe, decodificarChaveMaterialDaCamada, massIssue, materialDoCatalogoUnico, materialProjetoDoAcabamento, openingsOfWall, terminoEhRegraParede, view3dOf, wallBaseElevation, wallHeight, wallsOnLevel, categoriaDoElemento, type Apresentacao, type Generic, type GraphicsCategory, type Id, type Material, type Opening, type Project, type SubelementoCortina, type Terrain, type TerrainRegion, type Tone, type View3DSettings, type VisualStyle } from '@hestia/model';
import { DARK, LIGHT } from '../plan/types.ts';
import { AVISO } from '../aviso.ts';
import { projetoDaJuncao } from '../plan/viewContext.ts';
import { OrbitCamera, cameraBasis } from './orbit.ts';
import { firstSurfaceDistance, prepararPicking } from './pick3d.ts';
import { faixaDaNevoa } from './nevoa3d.ts';
import { caixasEPrismasDaAbertura, montarAbertura, montarAberturaDoModelo } from './aberturas3d.ts';
import { materialNoProjeto } from './glassAppearance.ts';
import { arestasDaSilhuetaDeCaixas } from './silhuetaCaixas3d.ts';
import { arestasDosLotes, genericosAcimaDoOrcamento, geometriaDoLote, juntarLotes, loteDeGeometria } from './lotesMalha3d.ts';
import { SombrasDaCena, SOMBRA_MAX_TRIANGULOS, prepararSombraDoQuadro, SOMBRA_INTENSIDADE, SOMBRA_OPACIDADE_CHAO, type FaixaDeSombra } from './sombras3d.ts';
import { LotesPorFaixa, type Faixa3D } from './faixas3d.ts';
import { assinaturaOcultasDeAparencia, estiloExigeReconstrucao3d } from './aparenciaRapida3d.ts';
import { BITS_PROFUNDIDADE, diagnosticarOrigem, diagnosticarProfundidade, type DiagnosticoOrigem, type DiagnosticoProfundidade } from './precisao3d.ts';
import { buildEaveSolids } from './eaveSolids.ts';
import { buildStairSolids } from './stairSolids.ts';
import { buildGuardaCorpoSolids } from './guardaCorpo3d.ts';
import { grupoSoEixos, montarGrupoCortina } from './cortinaGrupo3d.ts';
import { RealceSubelementoCortina } from './cortinaSub3d.ts';
import { buildGenericSolids } from './genericSolids.ts';
import { arestasDoTerreno, bordaTracejadaDeReserva, chaveDoTerreno, fonteDoServicoTerreno, materialDeCorTN, regioesPorTerreno, solidosDoTerreno, terrenosDoProjeto, type FonteTerreno } from './terreno3d.ts';
import { COR_LINHA_LOTE_3D, linhasDosLotes3d } from './lote3d.ts';
import { buildComponentSolids, MATERIAIS_DE_COMPONENTE, planejarLodDoNivel, type PlanoLodNivel } from './componentSolids.ts';
import { PlacasDaCena } from './placas3d.ts';
import { PisoAntiderrapante3d } from './pisoAntiderrapante3d.ts';
import { MoveisDaCena } from './furnitureCena.ts';
import type { OpcoesMoveis } from './furnitureSolids.ts';
import { buildCadLines } from './cad3d.ts';
import { buildLevels, disposeLevels, layoutLevels } from './levels3d.ts';
import { LEVEL_LINE_OFFSET, levelProjectBox } from './levelsData.ts';
import { buildRampSolids } from './rampSolids.ts';
import { buildStructuralSolids } from './structuralSolids.ts';
import { RealcesDaCena } from './realceDaCena3d.ts';
import { CamadaSobreposicoesPlugin, type FonteSobreposicoesPlugin } from './pluginOverlay.ts';
import { CamadaArmaduras, OPACIDADE_MODELO_ARMADURAS, type DadosArmadurasProjeto, type ModoArmaduras } from './armaduraOverlay.ts';
import { GRUPO_DE_REALCE_VAZIO, RealceDaCortina, type GrupoDeRealceCortina } from './realceCortina3d.ts';
import { buildLevelSolidsComCaixas } from './paredesInstanciadas3d.ts';
import { CaixasDoNivel, chaveDaColecao, faixasDosIds, type ColecaoCaixas } from './caixasDoNivel3d.ts';
import { arestasDasCaixas, criarCaixaUnitaria, geometriaDeCaixas } from './caixas3d.ts';
import { buildCeilingSolids, buildFloorSolids, buildLevelSolids, buildRoofSolids, buildSlabSolids, filtrarParedesDoNivel, type ElementRange, type LoteSolido } from './solids.ts';
import { buildPoolSolids } from './poolSolids.ts';
import { Vegetacao3d } from './vegetacao3d.ts';
import { buildBriseSolids } from './briseSolids.ts';
import { Materiais3D } from './materiais3d.ts';
import type { TexturasProvedor3D } from './texturas3d.ts';
import { CacheMalhas, bytesDeNivel, disposeNivel, type EntradaNivel, type PickSource } from './cacheMalhas3d.ts';
import { chavesDeCortina, chavesDeGuardaCorpo, chavesDeMassaCor, chavesDeMassaGeometria, chavesDeNivel } from './chaveNivel3d.ts';
import { CacheDeMassas3d, contornoDaBase, massasDoNivel, montarLoteDeMassas, temMassa } from './massa3d.ts';
import { geometriaDoLoteDeMassas, malhaDeMassas, materiaisDoLote, reservaDaBase } from './massaGrupo3d.ts';
import { caixaDaSelecao } from './selecao3d.ts';
import { EixosDaOrigem3d } from './eixosOrigem3d.ts';
import { SetasDirecaoLaje3d } from './setaDirecaoLaje3d.ts';

/** O mínimo do renderer que o gancho de quadro da cena lê (o three chama `scene.onBeforeRender` com o renderer real). */
export interface RendererDeQuadro {
  shadowMap: { autoUpdate: boolean; needsUpdate: boolean; enabled?: boolean };
  /** Tamanho da área de desenho em px CSS (o three fornece; sem ele a sombra fica no tamanho configurado). */
  getSize?(alvo: THREE.Vector2): THREE.Vector2;
}

/** Geometria do modelo em coordenadas de mundo, para a etapa "papel" da prancha (decisão 0040). */
export interface VetoresDaCena {
  /** Triângulos de face: 9 números por triângulo (x, y, z de cada vértice). */
  trianglePositions: Float32Array;
  /** Índices dos triângulos (3 por triângulo); hoje é a sequência 0,1,2…, mas o BVH usa a forma indexada. */
  triangleIndices: Uint32Array;
  /** Arestas: 6 números por segmento (dois pontos). */
  edges: Float32Array;
  /** Caixa do modelo (sem datum, chão ou grade). */
  box: THREE.Box3;
  /** Caixa da edificação sem o terreno (evita que um terreno vasto encolha o edifício no enquadramento 3D). */
  boxEdificacao?: THREE.Box3;
  /** Eixos de tubos e conexões, desenhados por cima no isométrico das instalações. */
  eixos?: EixoDeRede[];
}

/** Um segmento unifilar de rede: pontos na cena, cor do sistema e, nos tubos, o diâmetro nominal. */
export interface EixoDeRede {
  elementId: Id;
  cor: string;
  dn: number | null;
  a: [number, number, number];
  b: [number, number, number];
}

function materialDaCena(mats: Project['materials'] | undefined, id: Id): Material | undefined {
  if (!mats) return undefined;
  const direta = materialNoProjeto(mats, id);
  if (direta) return direta;
  const dec = decodificarChaveMaterialDaCamada(id);
  if (dec.baseId !== id) {
    const base = materialNoProjeto(mats, dec.baseId);
    if (base) return { ...aplicarTexturaDoMaterial(base, dec), id };
  }
  const projId = materialProjetoDoAcabamento(id);
  if (projId) {
    const pbr = materialNoProjeto(mats, projId);
    if (pbr) return { ...pbr, id };
  }
  return undefined;
}

/**
 * Opções herdadas. A vista 3D lê arestas e sombras de `view3dOf(p)` (decisão 0015 §2.2): `edges` e `shadows` são
 * ignorados e ficam só por compatibilidade. `dark` vem do tema.
 */
export interface Scene3DOptions {
  edges: boolean;
  shadows: boolean;
  dark: boolean;
  /** Elementos ocultos na vista 3D (Hide in View + temporário). */
  hidden?: ReadonlySet<Id>;
  /** Elementos que o modo Reveal mostra com borda azul. */
  revealed?: ReadonlySet<Id>;
  /** Tom por categoria da disciplina de trabalho (`visibilityOf`): oculto some e meio-tom fica atenuado e não seleciona. */
  toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
  /**
   * Apresentação da disciplina de trabalho por categoria (plano de UX de 2026-11-23): tom, clareamento e opacidade.
   * `halftone` continua fora do picking; `normal` com opacidade é desenhado translúcido e selecionável.
   */
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
  /**
   * Níveis cuja resolução ainda é a anterior à edição (a montagem os mantém na tela enquanto o novo não chega). Eles
   * entram na cena, mas **não** no cache de malha: a chave do nível vem do projeto atual, e a malha foi montada com
   * outro conteúdo — guardada, ela seria devolvida para sempre quando o nível correto chegasse (ver `montagem3dProgressiva`).
   */
  provisorios?: ReadonlySet<Id>;
  /**
   * Não monta linhas de aresta (nenhum estilo). Para quem só lê as malhas sólidas (a extração do render): as arestas por
   * ângulo custam a quinta parte da montagem de um nível e nunca chegam ao contrato de cena.
   */
  semArestas?: boolean;
}

/** Ângulo (graus) acima do qual uma aresta da malha é desenhada. */
const EDGE_ANGLE = 28;
/**
 * Margem (m) em X somada à caixa do datum no "Enquadrar": a bolha e o texto do nível ficam além da obra e não podem
 * sair da vista. Vale para os dois lados (o texto cresce para a esquerda da bolha).
 */
const MARGEM_ENQUADRAMENTO_NIVEIS = 6;
/** Fundo do tema, quando `view3d.background` é null. */
const BACKGROUND = { light: '#dfe7ee', dark: '#14171b' };
/** Distância da luz em raios do modelo: |(0,7; −0,5; 1,1)|, a posição do sol antes da vista 3D configurável. */
const SUN_DISTANCE = Math.hypot(0.7, 0.5, 1.1);
/** Cor das bordas do modo Reveal (elementos ocultos reexibidos como contorno, sem preenchimento). */
const REVEAL_COLOR = 0x2563eb;
/** Conjunto de visibilidade vazio (o caso padrão: nada oculto nem revelado). */
const NADA: ReadonlySet<Id> = new Set();

/** Direção unitária do sol, de alvo para luz: azimute em graus (0 = leste, anti-horário) e elevação acima do horizonte. */
export function sunDirection(azimuth: number, elevation: number): THREE.Vector3 {
  const a = (azimuth * Math.PI) / 180;
  const e = (elevation * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e));
}

/**
 * Vista efetiva com o tom e a apresentação das categorias: `hidden` desliga a categoria, `halftone` liga a atenuação do
 * material e a opacidade da apresentação é combinada com a transparência da vista (multiplicada, sem apagar a do usuário).
 * `normal` opaco não altera nada. A vista original não é modificada (o `overrides` só é copiado quando algo age).
 */
export function viewComTons(view: View3DSettings, toneCategories?: Partial<Record<GraphicsCategory, Tone>>, apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>): View3DSettings {
  let overrides: View3DSettings['overrides'] | null = null;
  const categorias = new Set<GraphicsCategory>([
    ...(Object.keys(toneCategories ?? {}) as GraphicsCategory[]),
    ...(Object.keys(apresentacoes ?? {}) as GraphicsCategory[]),
  ]);
  for (const cat of categorias) {
    const ap = apresentacoes?.[cat] ? apresentacaoDe(apresentacoes[cat]) : undefined;
    const tom = ap?.tone ?? toneCategories?.[cat];
    const opacidade = ap ? Math.min(1, Math.max(0, ap.opacidade ?? 1)) : 1;
    if (tom !== 'hidden' && tom !== 'halftone' && opacidade === 1) continue;
    overrides ??= { ...view.overrides };
    const atual = overrides[cat];
    let next = atual;
    if (tom === 'hidden') next = { ...next, visible: false };
    else if (tom === 'halftone') next = { ...next, halftone: true };
    if (opacidade < 1) next = { ...next, transparency: 1 - (1 - atual.transparency) * opacidade };
    overrides[cat] = next;
  }
  return overrides ? { ...view, overrides } : view;
}

/** Estilos de linhas: sempre mostram as arestas, com ou sem faces. */
const isLineStyle = (s: VisualStyle): boolean => s === 'hiddenLine' || s === 'wireframe';

/**
 * Projeto com os elementos aceitos. Só os construtores que leem `p.elements` por conta própria (genéricos e CAD) o
 * precisam: os demais recebem as listas resolvidas já filtradas por id (ver `montarNivel`).
 */
function projetoComElementos(p: Project, incluir: (id: Id) => boolean): Project {
  const elements: Project['elements'] = {};
  for (const [id, e] of Object.entries(p.elements)) if (incluir(id)) elements[id] = e;
  return { ...p, elements };
}

/** Projeto sem os componentes de placa (a camada `placas3d` desenha os deles). */
function semComponentesPlaca(p: Project): Project {
  const familias = p.componentFamilies;
  if (!Object.values(p.elements).some((e) => e.kind === 'component' && ehFamiliaPlacaParametrica(familias?.[e.familyId]))) return p;
  return projetoComElementos(p, (id) => {
    const e = p.elements[id];
    return !(e?.kind === 'component' && ehFamiliaPlacaParametrica(familias?.[e.familyId]));
  });
}

/** Estado de uma atualização: a vista 3D, o tema e as arestas e sombras efetivas desta vista. */
interface Frame3D {
  view: View3DSettings;
  dark: boolean;
  /** Arestas das malhas do modelo (paredes, pisos, lajes, telhados, escadas). Nas linhas, sempre. */
  edges: boolean;
  /** Sombras projetadas: só no estilo realista, com `view.shadows`. */
  shadows: boolean;
}

type Escadas = ReturnType<typeof resolveStairs>;
type Rampas = ReturnType<typeof resolveRamps>;

/**
 * Marca de cache dos guarda-corpos: um nível montado ANTES de o kernel carregar não tem a malha deles. Com a marca na chave, quando o
 * kernel fica pronto o nível deixa de casar com o cache e é remontado (nunca fica sem guarda-corpo até a cena mudar). Projeto sem
 * guarda-corpo não é afetado (marca fixa).
 */
const gcPronto = (p: Project): string => (ServicoGuardaCorpo.temGuardaCorpo(p) ? (servicoGuardaCorpo().pronto() ? 'gc1' : 'gc0') : '-');

/** Lote 3D das paredes cortina de um nível (ver `atualizarCortina`). */
interface EntradaCortina {
  readonly levelId: Id;
  readonly chave: string;
  readonly grupo: THREE.Group;
  readonly picks: PickSource[];
  readonly caixas: Map<Id, THREE.Box3>;
  readonly mats: string[];
  /** Desenhos do nível para o realce de seleção (sem a caixa de picking). */
  readonly realce: GrupoDeRealceCortina;
}

/** Marca de cache das cortinas: um nível montado antes de o kernel carregar só tem o eixo; com a marca k0/k1 ele é refeito quando o kernel chega. */
const kernelCortina = (p: Project): string => (temCortina(p) ? (servicoCortina().pronto() ? 'k1' : 'k0') : '-');

/** Lote 3D dos guarda-corpos de um nível (ver `atualizarGuardaCorpo`). */
/** Lote 3D das massas de um nível (ver `atualizarMassa`). */
interface EntradaMassa {
  readonly levelId: Id;
  /** Chave da geometria (massas do nível, assinaturas, ocultas, marca do kernel e da vista): muda, o lote é montado de novo. */
  readonly chaveGeo: string;
  /** Chave da cor e do material: muda, só os materiais são trocados (a geometria fica como está). */
  chaveCor: string;
  readonly grupo: THREE.Group;
  readonly picks: PickSource[];
  mats: string[];
  /** Malha do lote e a geometria dela (`null` na reserva sem kernel), e a massa de cada faixa (ordem dos materiais). */
  readonly mesh: THREE.Mesh | null;
  readonly geo: THREE.BufferGeometry | null;
  readonly ids: readonly Id[];
}

/** Marca de cache das massas: o kernel pronto ou não (`m1`/`m0`) faz a reserva virar malha quando ele chega. */
const kernelMassa = (): string => (servicoMassa().pronto() ? 'm1' : 'm0');

/** Cor da massa no projeto (`undefined` = padrão neutro). */
const corDaMassa = (p: Project, id: Id): string | undefined => {
  const e = p.elements[id];
  return e?.kind === 'mass' ? e.color : undefined;
};

interface EntradaGuardaCorpo {
  readonly levelId: Id;
  readonly chave: string;
  readonly grupo: THREE.Group;
  readonly picks: PickSource[];
  readonly mats: string[];
}

/** Terreno 3D (um grupo por terreno, com chave própria; ver `atualizarTerreno`). */
interface EntradaTerreno {
  readonly terrenoId: Id;
  readonly chave: string;
  readonly grupo: THREE.Group;
  readonly picks: PickSource[];
  readonly mats: string[];
}

/** Acima disto (índices de um terreno) as arestas do estilo de linhas não são desenhadas: a malha densa vira uma mancha preta. */
const ARESTAS_TERRENO_MAX_INDICES = 60_000;

/** Cena 3D do modelo: paredes e pisos por camada com material, esquadrias, luz e chão. */
export class ModelScene {
  readonly scene = new THREE.Scene();
  readonly orbit = new OrbitCamera();
  private model = new THREE.Group();
  /** Sobreposições de realce, fora do modelo: não entram nas malhas do modelo nem no picking por faixas. */
  private realces = new RealcesDaCena(this.scene);
  /** Sobreposições efêmeras de plugins (`view.overlay`): à parte, fora do modelo/picking/enquadramento/exportação. */
  private readonly sobreposicoesPlugin = new CamadaSobreposicoesPlugin();
  private fonteSobreposicoes: FonteSobreposicoesPlugin | null = null;
  /** Visualização nativa das armaduras: à parte, fora do modelo/picking/enquadramento/exportação. */
  private readonly armaduras = new CamadaArmaduras();
  private modoArmaduras: ModoArmaduras = 'off';
  /** Valores originais dos materiais de preenchimento do modelo enquanto o modo `sobrepor` os deixa translúcidos. */
  private materiaisTranslucidos = new Map<THREE.Material, { opacity: number; transparent: boolean; depthWrite: boolean }>();
  private translucidezArmadurasAtiva = false;
  /** Realce das paredes cortina: as instâncias e as arestas delas (nunca a caixa de picking; ver `realceCortina3d.ts`). */
  private realceCortina = new RealceDaCortina();
  /** Desenhos de realce dos níveis com cortina (na ordem de `cortinaNaCena`). */
  private grupoRealceCortina: GrupoDeRealceCortina[] = [];
  /** Realce do subelemento de cortina (Tab ou clique, ADR 0056 fase 2): traços sobre o modelo. */
  private realceSub = new RealceSubelementoCortina();
  /** Setas da direção da armadura das lajes selecionadas (planta e 3D seguem o mesmo dado). */
  private setasDirecao = new SetasDirecaoLaje3d(this.scene);
  private conjuntoDaSelecao: { ref: readonly Id[]; ids: Set<Id> } | null = null;
  /** Malhas só de picking no wireframe (fora do modelo; ver `buildPickLayer`). */
  private pickLayer = new THREE.Object3D();
  /** Linhas de nível e rótulos: um grupo só, fora dos níveis (o picking lê `userData.levelId` de cada peça). */
  private niveis3d = new THREE.Group();
  /** Eixos X/Y/Z da origem (só na tela de edição; fora do modelo, do picking e do enquadramento). Desligados por padrão. */
  readonly eixosOrigem = new EixosDaOrigem3d();
  /** Grupo devolvido por `buildLevels` (o que `disposeLevels` libera); null quando a vista esconde os níveis. */
  private niveis: THREE.Group | null = null;
  /** Nível selecionado no 3D (o plano azul do datum); preservado quando o projeto é remontado. */
  private selectedLevel: Id | null = null;
  /** Assinatura do datum montado (ver `assinaturaDosNiveis`): igual = o datum continua válido, não refaz nada. */
  private niveisAssinatura: string | null = null;
  /** Caixa do "Enquadrar": modelo + datum dos níveis (com a margem do texto/bolha em X). */
  private caixaEnquadramento = new THREE.Box3();
  /**
   * Prepara a seleção 3D em fatias (ver `prepararPicking`): o primeiro raio sobre o modelo não paga a construção das
   * estruturas de picking. Chamada repetida até `feitas === total`; cada chamada gasta no máximo ~`orcamentoMs`.
   */
  prepararSelecao(orcamentoMs: number): { feitas: number; total: number } {
    return prepararPicking(this.model, orcamentoMs);
  }

  /** Peças de picking do nível que se monta agora (no wireframe a malha não entra na cena: vai para cá). */
  private picks: PickSource[] = [];
  private caixaUnitaria = criarCaixaUnitaria();
  /** Paredes retas e esquadrias como caixas instanciadas (padrão); falso: tudo como geometria, o caminho de referência. */
  private readonly instanciar: boolean;
  /** Lotes globais por categoria/material, divididos em faixas verticais de níveis (culling por frustum, Fase 2.3). */
  private lotes: LotesPorFaixa;
  /** Faixas que podem projetar sombra (o orçamento liga/desliga `castShadow` por faixa). */
  private faixasDeSombra: FaixaDeSombra[] = [];
  /** Direção do sol no mundo (do alvo para a luz), guardada para o enquadramento da câmera do sol. */
  private direcaoSol = new THREE.Vector3(0, 0, 1);
  /** Teto de triângulos do passe de sombra (ver `sombras3d.ts`). */
  readonly sombraMaxTriangulos: number;
  /** Projeto da atualização corrente (o gestor resolve os materiais por id). */
  private projeto: Project | null = null;
  /** Elementos ocultos (Hide in View + temporário) e revelados (Reveal) da atualização corrente. */
  private ocultos: ReadonlySet<Id> = NADA;
  private revelados: ReadonlySet<Id> = NADA;
  /** Categorias em meio-tom nesta atualização: desenhadas, mas fora do picking (modelo e camada de picking). */
  private halftoneCats: ReadonlySet<GraphicsCategory> = new Set();
  /** Projeto sem os elementos ocultos: genéricos e CAD não têm construtor por id (ver `montarNivel`). */
  private semOcultos: Project | null = null;
  /** Projeto só com os elementos revelados: os genéricos do Reveal saem daqui (idem). */
  private soRevelados: Project | null = null;
  /** Materiais por chave (ver `Materiais3D`). */
  private mats = new Materiais3D();
  /** Texturas por imagem dos materiais (provedor do app). Trocar ou mudar a versão dele refaz os níveis na próxima atualização. */
  set texturas(p: TexturasProvedor3D | null) {
    this.mats.texturas = p;
    this.vegetacao.texturas = p;
  }
  get texturas(): TexturasProvedor3D | null { return this.mats.texturas; }
  set texturasProgressivas(v: boolean) { this.mats.texturasProgressivas = v; }
  get texturasProgressivas(): boolean { return this.mats.texturasProgressivas; }
  get temTexturasPendentes(): boolean { return this.mats.temTexturasPendentes; }
  avancarTexturas(maxPorQuadro = 2, renderer?: { initTexture?: (tex: THREE.Texture) => void }): boolean {
    return this.mats.avancarTexturas(maxPorQuadro, renderer);
  }
  acordarTexturas(): boolean {
    return this.mats.acordarTexturas();
  }
  /** Móveis importados: instâncias compartilhando geometria, versão leve em fatias (ver `furnitureCena.ts`). */
  readonly moveis = new MoveisDaCena(() => this.recarregarMoveis());
  /** Placas de sinalização: camada própria com geometria compartilhada por parâmetros (ver `placas3d.ts`). */
  private readonly placas = new PlacasDaCena();
  /** Piso antiderrapante: película verde própria, com malha por elemento reaproveitada (ver `pisoAntiderrapante3d.ts`). */
  readonly pisoAntiderrapante = new PisoAntiderrapante3d();
  /** Última atualização (a cena se refaz sozinha quando uma versão leve de móvel fica pronta). */
  private ultimaAtualizacao: { p: Project; levels: ResolvedLevel[]; opt: Scene3DOptions } | null = null;
  /** Plano de LOD simples dos componentes por nível (câmera, repetição e seleção) e sua assinatura na chave do cache. */
  /** Callback opcional da vista para adiar revisão de LOD enquanto a câmera se move. */
  cameraEmMovimento: (() => boolean) | null = null;
  private lodPlanos = new Map<Id, PlanoLodNivel>();
  private lodAssinatura = '';
  private selecionadosLod: ReadonlySet<Id> = NADA;
  private lodTimer: ReturnType<typeof setTimeout> | null = null;
  private lodDistancia = 14;
  private lodCameraAtiva = false;
  /** Níveis que a cena mostra agora, e o cache de malhas por nível (ver `update`). */
  private cenaNiveis: EntradaNivel[] = [];
  /** Malhas montadas com resolução provisória: levam a chave do projeto atual, mas não valem para ela. */
  private readonly entradasProvisorias = new WeakSet<EntradaNivel>();
  /** Lote 3D dos guarda-corpos, um grupo por nível, com chave própria (fora das entradas de nível e do cache por nível). */
  private guardaCorpoNaCena: EntradaGuardaCorpo[] = [];
  /** Lote 3D das paredes cortina (instâncias do kernel), um grupo por nível, com chave própria por hash das cortinas. */
  private cortinaNaCena: EntradaCortina[] = [];
  /** Terrenos (malha do kernel, categoria `site`), um grupo por terreno: editar um terreno só refaz o grupo dele. */
  private terrenoNaCena: EntradaTerreno[] = [];
  /** Linhas de divisa dos lotes (categoria `lot`), finas e acompanhando a superfície do terreno; fora do render. */
  private readonly lote3d = new THREE.Group();
  /** Fonte da malha do terreno (o serviço do kernel; os testes trocam). */
  fonteTerreno: FonteTerreno = fonteDoServicoTerreno;
  /** Lote 3D das massas, um grupo por nível, com chave de geometria e chave de cor próprias; o cache de peças por massa fica em `massas`. */
  private massaNaCena: EntradaMassa[] = [];
  /** Vegetação instanciada (0.3.0): plantas, espalhamentos e trepadeiras, com assinatura própria. */
  private readonly vegetacao = new Vegetacao3d();
  private readonly massas = new CacheDeMassas3d();
  private cache: CacheMalhas;
  private sequencia = 0;
  private frame: Frame3D = { view: view3dOf({}), dark: false, edges: false, shadows: false };
  private sun = new THREE.DirectionalLight(0xffffff, 2.1);
  private ground: THREE.Mesh;
  private grid: THREE.GridHelper;
  private boxCache = new THREE.Box3();
  /** Reuso do tamanho da tela no gancho de quadro (evita alocar por quadro). */
  private readonly tamanhoTela = new THREE.Vector2();
  /** Sombra sob demanda + orçamento e enquadramento do passe de sombra (ver `sombras3d.ts`). */
  readonly sombras = new SombrasDaCena();
  /** Sombra sob demanda (atalho do app: `sombra.aplicar(renderer)` antes de desenhar). */
  get sombra(): SombrasDaCena['sobDemanda'] {
    return this.sombras.sobDemanda;
  }

  /** Junção sobre os níveis que tocam a faixa de cada nível (`projetoDaJuncao`), como a planta. Falso: projeto inteiro (referência). */
  private readonly reduzirJuncao: boolean;
  /** Pula montagem da vegetação instanciada (ex.: vista vetorial de linhas ocultas em prancha). */
  private readonly semVegetacao: boolean;
  /** Modo headless para exportação vetorial: pula pickLayer, datum de níveis, faixas de sombra e boxCache completo. */
  private readonly somenteVetores: boolean;

  /**
   * `tetoMalhasBytes`: teto do cache de malhas por nível (padrão `TETO_MALHAS_BYTES`). `reduzirJuncao` (padrão verdadeiro):
   * a junção de cada nível usa o conjunto reduzido da planta; falso usa o projeto inteiro (referência para testes).
   * `instanciar` (padrão verdadeiro): paredes retas e esquadrias viram caixas instanciadas; falso mantém a geometria de sempre.
   * `faixas`: níveis por faixa vertical (culling por frustum) e o teto de faixas; `sombraMaxTriangulos`: orçamento do passe
   * de sombra.
   */
  constructor(
    opcoes: {
      tetoMalhasBytes?: number;
      reduzirJuncao?: boolean;
      instanciar?: boolean;
      semVegetacao?: boolean;
      somenteVetores?: boolean;
      niveisPorFaixa?: number;
      faixasMax?: number;
      sombraMaxTriangulos?: number;
      /** Móveis importados: qualidade padrão, meta da versão leve, modo síncrono (render offscreen). */
      moveis?: OpcoesMoveis;
    } = {},
  ) {
    this.cache = new CacheMalhas(opcoes.tetoMalhasBytes);
    if (opcoes.moveis) this.moveis.opcoes = opcoes.moveis;
    this.reduzirJuncao = opcoes.reduzirJuncao ?? true;
    this.instanciar = opcoes.instanciar ?? true;
    this.semVegetacao = opcoes.semVegetacao ?? false;
    this.somenteVetores = opcoes.somenteVetores ?? false;
    this.sombraMaxTriangulos = opcoes.sombraMaxTriangulos ?? SOMBRA_MAX_TRIANGULOS;
    this.lotes = new LotesPorFaixa({
      caixaUnitaria: this.caixaUnitaria,
      material: (categoria, materialId, extras) => {
        if (extras) return this.mats.face(extras, categoria);
        const resolvido = (id: Id): Material | undefined => {
          const mapa = lerMapeamento(id);
          const baseId = mapa === null ? id : mapa.base;
          const base = materialDaCena(this.projeto?.materials, baseId) ?? MATERIAIS_DE_COMPONENTE[baseId] ?? materialDoCatalogoUnico(baseId) ?? materialDoCatalogoUnico(id);
          return mapa !== null && base !== undefined ? materialComMapeamento(base, mapa.mapeamento, id) : base;
        };
        // Variante de veio (`<material>~veio<t|x><n>`): o mesmo material com a textura deslocada ou girada (peças repetidas, travessas).
        const veio = lerVeio(materialId);
        const base = veio === null ? undefined : resolvido(veio.base);
        if (veio !== null && base !== undefined) return this.mats.face(materialComVeio(base, veio.tipo, veio.variante, materialId), categoria);
        return this.mats.face(resolvido(materialId), categoria);
      },
      materialArestas: () => this.mats.edge(),
      niveisPorFaixa: opcoes.niveisPorFaixa,
      faixasMax: opcoes.faixasMax,
    });
    // O zoom da órbita não atravessa as paredes do modelo (a cena fornece a primeira superfície sobre o eixo de visão).
    // Cache curto + corte pela distância à caixa do modelo evitam raycast completo em cada passo da roda do mouse.
    let cacheObs: { t: number; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; d: number | null } | null = null;
    this.orbit.obstacle = (origin, dir) => {
      if (this.boxCache.isEmpty()) return null;
      const distCaixa = this.boxCache.distanceToPoint(origin);
      if (distCaixa > Math.max(4, this.orbit.distance * 0.5)) return null;
      const agora = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (
        cacheObs &&
        agora - cacheObs.t < 250 &&
        Math.hypot(origin.x - cacheObs.ox, origin.y - cacheObs.oy, origin.z - cacheObs.oz) < 0.5 &&
        Math.hypot(dir.x - cacheObs.dx, dir.y - cacheObs.dy, dir.z - cacheObs.dz) < 0.05
      ) {
        return cacheObs.d;
      }
      const d = firstSurfaceDistance(this.model, origin, dir);
      cacheObs = { t: agora, ox: origin.x, oy: origin.y, oz: origin.z, dx: dir.x, dy: dir.y, dz: dir.z, d };
      return d;
    };
    this.scene.add(this.model);
    this.lote3d.userData = { lotes: true };
    this.model.add(this.lote3d);
    this.scene.add(this.pickLayer);
    this.niveis3d.userData = { levels: true, naoCapturar: true };
    this.scene.add(this.niveis3d);
    this.scene.add(this.eixosOrigem.group);
    // Camadas de edição nunca saem na captura 3D (ver `ocultarAjudasDaCaptura3D`): datum, picking e realces.
    for (const camada of [this.pickLayer, this.realces.camada, this.realceCortina.camada, this.realceSub.camada, this.setasDirecao.camada]) {
      camada.userData = { ...camada.userData, naoCapturar: true };
    }
    this.scene.add(this.realces.camada);
    this.scene.add(this.realceCortina.camada);
    this.scene.add(this.realceSub.camada);
    this.scene.add(this.setasDirecao.camada);
    this.scene.add(this.sobreposicoesPlugin.grupo);
    this.scene.add(this.armaduras.grupo);
    // Gancho de quadro do three (antes da lista de desenho e antes do passe de sombra): é onde o orçamento de sombra e o
    // enquadramento do sol acontecem, com a câmera do quadro. Sem ele, a vista teria de chamar a cena a cada rAF.
    this.scene.onBeforeRender = (renderer, _cena, camera) => this.antesDeDesenhar(renderer as unknown as RendererDeQuadro, camera);
    const hemi = new THREE.HemisphereLight(0xf4f7fb, 0xb9b2a4, 1.25);
    hemi.position.set(0, 0, 1);
    this.scene.add(hemi);
    this.sun.position.set(14, -10, 22);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    // O viés é recalculado pelo tamanho do texel a cada enquadramento (`viesDaSombra`); estes valem até o primeiro.
    this.sun.shadow.bias = -0.00025;
    this.sun.shadow.normalBias = 0.004;
    this.sun.shadow.intensity = SOMBRA_INTENSIDADE;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    // Chão só com sombra: sem cor, o que está abaixo do nível 0 fica visível; a grade continua.
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.ShadowMaterial({ color: 0x000000, opacity: SOMBRA_OPACIDADE_CHAO, transparent: true, depthWrite: false }),
    );
    this.ground.position.z = -0.03;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.grid = new THREE.GridHelper(100, 100, 0xb9b3a6, 0xcfcabd);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = -0.02;
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.45;
    this.scene.add(this.grid);
  }

  /**
   * Desenha uma peça: a malha, quando o estilo tem faces, e as arestas, quando `edges`. A malha leva `userData.kind`
   * (categoria) e `userData.ranges` (faixas dos elementos, decisão 0016), que é o que o picking lê. No wireframe não há
   * faces na cena (decisão 0015): a geometria vai para a lista de picking, montada à parte no fim (`buildPickLayer`).
   */
  private draw(parent: THREE.Object3D, geo: THREE.BufferGeometry, m: Material | undefined, cat: GraphicsCategory, edges: boolean, ranges: ElementRange[]): void {
    // Meio-tom não seleciona: as faixas ficam vazias (sem BVH, sem ID por GPU e sem realce), mas a malha continua.
    const faixas = this.halftoneCats.has(cat) ? [] : ranges;
    if (this.frame.view.style !== 'wireframe') {
      const mesh = new THREE.Mesh(geo, this.mats.face(m, cat));
      mesh.castShadow = this.frame.shadows;
      mesh.receiveShadow = this.frame.shadows;
      // `materialId`: o exportador de cena (render nativo) agrupa os triângulos por material, como nas malhas dos lotes.
      mesh.userData = { kind: cat, ranges: faixas, ...(m ? { materialId: m.id } : {}) };
      parent.add(mesh);
    } else this.picks.push({ geo, owner: parent, kind: cat, ranges: faixas, ...(m ? { materialId: m.id } : {}) });
    if (edges) parent.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, EDGE_ANGLE), this.mats.edge()));
  }

  /**
   * Malhas só de picking no wireframe: sem cor nem profundidade (não aparecem), na transformação do grupo de origem. Fora do
   * modelo (`pickLayer`), para o modelo continuar sem malhas nesse estilo. As peças vêm dos níveis da cena.
   */
  private buildPickLayer(): void {
    // Meio-tom desenha, mas não entra na camada de picking (nem no BVH nem no ID por GPU).
    const fontes = [...this.cenaNiveis.flatMap((e) => e.picks), ...this.guardaCorpoNaCena.flatMap((g) => g.picks), ...this.cortinaNaCena.flatMap((g) => g.picks), ...this.massaNaCena.flatMap((g) => g.picks), ...this.terrenoNaCena.flatMap((g) => g.picks), ...this.placas.picks].filter((s) => !this.halftoneCats.has(s.kind));
    if (!fontes.length) return;
    this.model.updateMatrixWorld(true);
    const pick = this.mats.cached('pick', () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    for (const s of fontes) {
      const mesh = new THREE.Mesh(s.geo, pick);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(s.owner.matrixWorld);
      mesh.userData = { kind: s.kind, ranges: s.ranges, semRealce: s.semRealce === true, ...(s.materialId ? { materialId: s.materialId } : {}) };
      this.pickLayer.add(mesh);
    }
  }

  /**
   * Zera as faixas de elemento das malhas de categorias em meio-tom dentro do grupo. A malha (caixa instanciada de
   * picking, massa ou peça desenhada) continua na cena, mas sem id: o BVH, o ID por GPU, a seleção por caixa e o realce
   * não a alcançam. É o "meio-tom não seleciona no 3D" sem tirar o desenho.
   */
  private limparFaixasDeMeioTom(grupo: THREE.Object3D): void {
    if (!this.halftoneCats.size) return;
    grupo.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const d = m.userData as { kind?: GraphicsCategory; ranges?: ElementRange[] };
      if (d.ranges && d.kind && this.halftoneCats.has(d.kind)) d.ranges = [];
    });
  }

  /** Tira da cena o modelo e as malhas de picking. Não libera nada: as geometrias são dos níveis (ver `update`). */
  private detach(): void {
    this.model.clear();
    this.model.add(this.placas.grupo);
    this.model.add(this.pisoAntiderrapante.grupo);
    this.pickLayer.clear();
  }

  /**
   * Realce na vista 3D (decisão 0016 §4): a seleção (preenchimento 0,35, arestas firmes) e o elemento sob o cursor
   * (0,15, se não for da seleção). Só refaz a sobreposição que mudou; a malha do modelo não é reconstruída.
   * `aviso` (decisão 0044) é a parede em conflito, em amarelo, por cima dos dois.
   */
  highlight(selection: readonly Id[], hover: Id | null, aviso: readonly Id[] = []): void {
    if (selection !== undefined) {
      const antes = this.selecionadosLod;
      if (selection.length !== antes.size || selection.some((id) => !antes.has(id))) {
        this.selecionadosLod = new Set(selection);
        this.agendarRevisaoLod();
      }
    }
    const color = this.frame.dark ? DARK.select : LIGHT.select;
    const hovIds = hover && !this.naSelecao(selection, hover) ? [hover] : [];
    const sel = { color, fill: 0.35, edges: 1 };
    const hovEstilo = { color, fill: 0.15, edges: 0.6 };
    const avisoEstilo = { color: AVISO, fill: 0.4, edges: 1 };
    this.realces.definir('sel', selection, sel);
    this.realces.definir('hov', hovIds, hovEstilo);
    this.realces.definir('aviso', aviso, avisoEstilo);
    // Cortina: o mesmo realce, nas instâncias da própria cortina (a caixa de picking não entra).
    this.realceCortina.definir('sel', selection, sel);
    this.realceCortina.definir('hov', hovIds, hovEstilo);
    this.realceCortina.definir('aviso', aviso, avisoEstilo);
    this.setasDirecao.atualizar(this.projeto, selection, color, this.ocultos);
  }

  /** Realce do subelemento da parede cortina selecionada (linha, segmento ou célula; `null` tira). ADR 0056, fase 2. */
  highlightSubelemento(p: Project, sub: SubelementoCortina | null): void {
    this.realceSub.definir(p, sub, this.frame.dark ? DARK.select : LIGHT.select, this.grupoRealceCortina);
  }

  /**
   * Sobreposições efêmeras de plugins (`view.overlay`, docs/plugins/11): colora elementos/faces e desenha
   * malhas/linhas/pontos numa camada própria, fora do modelo (não altera materiais nem o projeto, não entra no
   * picking, no enquadramento nem em `exportarVetores`). `null`/vazio limpa a camada.
   */
  setPluginOverlays(fonte: FonteSobreposicoesPlugin | null | undefined): void {
    this.fonteSobreposicoes = fonte ?? null;
    this.sobreposicoesPlugin.atualizar(this.fonteSobreposicoes, this.projeto, this.scene, { forcar: true });
  }

  /** Limpa a camada de sobreposições de plugins. */
  clearPluginOverlays(): void {
    this.fonteSobreposicoes = null;
    this.sobreposicoesPlugin.limpar();
  }

  /**
   * Visualização nativa das armaduras (fora do modelo, do picking, do enquadramento e da exportação). `dados` vem de
   * `coletarArmadurasDoProjeto`; `modo` é `off`, `sobrepor` (barras por cima do modelo) ou `isolar` (modelo oculto só
   * durante o render — ver `renderizarComArmaduras`). `null`/`off` limpa a camada.
   */
  setArmaduras(dados: DadosArmadurasProjeto | null | undefined, modo: ModoArmaduras = dados ? 'sobrepor' : 'off'): void {
    const novoModo = modo === 'off' || !dados ? 'off' : modo;
    if (novoModo !== this.modoArmaduras) {
      // Entrar/sair do isolamento oculto o modelo num quadro: o mapa de sombra precisa ser refeito ao voltar.
      this.modoArmaduras = novoModo;
      this.sombras.marcar();
    }
    this.armaduras.atualizar(this.modoArmaduras === 'off' ? null : dados, { modo: this.modoArmaduras });
    this.definirTranslucidezDoModelo(this.modoArmaduras === 'sobrepor' && this.armaduras.quantidadeObjetos > 0);
  }

  /** Limpa a camada de armaduras e volta ao modo desligado. */
  clearArmaduras(): void {
    if (this.modoArmaduras !== 'off') this.sombras.marcar();
    this.modoArmaduras = 'off';
    this.armaduras.limpar();
    this.definirTranslucidezDoModelo(false);
  }

  /**
   * No modo `sobrepor`, mantém o estilo padrão do modelo (cores, iluminação e arestas) mas deixa os preenchimentos das
   * malhas quase transparentes (`OPACIDADE_MODELO_ARMADURAS`) para ver as barras dentro do concreto. Guarda os valores
   * originais de cada material e restaura exatamente ao sair (`off`/`isolar`/`dispose`). Materiais novos criados por
   * uma remontagem enquanto ativo entram no mapa na próxima chamada; materiais já ajustados não são alterados de novo.
   */
  private definirTranslucidezDoModelo(ativo: boolean): void {
    if (!ativo) {
      if (this.materiaisTranslucidos.size === 0) {
        this.translucidezArmadurasAtiva = false;
        return;
      }
      for (const [mat, orig] of this.materiaisTranslucidos) {
        mat.opacity = orig.opacity;
        mat.transparent = orig.transparent;
        mat.depthWrite = orig.depthWrite;
        mat.needsUpdate = true;
      }
      this.materiaisTranslucidos.clear();
      this.translucidezArmadurasAtiva = false;
      return;
    }
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
      const material = mesh.material;
      const lista = Array.isArray(material) ? material : [material];
      for (const m of lista) {
        if (!m || this.materiaisTranslucidos.has(m)) continue;
        const anyM = m as THREE.Material & { opacity?: number; colorWrite?: boolean };
        if (anyM.colorWrite === false || typeof anyM.opacity !== 'number') continue;
        const eMalha =
          (m as THREE.MeshStandardMaterial).isMeshStandardMaterial === true ||
          (m as THREE.MeshLambertMaterial).isMeshLambertMaterial === true ||
          (m as THREE.MeshBasicMaterial).isMeshBasicMaterial === true ||
          (m as THREE.MeshPhongMaterial).isMeshPhongMaterial === true ||
          (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial === true ||
          (m as { isMeshToonMaterial?: boolean }).isMeshToonMaterial === true ||
          (m as { isMeshNormalMaterial?: boolean }).isMeshNormalMaterial === true ||
          (m as { isMeshMatcapMaterial?: boolean }).isMeshMatcapMaterial === true;
        if (!eMalha) continue;
        this.materiaisTranslucidos.set(m, { opacity: anyM.opacity, transparent: m.transparent, depthWrite: m.depthWrite });
        anyM.opacity = Math.min(anyM.opacity, OPACIDADE_MODELO_ARMADURAS);
        m.transparent = true;
        m.depthWrite = false;
        m.needsUpdate = true;
      }
    });
    this.translucidezArmadurasAtiva = true;
  }

  /** Camada nativa de armaduras (diagnóstico/teste: objetos, barras, segmentos, papéis, truncamento). */
  get camadaArmaduras(): CamadaArmaduras {
    return this.armaduras;
  }

  get modoArmadurasAtual(): ModoArmaduras {
    return this.modoArmaduras;
  }

  /**
   * Executa o desenho do quadro respeitando o modo `isolar`: oculta temporariamente o modelo e os auxiliares (datumes,
   * grade, realces, chão, sobreposições de plugins) só durante o render e restaura a visibilidade exata anterior ao
   * final. Nada no modelo, no projeto, no picking, no `bounds()` ou no `exportarVetores()` é alterado de forma
   * permanente; em `sobrepor`/`off` é só `render()`.
   */
  renderizarComArmaduras(render: () => void): void {
    if (this.modoArmaduras !== 'isolar' || this.armaduras.quantidadeObjetos === 0) {
      render();
      return;
    }
    const alvos: THREE.Object3D[] = [
      this.model,
      this.niveis3d,
      this.realces.camada,
      this.realceCortina.camada,
      this.realceSub.camada,
      this.setasDirecao.camada,
      this.eixosOrigem.group,
      this.ground,
      this.grid,
      this.sobreposicoesPlugin.grupo,
      this.pickLayer,
    ];
    const antes = alvos.map((o) => o.visible);
    try {
      for (const o of alvos) o.visible = false;
      render();
    } finally {
      for (let i = 0; i < alvos.length; i++) alvos[i]!.visible = antes[i]!;
    }
  }

  /** Camada de sobreposições de plugins (diagnóstico/teste: contagem de objetos, face ignorada, truncamento). */
  get camadaSobreposicoes(): CamadaSobreposicoesPlugin {
    return this.sobreposicoesPlugin;
  }

  /** `selection` tem `id`? Com seleção grande o conjunto é montado uma vez por referência do array, não a cada quadro. */
  private naSelecao(selection: readonly Id[], id: Id): boolean {
    if (selection.length <= 8) return selection.includes(id);
    if (this.conjuntoDaSelecao?.ref !== selection) this.conjuntoDaSelecao = { ref: selection, ids: new Set(selection) };
    return this.conjuntoDaSelecao.ids.has(id);
  }

  /**
   * Câmera da decisão de LOD (posição no mundo, campo de visão vertical e altura da tela em px). Sem uma câmera de
   * verdade configurada (cena headless/exportação), é `null` e o LOD simples fica desligado — a câmera orbital padrão
   * não pode transformar uma luminária pequena de exportação em proxy.
   */
  private cameraLod() {
    if (!this.orbit.configurada) return null;
    const cam = this.orbit.camera as THREE.PerspectiveCamera;
    const fov = typeof cam.fov === 'number' && cam.fov > 0 ? cam.fov : 38;
    const p = cam.position;
    return { x: p.x, y: p.y, z: p.z, fovGraus: fov, alturaTelaPx: this.tamanhoTela.y > 0 ? this.tamanhoTela.y : 800 };
  }

  /** Recalcula os planos de LOD de todos os níveis dados e a assinatura que entra na chave do cache. */
  private recalcularPlanosLod(p: Project, levels: readonly ResolvedLevel[]): void {
    const camera = this.cameraLod();
    this.lodCameraAtiva = camera !== null;
    const planos = new Map<Id, PlanoLodNivel>();
    const assinaturas: string[] = [];
    for (const lv of levels) {
      const plano = camera
        ? planejarLodDoNivel(p, lv.levelId, { camera, selecionados: this.selecionadosLod, ocultos: this.ocultos })
        : planejarLodDoNivel(p, lv.levelId);
      planos.set(lv.levelId, plano);
      assinaturas.push(`${lv.levelId}=${plano.assinatura}`);
    }
    this.lodPlanos = planos;
    this.lodAssinatura = assinaturas.join('|');
  }

  /** Assinatura dos planos de LOD para a câmera/seleção atuais, sem alterar os planos em uso. */
  private assinaturaDosPlanosLod(p: Project, levels: readonly ResolvedLevel[]): string {
    const camera = this.cameraLod();
    return levels
      .map((lv) => {
        const plano = camera
          ? planejarLodDoNivel(p, lv.levelId, { camera, selecionados: this.selecionadosLod, ocultos: this.ocultos })
          : planejarLodDoNivel(p, lv.levelId);
        return `${lv.levelId}=${plano.assinatura}`;
      })
      .join('|');
  }

  /** Depois que a câmera para (zoom/órbita) ou a seleção muda, refaz os níveis só se o plano de LOD mudou de verdade. */
  private agendarRevisaoLod(atrasoMs = 400): void {
    if (this.lodTimer) clearTimeout(this.lodTimer);
    this.lodTimer = setTimeout(() => {
      this.lodTimer = null;
      if (this.cameraEmMovimento?.()) {
        this.agendarRevisaoLod(250);
        return;
      }
      const u = this.ultimaAtualizacao;
      if (!u) return;
      this.lodDistancia = this.orbit.distance;
      if (this.assinaturaDosPlanosLod(u.p, u.levels) === this.lodAssinatura) return;
      this.update(u.p, u.levels, u.opt);
    }, atrasoMs);
  }

  /**
   * Atualiza a cena. Cada nível tem a malha montada com a chave do seu conteúdo (ver `chaveNivel3d.ts`): nível com a mesma
   * chave é reaproveitado; o que mudou (o nível editado e os vizinhos por cota, pois a chave deles entra na dele) é montado
   * de novo. O cache guarda as malhas até o teto de bytes (LRU, `cacheMalhas3d.ts`); o que sai da cena e não está no
   * cache é liberado.
   */
  update(p: Project, levels: ResolvedLevel[], opt: Scene3DOptions): void {
    const view = view3dOf(p);
    // Tom por categoria (adendo 3, decisão 4): `hidden` desliga a categoria e `halftone` atenua o material. A vista
    // efetiva é a que a cena usa em tudo (frame, materiais, `shown()`); o tom e a apresentação também entram na chave do nível.
    const viewEfetiva = viewComTons(view, opt.toneCategories, opt.apresentacoes);
    const halftoneCats = new Set<GraphicsCategory>();
    for (const [cat, tom] of Object.entries(opt.toneCategories ?? {}) as Array<[GraphicsCategory, Tone | undefined]>) {
      if (tom === 'halftone' && !opt.apresentacoes?.[cat]) halftoneCats.add(cat);
    }
    for (const [cat, ap] of Object.entries(opt.apresentacoes ?? {}) as Array<[GraphicsCategory, Apresentacao | undefined]>) if (ap && apresentacaoDe(ap).tone === 'halftone') halftoneCats.add(cat);
    this.halftoneCats = halftoneCats;
    this.frame = {
      view: viewEfetiva,
      dark: opt.dark,
      edges: opt.semArestas !== true && (isLineStyle(viewEfetiva.style) || viewEfetiva.edges),
      shadows: viewEfetiva.style === 'realistic' && viewEfetiva.shadows,
    };
    this.mats.marco = { view: viewEfetiva, dark: opt.dark, apresentacoes: opt.apresentacoes };
    this.mats.used = new Set();
    this.moveis.inicio();
    this.ultimaAtualizacao = { p, levels, opt };
    this.sombra.marcar();
    // O realce guarda cópias dos triângulos: com o modelo refeito, refaz-se (a seleção e o cursor são lidos de novo).
    this.realces.soltarTodos();
    // Hide in View/Reveal: guardados para `montarNivel` (o filtro por id acontece antes dos builders) e na chave do nível.
    this.ocultos = opt.hidden ?? NADA;
    this.revelados = opt.revealed ?? NADA;
    this.semOcultos = this.ocultos.size ? projetoComElementos(p, (id) => !this.ocultos.has(id)) : p;
    this.soRevelados = this.revelados.size ? projetoComElementos(p, (id) => this.revelados.has(id) && !this.ocultos.has(id)) : p;
    this.recalcularPlanosLod(p, levels);
    this.lodDistancia = this.orbit.distance;
    const chaves = chavesDeNivel(
      p,
      JSON.stringify([
        this.frame.edges,
        estiloExigeReconstrucao3d(view.style),
        // Decisão do projeto sobre as arestas dos genéricos: mudá-la refaz todos os níveis (senão um nível cacheado manteria as arestas).
        genericosAcimaDoOrcamento(p.elements),
        // Com `instanciar: true`, `LotesPorFaixa` reaplica materiais em todo `update()` via `aplicarMaterial`, sem reconstruir geometria ao chegarem texturas.
        this.instanciar ? 0 : (this.texturas?.versaoArquitetura ?? this.versaoTexturas()),
        // Só categorias efetivamente ocultas (`hidden`) mudam a geometria; meio-tom/opacidade/clareamento atualizam materiais in-place.
        assinaturaOcultasDeAparencia(opt.toneCategories, opt.apresentacoes),
      ]),
      // A visibilidade entra só na chave do nível que contém o elemento (e na dos vizinhos): ocultar uma parede não remonta o resto.
      { ocultos: this.ocultos, revelados: this.revelados },
      // Guarda-corpo e massa têm lote e chave próprios (`atualizarGuardaCorpo`, `atualizarMassa`): mudar um não remonta o outro.
      { semGuardaCorpo: true, semMassa: true },
    );
    // Cada nível recebe só o próprio plano de LOD (evita invalidar todos os níveis quando um novo entra na montagem progressiva).
    for (const [id, plano] of this.lodPlanos) {
      const k = chaves.get(id);
      if (k !== undefined && plano.assinatura) chaves.set(id, `${k}|lod:${plano.assinatura}`);
    }
    this.moveis.chaves(p, chaves, this.ocultos);
    const antes = this.cenaNiveis;
    // Níveis ainda vivos na cena podem ter sido expulsos do LRU do cache acima de 128 MB: reaproveitar sem remontar.
    const emCena = new Map(antes.map((e) => [e.levelId, e] as const));
    const atuais: EntradaNivel[] = [];
    const sobras: EntradaNivel[] = [];
    let escadas: Escadas | null = null;
    let rampas: Rampas | null = null;
    for (const lv of levels) {
      const chave = chaves.get(lv.levelId) ?? `sem-chave:${++this.sequencia}`;
      // Nível provisório (resolução da versão anterior): a chave é do projeto atual, então a malha dele NÃO pode ir
      // para o cache — quando o nível correto chegar, a chave seria a mesma e o cache devolveria esta malha.
      const provisorio = opt.provisorios?.has(lv.levelId) === true;
      const emUso = emCena.get(lv.levelId);
      const reuso = provisorio ? undefined : emUso && emUso.chave === chave && !this.entradasProvisorias.has(emUso) ? emUso : this.cache.buscar(lv.levelId, chave);
      if (reuso) {
        for (const k of reuso.mats) this.mats.used.add(k);
        atuais.push(reuso);
        continue;
      }
      escadas ??= resolveStairs(p);
      rampas ??= resolveRamps(p);
      const nova = this.montarNivel(p, lv, chave, escadas, rampas);
      if (provisorio) {
        this.entradasProvisorias.add(nova);
      } else {
        const velha = this.cache.guardar(nova);
        if (velha) sobras.push(velha);
      }
      atuais.push(nova);
    }
    const expulsas = this.cache.enforcar();
    this.projeto = p;
    this.detach();
    this.cenaNiveis = atuais;
    for (const e of atuais) this.model.add(e.grupo);
    this.atualizarGuardaCorpo(p, opt, levels);
    this.atualizarCortina(p, opt, levels);
    this.atualizarTerreno(p, levels, opt);
    this.atualizarLote3d(p, levels);
    this.atualizarMassa(p, opt, levels);
    if (!this.semVegetacao) {
      // No modo progressivo, adia a vegetação enquanto os primeiros níveis ainda estão sendo montados (1º quadro rápido).
      const adiarVeg = this.mats.texturasProgressivas && levels.length < p.levels.length && this.vegetacao.instancias === 0;
      if (!adiarVeg) {
        this.vegetacao.atualizar(p, this.ocultos, view.overrides.vegetacao?.visible !== false, this.versaoTexturas());
        this.model.add(this.vegetacao.grupo);
      }
    }
    this.pisoAntiderrapante.atualizar(
      p,
      new Set(levels.map((l) => l.levelId)),
      this.ocultos,
      (cat) => viewEfetiva.overrides[cat]?.visible !== false,
    );
    this.atualizarPlacas(p, levels, opt);
    if (this.instanciar) {
      const wireframe = view.style === 'wireframe';
      const res = this.lotes.atualizar(
        atuais,
        { instanciar: !wireframe, arestas: this.frame.edges, sombras: this.frame.shadows },
        levels.length === p.levels.length,
      );
      if (wireframe) {
        for (const m of res.solidas) {
          m.visible = false;
          this.pickLayer.add(m);
        }
      } else {
        for (const m of res.solidas) this.model.add(m);
        for (const m of res.instanciadas) this.model.add(m);
      }
      for (const l of res.arestas) this.model.add(l);
      // Com faixa única, libera cópias redundantes já carregadas em `LoteGeometriaGpu` para níveis expulsos do cache.
      if (this.lotes.quantidade === 1) {
        for (const e of atuais) {
          if (this.cache.contem(e)) continue;
          delete e.lotes;
          delete e.arestas;
          delete e.arestasSolidas;
        }
      }
      if (!this.somenteVetores) {
        this.faixasDeSombra = res.faixas.map((f) => ({
          caixa: f.caixa.isEmpty() ? null : f.caixa.clone(),
          triangulos: f.triangulos,
          alvos: [...f.solidas, ...f.instanciadas],
        }));
      }
    }
    if (!this.somenteVetores) {
      this.buildPickLayer();
      // Datum dos níveis: uma vez para o projeto (não por nível), fora dos grupos de nível. O nível selecionado é o
      // guardado, então a remontagem do projeto mantém a seleção. Só refaz quando algo que ele desenha mudou (assinatura).
      this.atualizarNiveis(p);
    }
    // Níveis que saíram da cena e não estão mais no cache: liberados (os que ficaram no cache seguem para o reuso).
    const saiu = new Set([...antes, ...sobras, ...expulsas]);
    for (const e of atuais) saiu.delete(e);
    for (const e of saiu) if (!this.cache.contem(e)) disposeNivel(e);
    if (!this.somenteVetores) {
      this.boxCache = new THREE.Box3().setFromObject(this.model);
      this.orbit.sceneRadius = this.boxCache.isEmpty() ? 0 : this.boxCache.getSize(new THREE.Vector3()).length() / 2;
      // "Enquadrar": o modelo mais o datum dos níveis, com folga em X para a bolha e o texto não ficarem fora da vista.
      this.caixaEnquadramento.copy(this.boxCache);
      if (view.showLevels !== false && p.levels.length) {
        const b = levelProjectBox(p, LEVEL_LINE_OFFSET);
        const cotas = p.levels.map((l) => l.elevation);
        this.caixaEnquadramento.union(
          new THREE.Box3(
            new THREE.Vector3(b.minX - MARGEM_ENQUADRAMENTO_NIVEIS, b.minY - MARGEM_ENQUADRAMENTO_NIVEIS, Math.min(...cotas)),
            new THREE.Vector3(b.maxX + MARGEM_ENQUADRAMENTO_NIVEIS, b.maxY + MARGEM_ENQUADRAMENTO_NIVEIS, Math.max(...cotas)),
          ),
        );
      }
      this.orbit.reaplicar();
    }
    const bg = new THREE.Color(view.background ?? (opt.dark ? BACKGROUND.dark : BACKGROUND.light));
    this.ground.visible = view.style !== 'wireframe';
    this.ground.receiveShadow = this.frame.shadows;
    this.scene.background = bg;
    // Faixa da névoa pela câmera e pela caixa da cena (cobre também o terreno grande, que é enquadrado a centenas de metros).
    const nevoa = faixaDaNevoa(this.orbit.camera.position, this.caixaEnquadramento);
    this.scene.fog = new THREE.Fog(bg, nevoa.near, nevoa.far);
    this.sun.castShadow = this.frame.shadows;
    this.direcaoSol.copy(sunDirection(view.sunAzimuth, view.sunElevation));
    if (!this.boxCache.isEmpty()) {
      const c = this.boxCache.getCenter(new THREE.Vector3());
      const r = Math.max(8, this.boxCache.getSize(new THREE.Vector3()).length());
      this.sun.target.position.copy(c);
      this.sun.position.copy(c).addScaledVector(this.direcaoSol, r * SUN_DISTANCE);
      // Enquadramento de partida (cobre o modelo inteiro). O enquadramento justo, com o orçamento de sombra, é feito em
      // `antesDeDesenhar`, quando o mapa vai mesmo ser refeito (é lá que a caixa das faixas escolhidas é conhecida).
      const cam = this.sun.shadow.camera;
      cam.left = -r;
      cam.right = r;
      cam.top = r;
      cam.bottom = -r;
      cam.near = 1;
      cam.far = r * 4;
      cam.updateProjectionMatrix();
    }
    // Materiais que esta atualização não usou (outro estilo, outra substituição) saem da memória.
    this.mats.descartarNaoUsados();
    // O modelo foi refeito: a camada de plugins (fora do modelo) se refaz sobre as malhas novas.
    if (this.fonteSobreposicoes) {
      this.sobreposicoesPlugin.atualizar(this.fonteSobreposicoes, this.projeto, this.scene, { forcar: true });
    }
    // Se o modo `sobrepor` está ativo, os materiais novos do modelo também recebem a translucidez (os antigos já estão).
    if (this.modoArmaduras === 'sobrepor' && this.armaduras.quantidadeObjetos > 0) {
      this.definirTranslucidezDoModelo(true);
    } else if (this.translucidezArmadurasAtiva) {
      this.definirTranslucidezDoModelo(false);
    }
  }

  /**
   * Edição só de esquadrias (janela/porta adicionada, removida, movida, trocada) em paredes de UM nível: troca no nível
   * já montado apenas as caixas e os prismas da parede hospedeira e das esquadrias dela, sem remontar o nível nem os
   * vizinhos. `lv` é o nível resolvido com o projeto novo. Devolve falso (nada foi alterado) quando o caso não está
   * provado como independente do resto: wireframe/arestas, parede oculta ou revelada, estrutura parcial, categoria
   * escondida, parede que não vira só caixas, ou piso/laje na faixa de cota do vão (o corte deles por parede mudaria).
   * Provas: pisos e lajes só leem o contorno bruto das paredes (nunca as esquadrias); parede não é cortada por parede
   * (`pairCuts`); logo as demais peças do nível e dos vizinhos ficam iguais, e a chave deles só é renovada.
   */
  atualizarAberturas(p: Project, pAnt: Project, levelId: Id, wallIds: readonly Id[], lv: ResolvedLevel, opt: Scene3DOptions): boolean {
    const view = viewComTons(view3dOf(p), opt.toneCategories, opt.apresentacoes);
    if (!this.instanciar || this.projeto !== pAnt || pAnt.view3d !== p.view3d || opt.dark !== this.frame.dark) return this.recusar(1);
    // Meio-tom muda o material e o picking das caixas: o caminho rápido não sabe refazer isso, cai na remontagem normal.
    if (this.halftoneCats.size || Object.values(opt.toneCategories ?? {}).some((tom) => tom === 'halftone')) return this.recusar(12);
    // Clareamento/opacidade (ou qualquer tom não normal) também mudam o material: remontagem normal.
    if (opt.apresentacoes && Object.values(opt.apresentacoes).some((ap) => ap && (ap.tone !== 'normal' || (ap.clareamento ?? 0) > 0 || (ap.opacidade ?? 1) < 1))) return this.recusar(12);
    if (isLineStyle(view.style) || this.ocultos.size || this.revelados.size || (opt.hidden?.size ?? 0) || (opt.revealed?.size ?? 0)) return this.recusar(2);
    if (view.partialStructure !== 'entire') return this.recusar(3);
    if (!view.overrides.wall.visible || !view.overrides.door.visible || !view.overrides.window.visible) return this.recusar(4);
    const entrada = this.cenaNiveis.find((e) => e.levelId === levelId);
    if (!entrada?.instancias || !entrada.lotes || (this.frame.edges && !entrada.arestasParedes) || entrada.instancias.some((c) => !c.ids)) return this.recusar(5);
    const paredes: ResolvedWall[] = [];
    for (const id of wallIds) {
      const rw = lv.walls[id];
      if (!rw) return this.recusar(6);
      paredes.push(rw);
    }
    const ids = new Set<Id>(wallIds);
    // O término explícito de piso e laje lê os vãos de porta que chegam ao piso: com ele, porta alterada muda piso/laje.
    const termino = [...Object.values(p.floorTypes), ...Object.values(p.slabTypes)].some((t) => t.layers.some((l) => terminoEhRegraParede(l)));
    // Esquadrias antigas e novas das paredes: o vão alterado dá a faixa de cota e a caixa em planta a conferir.
    const reduzido = projetoDaJuncao(pAnt, levelId);
    for (const rw of paredes) {
      const f = frameOfWall(p, rw.wallId);
      if (!f) return this.recusar(7);
      for (const proj of [pAnt, p]) {
        for (const o of openingsOfWall(proj, rw.wallId)) {
          ids.add(o.id);
          if (termino && o.kind === 'door' && pAnt.elements[o.id] !== p.elements[o.id]) return this.recusar(10);
          const g = openingGeometry(proj, o, f);
          const meia = g.roughWidth / 2 + g.thickness;
          const z0 = rw.baseZ + g.sill;
          if (pisoOuLajeNaFaixa(reduzido, levelId, z0, z0 + g.roughHeight, [g.center.x - meia, g.center.y - meia, g.center.x + meia, g.center.y + meia])) return this.recusar(8);
        }
      }
    }
    if (entrada.lotes.some((b) => b.ids.some((r) => wallIds.includes(r.id)))) return this.recusar(9);
    const juncao: JunctionLevel = { levelId, elements: new Map(), walls: junctionOfWalls(reduzido, levelId, paredes) };
    const so: ResolvedLevel = { levelId, walls: Object.fromEntries(paredes.map((rw) => [rw.wallId, rw])), clusters: [] };
    const novasParedes = buildLevelSolidsComCaixas(so, juncao, this.frame.edges, p);
    if (novasParedes.batches.length) return this.recusar(10);
    const pickMeshes = entrada.grupo.children.filter((o) => (o.userData as { caixasPick?: boolean }).caixasPick) as THREE.Mesh[];
    if (pickMeshes.length !== entrada.instancias.length) return this.recusar(11);
    // A partir daqui nada falha: caixas e prismas novos (mesma montagem de `montarNivel`).
    const caixas = new CaixasDoNivel();
    for (const c of novasParedes.caixas) caixas.adicionar('wall', c.materialId, c.wallId, c.matriz, false);
    const prismas: LoteSolido[] = [];
    const mats = new Set<string>(entrada.mats);
    const matsAnt = this.mats.noNivel;
    this.mats.noNivel = mats;
    for (const rw of paredes) {
      const f = frameOfWall(p, rw.wallId)!;
      for (const o of openingsOfWall(p, rw.wallId)) {
        const a = caixasEPrismasDaAbertura(p, o, f, rw.baseZ, rw.height, view);
        if (!a) continue;
        for (const c of a.caixas) caixas.adicionar(o.kind, c.materialId, o.id, c.matriz, false);
        for (const pr of a.prismas) {
          prismas.push(loteDeGeometria(pr.geometry, pr.materialId, o.kind, o.id));
          this.mats.face(materialNoProjeto(p.materials, pr.materialId), o.kind);
        }
      }
    }
    const novasColecoes = caixas.colecoes();
    for (const c of novasColecoes) this.mats.face(materialNoProjeto(p.materials, c.materialId), c.categoria);
    this.mats.noNivel = matsAnt;
    // Troca: tira das coleções as caixas dos elementos e acrescenta as novas.
    interface Grupo {
      categoria: GraphicsCategory;
      materialId: Id;
      matrizes: number[];
      ids: Id[];
      mudou: boolean;
    }
    const grupos: Grupo[] = entrada.instancias.map((c) => {
      const g: Grupo = { categoria: c.categoria, materialId: c.materialId, matrizes: [], ids: [], mudou: false };
      c.ids!.forEach((id, k) => {
        if (ids.has(id)) g.mudou = true;
        else {
          g.ids.push(id);
          for (let j = 0; j < 16; j++) g.matrizes.push(c.matrizes[k * 16 + j]!);
        }
      });
      return g;
    });
    const originais = grupos.length;
    const porChave = new Map(grupos.map((g) => [chaveDaColecao(g.categoria, g.materialId), g] as const));
    for (const c of novasColecoes) {
      const k = chaveDaColecao(c.categoria, c.materialId);
      let g = porChave.get(k);
      if (!g) {
        g = { categoria: c.categoria, materialId: c.materialId, matrizes: [], ids: [], mudou: true };
        porChave.set(k, g);
        grupos.push(g);
      }
      g.mudou = true;
      for (const x of c.matrizes) g.matrizes.push(x);
      g.ids.push(...c.ids!);
    }
    const colecoes: ColecaoCaixas[] = [];
    grupos.forEach((g, i) => {
      let m = i < originais ? pickMeshes[i] : undefined;
      if (!g.matrizes.length) {
        if (m) {
          entrada.grupo.remove(m);
          m.geometry.dispose();
        }
        return;
      }
      const matrizes = Float32Array.from(g.matrizes);
      colecoes.push({ categoria: g.categoria, materialId: g.materialId, matrizes, ids: g.ids });
      if (!g.mudou) return;
      if (m) {
        m.geometry.dispose();
        m.geometry = geometriaDeCaixas(matrizes);
      } else {
        m = new THREE.Mesh(geometriaDeCaixas(matrizes), this.mats.cached('pick', () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })));
        m.visible = false;
        entrada.grupo.add(m);
      }
      m.userData = { kind: g.categoria, materialId: g.materialId, ranges: faixasDosIds(g.ids), caixasPick: true };
    });
    const lotes = [...entrada.lotes.filter((b) => !(b.ids.length && b.ids.every((r) => ids.has(r.id)))), ...prismas];
    // Arestas (padrão da vista): trocam só as das paredes alteradas; as de sólidos e esquadrias não mudam.
    let arestasParedes = entrada.arestasParedes;
    let arestasCaixas = entrada.arestasCaixas;
    let arestas = entrada.arestas;
    if (this.frame.edges) {
      const mapa = new Map(entrada.arestasParedes);
      for (const rw of paredes) {
        const novas = novasParedes.arestasPorParede.get(rw.wallId);
        if (novas) mapa.set(rw.wallId, novas);
        else mapa.delete(rw.wallId);
      }
      arestasParedes = mapa;
      arestasCaixas = Float32Array.from([...mapa.values()].flat());
      const solidas = entrada.arestasSolidas;
      const total = (solidas?.length ?? 0) + arestasCaixas.length;
      arestas = undefined;
      if (total) {
        arestas = new Float32Array(total);
        if (solidas) arestas.set(solidas, 0);
        arestas.set(arestasCaixas, solidas?.length ?? 0);
      }
    }
    const bytes = bytesDeNivel(entrada.grupo, entrada.picks, colecoes, arestasCaixas, lotes, entrada.arestasSolidas) + (arestas?.byteLength ?? 0);
    const chaves = this.chavesPara(p, opt);
    const nova: EntradaNivel = {
      ...entrada,
      chave: chaves.get(levelId) ?? `sem-chave:${++this.sequencia}`,
      instancias: colecoes,
      lotes,
      bytes,
      mats: [...mats],
      ...(arestasParedes ? { arestasParedes } : {}),
      ...(arestasCaixas ? { arestasCaixas } : {}),
      ...(arestas ? { arestas } : {}),
    };
    if (!arestas) delete (nova as { arestas?: Float32Array }).arestas;
    // Vizinhos por cota e níveis com parede no telhado: a geometria é a mesma, só a chave (que embute o conteúdo do vizinho) muda.
    for (const e of this.cenaNiveis) if (e !== entrada) (e as { chave: string }).chave = chaves.get(e.levelId) ?? e.chave;
    this.cache.guardar(nova);
    this.cenaNiveis = this.cenaNiveis.map((e) => (e === entrada ? nova : e));
    this.projeto = p;
    this.semOcultos = p;
    this.soRevelados = p;
    if (this.ultimaAtualizacao && this.ultimaAtualizacao.p === pAnt) {
      const niveis = this.ultimaAtualizacao.levels.map((l) => (l.levelId === levelId ? lv : l));
      this.ultimaAtualizacao = { p, levels: niveis, opt };
    }
    this.sombra.marcar();
    this.realces.soltarTodos();
    this.detach();
    for (const e of this.cenaNiveis) this.model.add(e.grupo);
    for (const g of this.guardaCorpoNaCena) this.model.add(g.grupo);
    for (const g of this.cortinaNaCena) this.model.add(g.grupo);
    for (const g of this.terrenoNaCena) this.model.add(g.grupo);
    this.model.add(this.lote3d);
    for (const g of this.massaNaCena) this.model.add(g.grupo);
    if (!this.semVegetacao) this.model.add(this.vegetacao.grupo);
    const res = this.lotes.atualizar(this.cenaNiveis, { instanciar: true, arestas: this.frame.edges, sombras: this.frame.shadows }, true);
    for (const m of res.solidas) this.model.add(m);
    for (const m of res.instanciadas) this.model.add(m);
    for (const l of res.arestas) this.model.add(l);
    this.faixasDeSombra = res.faixas.map((f) => ({ caixa: f.caixa.isEmpty() ? null : f.caixa.clone(), triangulos: f.triangulos, alvos: [...f.solidas, ...f.instanciadas] }));
    this.buildPickLayer();
    this.atualizarNiveis(p);
    if (this.fonteSobreposicoes) {
      this.sobreposicoesPlugin.atualizar(this.fonteSobreposicoes, this.projeto, this.scene, { forcar: true });
    }
    return true;
  }

  /**
   * Lote 3D dos guarda-corpos (decisão 0055): um grupo por nível com guarda-corpo, com a chave própria de `chavesDeGuardaCorpo`. Mudar uma
   * parede, laje ou escada não toca nele; ligar, editar ou ocultar um guarda-corpo só refaz este lote (as paredes, lajes e escadas dos níveis
   * ficam como estão). A malha vem do kernel Rust; sem kernel pronto não há o que desenhar (nunca TypeScript no lugar), e a marca `gc0`/`gc1`
   * na chave refaz o lote quando o kernel chega.
   */
  private atualizarGuardaCorpo(p: Project, opt: Scene3DOptions, levels: readonly ResolvedLevel[]): void {
    const anteriores = new Map(this.guardaCorpoNaCena.map((g) => [g.levelId, g] as const));
    const atuais: EntradaGuardaCorpo[] = [];
    const view = this.frame.view;
    if (view.overrides.railing.visible && ServicoGuardaCorpo.temGuardaCorpo(p)) {
      const marca = JSON.stringify([opt.dark, this.frame.edges, this.frame.shadows, view.style, gcPronto(p)]);
      const chaves = chavesDeGuardaCorpo(p, marca, { ocultos: this.ocultos, revelados: this.revelados });
      const nivelDe = new Set(levels.map((l) => l.levelId));
      for (const [levelId, chave] of chaves) {
        if (!nivelDe.has(levelId)) continue;
        const velha = anteriores.get(levelId);
        if (velha?.chave === chave) {
          for (const k of velha.mats) this.mats.used.add(k);
          atuais.push(velha);
          anteriores.delete(levelId);
          continue;
        }
        const nova = this.montarGuardaCorpo(p, levelId, chave);
        if (nova) atuais.push(nova);
      }
    }
    this.guardaCorpoNaCena = atuais;
    for (const g of anteriores.values()) this.liberarGuardaCorpo(g);
    for (const g of atuais) this.model.add(g.grupo);
  }

  private montarGuardaCorpo(p: Project, levelId: Id, chave: string): EntradaGuardaCorpo | null {
    const malhas = servicoGuardaCorpo().malhas(p) ?? [];
    const doNivel = Object.values(p.elements).filter((e) => e.kind === 'railing' && e.levelId === levelId).map((e) => e.id);
    const visiveis = new Set(doNivel.filter((id) => !this.ocultos.has(id)));
    // Reveal (mesmo critério das outras peças): o revelado segue no modelo e ganha o contorno azul das arestas do próprio lote.
    const reveladosIds = new Set(doNivel.filter((id) => this.revelados.has(id) && !this.ocultos.has(id)));
    const lotes = buildGuardaCorpoSolids(malhas, (id) => visiveis.has(id));
    const bordas = reveladosIds.size ? arestasDosLotes(buildGuardaCorpoSolids(malhas, (id) => reveladosIds.has(id)), EDGE_ANGLE) : null;
    if (!lotes.length && !bordas) return null;
    const grupo = new THREE.Group();
    grupo.userData = { levelId };
    const picks: PickSource[] = [];
    const mats = new Set<string>();
    const picksAnt = this.picks;
    const matsAnt = this.mats.noNivel;
    this.picks = picks;
    this.mats.noNivel = mats;
    this.desenharLotes(grupo, lotes, this.frame.edges, (id) => p.materials[id]);
    this.picks = picksAnt;
    this.mats.noNivel = matsAnt;
    if (bordas) {
      const linhasReveladas = new THREE.LineSegments(bordas, this.materialDoReveal());
      linhasReveladas.renderOrder = 8;
      linhasReveladas.userData = { reveal: true };
      grupo.add(linhasReveladas);
    }
    return { levelId, chave, grupo, picks, mats: [...mats] };
  }

  /**
   * Lote 3D das paredes cortina (decisão 0056): um grupo por nível com cortina, com a chave de `chavesDeCortina` (hash das cortinas do nível). A malha vem
   * do kernel por INSTÂNCIAS (`cortina_malha`): montantes e painéis sólidos no grupo opaco, vidro em lote posterior. Sem o kernel pronto desenha só o
   * eixo (e o aviso `cortina-sem-kernel` sai pelos avisos do projeto); nunca TypeScript no lugar.
   */
  private atualizarCortina(p: Project, opt: Scene3DOptions, levels: readonly ResolvedLevel[]): void {
    const anteriores = new Map(this.cortinaNaCena.map((g) => [g.levelId, g] as const));
    const atuais: EntradaCortina[] = [];
    const view = this.frame.view;
    if (view.overrides.wall.visible && temCortina(p)) {
      const marca = JSON.stringify([opt.dark, this.frame.edges, this.frame.shadows, view.style, kernelCortina(p)]);
      const chaves = chavesDeCortina(p, marca, { ocultos: this.ocultos, revelados: this.revelados });
      const nivelDe = new Set(levels.map((l) => l.levelId));
      for (const [levelId, chave] of chaves) {
        if (!nivelDe.has(levelId)) continue;
        const velha = anteriores.get(levelId);
        if (velha?.chave === chave) {
          for (const k of velha.mats) this.mats.used.add(k);
          atuais.push(velha);
          anteriores.delete(levelId);
          continue;
        }
        const nova = this.montarCortina(p, levelId, chave);
        if (nova) atuais.push(nova);
      }
    }
    this.cortinaNaCena = atuais;
    for (const g of anteriores.values()) this.liberarCortina(g);
    for (const g of atuais) this.model.add(g.grupo);
    // Os realces de cortina seguem os níveis desta montagem (os anteriores saíram com as malhas).
    this.grupoRealceCortina = atuais.map((g) => g.realce);
    this.realceCortina.trocarGrupos(this.grupoRealceCortina);
  }

  private montarCortina(p: Project, levelId: Id, chave: string): EntradaCortina | null {
    const doNivel = paredesCortina(p).filter((c) => c.wall.levelId === levelId && !this.ocultos.has(c.wall.id));
    if (!doNivel.length) return null;
    const mats = new Set<string>();
    const matsAnt = this.mats.noNivel;
    this.mats.noNivel = mats;
    const malha = servicoCortina().pronto() ? servicoCortina().malha(p) : null;
    let montado = malha
      ? montarGrupoCortina(p, malha, new Set(doNivel.map((c) => c.wall.id)), {
          view: this.frame.view,
          edges: this.frame.edges,
          shadows: this.frame.shadows,
          anguloAresta: EDGE_ANGLE,
          mats: this.mats,
          material: (id) => p.materials[id],
          visivel: (id) => !this.ocultos.has(id),
          revelado: (id) => this.revelados.has(id),
          materialReveal: () => this.materialDoReveal(),
        })
      : null;
    if (!montado && !malha) {
      const g = grupoSoEixos(doNivel.map((c) => ({ a: c.wall.a, b: c.wall.b, z: wallBaseElevation(p, c.wall) + wallHeight(p, c.wall) / 2 })), this.mats);
      if (g) montado = { grupo: g, picks: [], caixas: new Map(), mats: [], desenhos: 1, instancias: 0, realce: GRUPO_DE_REALCE_VAZIO };
    }
    if (montado && malha) this.esquadriasDaCortina(p, levelId, montado);
    this.mats.noNivel = matsAnt;
    if (!montado) return null;
    montado.grupo.userData = { levelId };
    return { levelId, chave, grupo: montado.grupo, picks: montado.picks, caixas: montado.caixas, mats: [...mats], realce: montado.realce };
  }

  /**
   * Esquadrias das células das cortinas do nível (ADR 0056 §7.6): `Opening` virtual no vão do kernel, desenhada com o mesmo código das esquadrias comuns
   * (folha, batente, ferragens, vidro, giro e "abrir vãos"). A folha simples do kernel (papéis 3 e 4) não é desenhada (ver `avulsosDaCortina`). O picking
   * leva o id da esquadria virtual (`idEsquadriaCortina`).
   */
  private esquadriasDaCortina(p: Project, levelId: Id, montado: { grupo: THREE.Group; picks: PickSource[] }): void {
    const view = this.frame.view;
    const linhas = isLineStyle(view.style);
    const picksAnt = this.picks;
    this.picks = montado.picks;
    for (const e of esquadriasDaCortina(p, levelId)) {
      if (this.ocultos.has(e.wallId)) continue;
      const m = montarAberturaDoModelo(p, e.opening, e.geometria, e.baseZ, modeloDaEsquadriaCortina(p, e), view, linhas, (parent, geo, mat, cat, edges, ranges) => this.draw(parent, geo, mat, cat, edges, ranges));
      if (!m) continue;
      this.desenharLotes(m.grupo, m.lotes, linhas, (id) => materialNoProjeto(p.materials, id), m.arestasGrupos);
      m.grupo.traverse((c) => {
        c.userData.elementId = e.id;
      });
      montado.grupo.add(m.grupo);
    }
    this.picks = picksAnt;
  }

  private liberarCortina(g: EntradaCortina): void {
    g.grupo.traverse((o) => (o as { geometry?: THREE.BufferGeometry }).geometry?.dispose());
    for (const s of g.picks) s.geo.dispose();
  }

  /**
   * Terreno 3D (PLANO A.8 item 6): um grupo por terreno, com a chave de `chaveDoTerreno` (fontes, regiões, material e vista). Editar um terreno só refaz o grupo dele;
   * se todos os terrenos casam com o cache, a malha nem é pedida. A malha vem do kernel (superfície proposta, saia e base); sem kernel (ou com o kernel recusando os
   * dados) desenha só a borda tracejada de reserva. Categoria `site` desligada, terreno oculto ou nível fora da cena: some.
   */
  private atualizarTerreno(p: Project, levels: readonly ResolvedLevel[], opt: Scene3DOptions): void {
    const anteriores = new Map(this.terrenoNaCena.map((g) => [g.terrenoId, g] as const));
    const atuais: EntradaTerreno[] = [];
    const view = this.frame.view;
    if (view.overrides.site.visible && temTerreno(p)) {
      const fonte = this.fonteTerreno;
      const marca = JSON.stringify([opt.dark, this.frame.edges, this.frame.shadows, view.style, view.overrides.site, fonte.pronto() ? 'k1' : 'k0']);
      const nivelDe = new Set(levels.map((l) => l.levelId));
      const regioes = regioesPorTerreno(p);
      const regiaoOculta = (id: Id): boolean => this.ocultos.has(id);
      let malhas: Map<Id, MalhaTerreno> | null | undefined;
      for (const t of terrenosDoProjeto(p)) {
        if (!nivelDe.has(t.levelId) || this.ocultos.has(t.id)) continue;
        const regs = regioes.get(t.id) ?? [];
        const chave = chaveDoTerreno(p, t, regs, marca, regiaoOculta);
        const velha = anteriores.get(t.id);
        if (velha?.chave === chave) {
          for (const k of velha.mats) this.mats.used.add(k);
          atuais.push(velha);
          anteriores.delete(t.id);
          continue;
        }
        if (malhas === undefined) malhas = fonte.pronto() ? this.malhasPorTerreno(fonte.malha(p)) : null;
        atuais.push(this.montarTerreno(p, t, regs, malhas?.get(t.id) ?? null, malhas === null, chave, regiaoOculta));
      }
    }
    this.terrenoNaCena = atuais;
    for (const g of anteriores.values()) this.liberarTerreno(g);
    for (const g of atuais) this.model.add(g.grupo);
  }

  private malhasPorTerreno(m: MalhaTerreno[] | null): Map<Id, MalhaTerreno> | null {
    return m ? new Map(m.map((x) => [x.terrenoId, x] as const)) : null;
  }

  private montarTerreno(p: Project, t: Terrain, regs: readonly TerrainRegion[], malha: MalhaTerreno | null, semKernel: boolean, chave: string, regiaoOculta: (id: Id) => boolean): EntradaTerreno {
    const grupo = new THREE.Group();
    grupo.userData = { levelId: t.levelId, terrenoId: t.id };
    const picks: PickSource[] = [];
    const mats = new Set<string>();
    if (malha) {
      const lotes = solidosDoTerreno(p, t, regs, malha, regiaoOculta);
      const picksAnt = this.picks;
      const matsAnt = this.mats.noNivel;
      this.picks = picks;
      this.mats.noNivel = mats;
      const indices = lotes.reduce((s, b) => s + b.indices.length, 0);
      this.desenharLotes(grupo, lotes, false, (id) => p.materials[id] ?? materialDeCorTN(id) ?? materialDoCatalogoUnico(id));
      if (this.frame.edges && indices <= ARESTAS_TERRENO_MAX_INDICES) {
        const linhas = arestasDoTerreno(malha);
        if (linhas && linhas.length > 0) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(linhas, 3));
          grupo.add(new THREE.LineSegments(g, this.mats.edge()));
        }
      }
      this.picks = picksAnt;
      this.mats.noNivel = matsAnt;
    } else if (semKernel) {
      const seg = bordaTracejadaDeReserva(t);
      if (seg) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
        const chaveMat = `terreno-reserva|${this.frame.dark}`;
        mats.add(chaveMat);
        const linhas = new THREE.LineSegments(g, this.mats.cached(chaveMat, () => new THREE.LineBasicMaterial({ color: this.frame.dark ? 0xc9b98a : 0x7a6a44 })));
        linhas.userData = { terrenoReserva: true, terrenoId: t.id };
        grupo.add(linhas);
      }
    }
    return { terrenoId: t.id, chave, grupo, picks, mats: [...mats] };
  }

  private liberarTerreno(g: EntradaTerreno): void {
    g.grupo.traverse((o) => (o as { geometry?: THREE.BufferGeometry }).geometry?.dispose());
    for (const s of g.picks) s.geo.dispose();
  }

  /**
   * Linhas de divisa dos lotes na vista 3D de trabalho (categoria `lot`): finas, de cor de anotação, acompanhando a
   * superfície do terreno (sem terreno, na cota do nível). Não são malha nem sólido: ficam num grupo só de
   * `LineSegments`, fora do export de cena do render. Categoria desligada, lote oculto ou nível fora da cena: some.
   */
  private atualizarLote3d(p: Project, levels: readonly ResolvedLevel[]): void {
    for (const filho of [...this.lote3d.children]) {
      (filho as THREE.LineSegments).geometry?.dispose();
      this.lote3d.remove(filho);
    }
    const view = this.frame.view;
    if (!view.overrides.lot.visible) return;
    const levelIds = new Set<Id>(levels.map((l) => l.levelId));
    let temLote = false;
    for (const e of Object.values(p.elements)) {
      if (e.kind === 'lot' && levelIds.has(e.levelId)) {
        temLote = true;
        break;
      }
    }
    if (!temLote) return;
    const malhas = temTerreno(p) && this.fonteTerreno.pronto() ? this.fonteTerreno.malha(p) : null;
    const linhas = linhasDosLotes3d(p, { levelIds, ocultos: this.ocultos, malhas });
    if (linhas.length === 0) return;
    if (this.lote3d.parent !== this.model) this.model.add(this.lote3d);
    const cor = view.overrides.annotation.color ?? (this.frame.dark ? COR_LINHA_LOTE_3D.dark : COR_LINHA_LOTE_3D.light);
    const material = this.mats.cached(`lot-line|${this.frame.dark}|${cor}`, () => new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: 0.9, depthWrite: false }));
    for (const l of linhas) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(l.positions, 3));
      const line = new THREE.LineSegments(geo, material);
      line.userData = { kind: 'lot', category: 'lot', lotId: l.lotId, naoRender: true };
      this.lote3d.add(line);
    }
  }

  /** Material do contorno azul do Reveal (um por cena, do cache de materiais). */
  private materialDoReveal(): THREE.LineBasicMaterial {
    return this.mats.cached(`reveal|${REVEAL_COLOR}`, () => new THREE.LineBasicMaterial({ color: REVEAL_COLOR, depthWrite: false }));
  }

  /**
   * Massa conceitual (ficha V1): um grupo por nível com massa. A geometria vem do kernel por nível (`servicoMassa().malha`) e é montada a partir das peças
   * por massa (`CacheDeMassas3d`): editar UMA massa refaz só a peça dela. Mudar só a cor troca só os materiais (chave de cor). Sem kernel, ou com a malha
   * nula, desenha a reserva: o contorno da base. Nunca TypeScript no lugar da malha (A.5).
   */
  private atualizarMassa(p: Project, opt: Scene3DOptions, levels: readonly ResolvedLevel[]): void {
    const anteriores = new Map(this.massaNaCena.map((g) => [g.levelId, g] as const));
    const atuais: EntradaMassa[] = [];
    const view = this.frame.view;
    if (view.overrides.mass.visible && temMassa(p)) {
      const marcaGeo = JSON.stringify([kernelMassa(), view.style === 'wireframe', this.frame.edges]);
      const chavesGeo = chavesDeMassaGeometria(p, marcaGeo, { ocultos: this.ocultos, revelados: this.revelados });
      const chavesCor = chavesDeMassaCor(p, JSON.stringify([opt.dark, view.style, view.overrides.mass]));
      const nivelDe = new Set(levels.map((l) => l.levelId));
      for (const [levelId, chaveGeo] of chavesGeo) {
        if (!nivelDe.has(levelId)) continue;
        const chaveCor = chavesCor.get(levelId) ?? '-';
        const velha = anteriores.get(levelId);
        if (velha?.chaveGeo === chaveGeo) {
          if (velha.chaveCor !== chaveCor) this.recolorirMassa(p, velha, chaveCor);
          for (const k of velha.mats) this.mats.used.add(k);
          atuais.push(velha);
          anteriores.delete(levelId);
          continue;
        }
        const nova = this.montarMassa(p, levelId, chaveGeo, chaveCor);
        if (nova) atuais.push(nova);
      }
    }
    this.massaNaCena = atuais;
    for (const g of anteriores.values()) this.liberarMassa(g);
    for (const g of atuais) this.model.add(g.grupo);
    this.massas.podar(new Set(massasDoProjeto(p).map((m) => m.id)));
  }

  private montarMassa(p: Project, levelId: Id, chaveGeo: string, chaveCor: string): EntradaMassa | null {
    const massas = massasDoNivel(p, levelId).filter((m) => !this.ocultos.has(m.id) && massIssue(m) === null);
    if (!massas.length) return null;
    const view = this.frame.view;
    const grupo = new THREE.Group();
    grupo.userData = { levelId };
    const picks: PickSource[] = [];
    const mats = new Set<string>();
    const matsAnt = this.mats.noNivel;
    this.mats.noNivel = mats;
    const assinaturas = entradaMassaDoProjeto(p).assinaturas;
    const malha = servicoMassa().pronto() ? servicoMassa().malha(p, levelId, 1) : null;
    let mesh: THREE.Mesh | null = null;
    let geo: THREE.BufferGeometry | null = null;
    let ids: Id[] = [];
    if (malha) {
      const doKernel = massas.flatMap((m) => {
        const assinatura = assinaturas.get(m.id);
        return assinatura === undefined ? [] : [{ id: m.id, assinatura }];
      });
      const lote = montarLoteDeMassas(this.massas.pecas(malha, doKernel));
      if (lote.faixas.length) {
        geo = geometriaDoLoteDeMassas(lote);
        ids = lote.faixas.map((f) => f.id);
        mesh = malhaDeMassas(geo, materiaisDoLote(this.mats, view, ids.map((id) => corDaMassa(p, id))), this.halftoneCats.has('mass') ? [] : lote.faixas);
        // Wireframe não desenha a face: a malha vai só para o picking (como o `draw`).
        if (view.style === 'wireframe') picks.push({ geo, owner: grupo, kind: 'mass', ranges: lote.faixas });
        else grupo.add(mesh);
        if (this.frame.edges) grupo.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, EDGE_ANGLE), this.mats.edge()));
      }
    } else {
      const linhas = this.mats.edge();
      const cota = p.levels.find((l) => l.id === levelId)?.elevation ?? 0;
      for (const m of massas) grupo.add(reservaDaBase(contornoDaBase(m, cota), linhas));
    }
    this.mats.noNivel = matsAnt;
    if (!grupo.children.length && !picks.length) return null;
    return { levelId, chaveGeo, chaveCor, grupo, picks, mats: [...mats], mesh, geo, ids };
  }

  /** Só a cor (ou a vista da categoria) mudou: troca os materiais do lote e deixa a geometria como está. */
  private recolorirMassa(p: Project, g: EntradaMassa, chaveCor: string): void {
    const mats = new Set<string>();
    const matsAnt = this.mats.noNivel;
    this.mats.noNivel = mats;
    if (g.mesh) g.mesh.material = materiaisDoLote(this.mats, this.frame.view, g.ids.map((id) => corDaMassa(p, id)));
    this.mats.noNivel = matsAnt;
    g.mats = [...mats];
    g.chaveCor = chaveCor;
  }

  private liberarMassa(g: EntradaMassa): void {
    g.grupo.traverse((o) => (o as { geometry?: THREE.BufferGeometry }).geometry?.dispose());
    for (const s of g.picks) s.geo.dispose();
  }

  private liberarGuardaCorpo(g: EntradaGuardaCorpo): void {
    g.grupo.traverse((o) => (o as { geometry?: THREE.BufferGeometry }).geometry?.dispose());
    for (const s of g.picks) s.geo.dispose();
  }

  /** Motivo (número do teste) da última recusa de `atualizarAberturas`; diagnóstico. */
  ultimaRecusa = 0;

  /** Uma versão leve de móvel ficou pronta: refaz só os níveis com móveis (a chave deles mudou) e avisa o app. */
  private recarregarMoveis(): void {
    const u = this.ultimaAtualizacao;
    if (!u) return;
    this.update(u.p, u.levels, u.opt);
    this.moveis.aoAtualizar?.();
  }

  private recusar(motivo: number): false {
    this.ultimaRecusa = motivo;
    return false;
  }

  /** Textura carregada (ou removida): entra na marca dos níveis para os materiais serem refeitos. Sem provedor, 0 (marca de sempre). */
  private versaoTexturas(): number {
    return this.mats.texturas?.versao ?? 0;
  }

  /** Chaves de conteúdo dos níveis do projeto, com a marca da vista e a visibilidade desta atualização. */
  private chavesPara(p: Project, opt: Scene3DOptions): Map<Id, string> {
    // A vista efetiva já traz o tom e a opacidade por categoria, que mudam o material e o picking: entram na chave do nível.
    const view = this.frame.view;
    const chaves = chavesDeNivel(
      p,
      JSON.stringify([
        opt.dark,
        this.frame.edges,
        this.frame.shadows,
        view.style,
        genericosAcimaDoOrcamento(p.elements),
        this.instanciar ? 0 : (this.texturas?.versaoArquitetura ?? this.versaoTexturas()),
        JSON.stringify(opt.toneCategories ?? {}),
        JSON.stringify(opt.apresentacoes ?? {}),
      ]),
      { ocultos: this.ocultos, revelados: this.revelados },
      { semGuardaCorpo: true, semMassa: true, semPlacas: true },
    );
    for (const [id, plano] of this.lodPlanos) {
      const k = chaves.get(id);
      if (k !== undefined && plano.assinatura) chaves.set(id, `${k}|lod:${plano.assinatura}`);
    }
    this.moveis.chaves(p, chaves, this.ocultos);
    return chaves;
  }

  /**
   * Geometria do modelo em coordenadas de mundo, para a etapa "papel" da prancha (decisão 0040). Lê `this.model`, o
   * mesmo grupo que a GPU desenha: as malhas viram triângulos e as `LineSegments` viram as arestas que a vista 3D mostra.
   * Ficam de fora o datum dos níveis, o chão, a grade, a camada de picking e os realces, que não são o modelo.
   * Nada é recalculado: a montagem é a mesma de `update`.
   */
  exportarVetores(): VetoresDaCena {
    this.model.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const boxEdificacao = new THREE.Box3();
    const v = new THREE.Vector3();
    const m = new THREE.Matrix4();
    const combinada = new THREE.Matrix4();
    const objetos: Array<THREE.LineSegments | THREE.Mesh> = [];
    let nVerts = 0;
    let nIndices = 0;
    let nPontosAresta = 0;
    const faixaDe = (o: THREE.Mesh, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, indice: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null) => {
      const dr = o.geometry.drawRange;
      const total = indice ? indice.count : pos.count;
      const inicio = Number.isFinite(dr.start) ? Math.max(0, dr.start) : 0;
      const contar = Number.isFinite(dr.count) ? Math.min(total, inicio + dr.count) : total;
      const qtdTri = contar - inicio >= 3 ? Math.floor((contar - inicio) / 3) : 0;
      return { inicio, fim: inicio + qtdTri * 3, qtdIdx: qtdTri * 3 };
    };
    const arestasDesenhadas = (o: THREE.LineSegments, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): { inicio: number; fim: number } => {
      // O lote de linhas da GPU guarda capacidade sobrando depois de uma troca: só vale o `drawRange`.
      const dr = o.geometry.drawRange;
      const fim = Number.isFinite(dr.count) ? Math.min(pos.count, dr.start + dr.count) : pos.count;
      const inicio = Math.max(0, dr.start);
      return { inicio: Number.isFinite(inicio) ? inicio : 0, fim: Number.isFinite(fim) ? fim : 0 };
    };
    this.model.traverse((o) => {
      if (!this.visivelNaCena(o)) return;
      // Vegetação instanciada (folhagens com recorte alfa) não gera arestas vetoriais e pode multiplicar milhões de triângulos.
      if (this.pertenceAVegetacao(o)) return;
      if (o instanceof THREE.LineSegments) {
        const pos = o.geometry.getAttribute('position');
        if (!pos) return;
        const { inicio, fim } = arestasDesenhadas(o, pos);
        if (fim > inicio) nPontosAresta += fim - inicio;
        objetos.push(o);
        return;
      }
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.getAttribute('position');
      if (!pos || pos.count === 0) return;
      const indice = o.geometry.index;
      const { qtdIdx } = faixaDe(o, pos, indice);
      if (qtdIdx > 0) {
        const reps = o instanceof THREE.InstancedMesh ? o.count : 1;
        nIndices += qtdIdx * reps;
        nVerts += (indice ? pos.count : qtdIdx) * reps;
      }
      objetos.push(o);
    });
    const trianglePositions = new Float32Array(nVerts * 3);
    const triangleIndices = new Uint32Array(nIndices);
    const edges = new Float32Array(nPontosAresta * 3);
    let pVert = 0;
    let pIdx = 0;
    let pEdge = 0;
    const emitirMalha = (o: THREE.Mesh, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, indice: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null, matriz: THREE.Matrix4, doTerreno: boolean): void => {
      const { inicio, fim, qtdIdx } = faixaDe(o, pos, indice);
      if (qtdIdx === 0) return;
      const base = pVert;
      if (indice) {
        const qtdV = pos.count;
        for (let i = 0; i < qtdV; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(matriz);
          const off = pVert * 3;
          trianglePositions[off] = v.x;
          trianglePositions[off + 1] = v.y;
          trianglePositions[off + 2] = v.z;
          pVert++;
          box.expandByPoint(v);
          if (!doTerreno) boxEdificacao.expandByPoint(v);
        }
        for (let i = inicio; i < fim; i++) {
          triangleIndices[pIdx++] = base + indice.getX(i);
        }
      } else {
        for (let i = inicio; i < fim; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(matriz);
          const off = pVert * 3;
          trianglePositions[off] = v.x;
          trianglePositions[off + 1] = v.y;
          trianglePositions[off + 2] = v.z;
          triangleIndices[pIdx++] = pVert;
          pVert++;
          box.expandByPoint(v);
          if (!doTerreno) boxEdificacao.expandByPoint(v);
        }
      }
    };
    for (const o of objetos) {
      if (!this.visivelNaCena(o)) continue;
      const doTerreno = this.pertenceATerreno(o);
      if (o instanceof THREE.LineSegments) {
        const pos = o.geometry.getAttribute('position');
        if (!pos) continue;
        const { inicio, fim } = arestasDesenhadas(o, pos);
        for (let i = inicio; i < fim; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          edges[pEdge++] = v.x;
          edges[pEdge++] = v.y;
          edges[pEdge++] = v.z;
          box.expandByPoint(v);
          if (!doTerreno) boxEdificacao.expandByPoint(v);
        }
        continue;
      }
      const pos = o.geometry.getAttribute('position');
      if (!pos || pos.count === 0) continue;
      const indice = o.geometry.index;
      if (o instanceof THREE.InstancedMesh) {
        // Instanciada: a matriz do objeto compõe com a de cada instância (paredes e esquadrias em caixas).
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          combinada.multiplyMatrices(o.matrixWorld, m);
          emitirMalha(o, pos, indice, combinada, doTerreno);
        }
      } else {
        emitirMalha(o, pos, indice, o.matrixWorld, doTerreno);
      }
    }
    return {
      trianglePositions,
      triangleIndices,
      edges,
      box,
      ...(boxEdificacao.isEmpty() ? {} : { boxEdificacao }),
    };
  }

  /** Objeto pertence a um grupo de terreno (`site`)? Usado para enquadrar a edificação sem encolhê-la. */
  private pertenceATerreno(o: THREE.Object3D): boolean {
    for (let atual: THREE.Object3D | null = o; atual && atual !== this.model; atual = atual.parent) {
      if (this.terrenoNaCena.some((t) => t.grupo === atual)) return true;
    }
    return false;
  }

  /** O objeto e todos os seus ancestrais até o modelo estão visíveis? (o que a GPU desenharia) */
  private visivelNaCena(o: THREE.Object3D): boolean {
    for (let atual: THREE.Object3D | null = o; atual && atual !== this.model; atual = atual.parent) {
      if (!atual.visible) return false;
    }
    return true;
  }

  /** Vegetação (plantas/trepadeiras instanciadas) fica fora da exportação vetorial de linhas ocultas. */
  private pertenceAVegetacao(o: THREE.Object3D): boolean {
    for (let atual: THREE.Object3D | null = o; atual && atual !== this.model; atual = atual.parent) {
      if (atual === this.vegetacao.grupo) return true;
      const k = atual.userData?.kind;
      if (k === 'planta' || k === 'trepadeira') return true;
    }
    return false;
  }

  /**
   * Gancho de quadro (`scene.onBeforeRender`, chamado pelo three antes da lista de desenho e antes do passe de sombra):
   * quando o mapa de sombra vai ser refeito, aplica o orçamento de triângulos por faixa e enquadra a câmera do sol na
   * caixa das faixas escolhidas. Fora disso é só uma leitura de dois campos — nada muda com a câmera ou o realce.
   */
  private antesDeDesenhar(renderer: RendererDeQuadro, camera: THREE.Camera): void {
    this.layoutNiveis();
    this.atualizarNevoa();
    this.eixosOrigem.atualizar(this.orbit.camera, renderer.getSize?.(this.tamanhoTela).y ?? 800);
    // A viewport configurou a câmera depois da última montagem (headless nasceu detalhado): refaz o LOD uma vez.
    const u = this.ultimaAtualizacao;
    if (u && this.orbit.configurada && !this.lodCameraAtiva) {
      this.lodCameraAtiva = true;
      if (this.assinaturaDosPlanosLod(u.p, u.levels) !== this.lodAssinatura) this.agendarRevisaoLod(0);
    } else if (!this.cameraEmMovimento?.() && u && Math.abs(this.orbit.distance - this.lodDistancia) > Math.max(0.05, this.lodDistancia * 0.12)) {
      // Zoom mudou a escala o bastante para o LOD simples/detalhado mudar? Só revisa depois que a câmera para.
      if (this.assinaturaDosPlanosLod(u.p, u.levels) !== this.lodAssinatura) this.agendarRevisaoLod(400);
    }
    if (!this.frame.shadows) return;
    prepararSombraDoQuadro({
      renderer,
      sombras: this.sombras,
      faixas: this.faixasDeSombra,
      sol: this.sun,
      alvo: this.orbit.target,
      direcao: this.direcaoSol,
      camera,
      distancia: this.orbit.distance,
      teto: this.sombraMaxTriangulos,
      tamanhoTela: this.tamanhoTela,
      receptores: this.boxCache,
    });
  }

  /** Névoa pela câmera atual e a caixa de enquadramento (`faixaDaNevoa`). Só escreve quando a faixa muda. */
  private atualizarNevoa(): void {
    const fog = this.scene.fog;
    if (!(fog instanceof THREE.Fog)) return;
    const { near, far } = faixaDaNevoa(this.orbit.camera.position, this.caixaEnquadramento);
    if (fog.near !== near) fog.near = near;
    if (fog.far !== far) fog.far = far;
  }

  /**
   * Seleciona um nível no 3D (o plano azul do datum) ou limpa (`null`). O datum é refeito só quando o que ele desenha
   * muda (nível selecionado, níveis, caixa da obra, tema ou visibilidade — ver `assinaturaDosNiveis`). É chamado no
   * clique do 3D e também a cada quadro da vista, então o caminho sem mudança tem de ser barato.
   */
  selecionarNivel(p: Project, levelId: Id | null): void {
    // Atalho do quadro a quadro: mesmo projeto, mesmo nível e datum montado (o que a vista passa sem parar).
    if (this.niveisAssinatura !== null && this.projeto === p && this.selectedLevel === levelId) return;
    this.selectedLevel = levelId;
    this.atualizarNiveis(p);
  }

  /**
   * Refaz o datum dos níveis só quando a assinatura muda. Sem isso, cada fatia da montagem (e cada atualização do
   * projeto) refaria as linhas, as bolhas, os textos e o plano de seleção de todos os níveis.
   */
  private atualizarNiveis(p: Project): void {
    const assinatura = this.assinaturaDosNiveis(p);
    if (assinatura === this.niveisAssinatura) return;
    this.reconstruirNiveis(p, assinatura);
  }

  /**
   * Assinatura barata do que o datum desenha: ids, nomes e cotas dos níveis, a caixa das linhas do datum (`levelProjectBox` com `LEVEL_LINE_OFFSET`), o
   * nível selecionado, o tema e o mostrar/ocultar níveis. Tudo o mais que `update` recebe fica de fora.
   */
  private assinaturaDosNiveis(p: Project): string {
    const b = levelProjectBox(p, LEVEL_LINE_OFFSET);
    const niveis = p.levels.map((l) => `${l.id}\u0001${l.name}\u0001${l.elevation}`).join('\u0002');
    return [
      niveis,
      b.minX,
      b.minY,
      b.maxX,
      b.maxY,
      this.selectedLevel ?? '-',
      this.frame.dark ? 'escuro' : 'claro',
      this.frame.view.showLevels !== false ? 'visiveis' : 'ocultos',
    ].join('|');
  }

  /**
   * Refaz o datum dos níveis para o projeto e o nível selecionado guardados. `showLevels` desligado deixa o grupo vazio
   * (nada é adicionado); o picking e o toggle acham o grupo por `userData.levels`.
   */
  private reconstruirNiveis(p: Project, assinatura: string): void {
    this.liberarNiveis();
    this.niveisAssinatura = assinatura;
    if (this.frame.view.showLevels === false) return;
    const grupo = buildLevels(p, this.selectedLevel, this.frame.dark);
    grupo.userData = { ...grupo.userData, levels: true };
    this.niveis3d.add(grupo);
    this.niveis = grupo;
    this.layoutNiveis();
  }

  /** Libera geometrias, materiais e texturas do datum anterior; o grupo contêiner continua na cena (vazio). */
  private liberarNiveis(): void {
    if (this.niveis) disposeLevels(this.niveis);
    this.niveis = null;
    this.niveis3d.clear();
    this.niveis3d.userData = { levels: true };
  }

  /**
   * Recalcula o datum para a câmera atual. Roda a cada quadro (no `antesDeDesenhar`) para a bolha ficar sempre à
   * esquerda e o conjunto atrás/à esquerda da obra; a escolha do lado e da ponta tem histerese (ver `layoutLevels`).
   */
  private layoutNiveis(): void {
    if (!this.niveis) return;
    const { toCamera } = cameraBasis(this.orbit.azimuth, this.orbit.elevation);
    layoutLevels(this.niveis, this.orbit.camera, toCamera.clone().negate());
  }

  /** Faixas verticais da cena (culling por frustum) e quantas existem agora. */
  get faixas(): readonly Faixa3D[] {
    return this.lotes.faixas;
  }

  /** Último orçamento de sombra aplicado (null antes do primeiro passe de sombra). */
  get orcamentoDeSombra() {
    return this.sombras.ultima;
  }

  /** Enquadramento atual da câmera do sol (nitidez da sombra: metros por texel). */
  get enquadramentoSombra() {
    return this.sombras.enquadramento;
  }

  /** Diagnóstico de precisão da câmera ativa: planos, resolução de profundidade e profundidade reversa. */
  get precisao(): DiagnosticoProfundidade {
    return diagnosticarProfundidade(this.orbit.camera, BITS_PROFUNDIDADE);
  }

  /** Diagnóstico de rebase de origem (RTC) para o modelo atual. */
  get origem(): DiagnosticoOrigem {
    return diagnosticarOrigem(this.boxCache.isEmpty() ? null : this.boxCache);
  }

  /** Atualiza a camada de placas: geometrias locais compartilhadas por resolução e só a instância alterada refeita. */
  private atualizarPlacas(p: Project, levels: readonly ResolvedLevel[], opt: Scene3DOptions): void {
    const view = this.frame.view;
    const chaveFrame = JSON.stringify([opt.dark, this.frame.edges, this.frame.shadows, view.style, view.overrides]);
    const materialBaseOf = (id: Id): Material | undefined => {
      return materialDaCena(p.materials, id) ?? MATERIAIS_DE_COMPONENTE[id] ?? materialDoCatalogoUnico(id);
    };
    const materialOf = (id: Id): Material | undefined => {
      const mapa = lerMapeamento(id);
      if (mapa !== null) {
        const base = materialBaseOf(mapa.base);
        return base === undefined ? undefined : materialComMapeamento(base, mapa.mapeamento, id);
      }
      const veio = lerVeio(id);
      if (veio === null) return materialBaseOf(id);
      const base = materialBaseOf(veio.base);
      return base === undefined ? undefined : materialComVeio(base, veio.tipo, veio.variante, id);
    };
    this.placas.atualizar(p, {
      view,
      levels,
      ocultos: this.ocultos,
      revelados: this.revelados,
      halftoneCats: this.halftoneCats,
      chaveFrame,
      edges: this.frame.edges,
      shadows: this.frame.shadows,
      wireframe: view.style === 'wireframe',
      mats: this.mats,
      materialOf,
    });
  }

  /**
   * Monta as malhas de um nível: pisos, lajes, telhados, beirais, paredes, escadas e esquadrias. O grupo e as peças de
   * picking ficam na entrada, com as chaves de material que o nível usou (para o reuso as marcar de novo).
   */
  private montarNivel(p: Project, lv0: ResolvedLevel, chave: string, escadas: Escadas, rampas: Rampas): EntradaNivel {
    const view = this.frame.view;
    const shown = (c: GraphicsCategory): boolean => view.overrides[c].visible;
    const grupo = new THREE.Group();
    grupo.userData = { levelId: lv0.levelId };
    const picks: PickSource[] = [];
    const mats = new Set<string>();
    const picksAnt = this.picks;
    const matsAnt = this.mats.noNivel;
    this.picks = picks;
    this.mats.noNivel = mats;
    // Exibição parcial (decisão 0015 §2.5): as camadas de parede são filtradas antes dos sólidos e das aberturas.
    const lvBase = applyPartialStructure(p, lv0, view.partialStructure);
    // Hide in View: a parede oculta sai antes dos sólidos e das aberturas (a chave do nível já muda com o conjunto). Pisos,
    // lajes, forros, telhados, escadas, rampas e genéricos são filtrados por id nas listas resolvidas logo abaixo.
    const lv = filtrarParedesDoNivel(lvBase, (id) => !this.ocultos.has(id));
    const oculto = (id: Id): boolean => this.ocultos.has(id);
    // Revelado e oculto ao mesmo tempo: o oculto vence (o resolvedor de visibilidade não produz os dois).
    const revelado = (id: Id): boolean => this.revelados.has(id) && !this.ocultos.has(id);
    // Projetos com `elements` filtrado, só para os construtores que varrem o projeto (genéricos e CAD).
    const pGen = this.semOcultos ?? p;
    // Pisos, lajes e telhados do nível: uma malha por material, com os furos e as inclinações (D2); o beiral (C5) à parte.
    // Categoria oculta: não gera as malhas dela (decisão 0015 §2.4).
    const roofs = shown('roof') ? resolveRoofs(p, lv.levelId).filter((r) => !oculto(r.roofId)) : [];
    const eave = buildEaveSolids(p, roofs);
    // Junção do nível sobre o projeto reduzido (a mesma redução da planta, `projetoDaJuncao`): o resultado é o do projeto inteiro.
    const juncao = junctionLevel(this.reduzirJuncao ? projetoDaJuncao(p, lv.levelId) : p, lv.levelId);
    // Escadas do nível (decisão 0011 §1): uma malha por material do tipo; escada com erro não gera malha. A chegada
    // monolítica termina na face inferior da laje que cobre o último espelho (decisão 0012 §2, `stairArrivalTop`); sem
    // laje nem piso sobre o último espelho, fecha no próprio nível (`topZ`), flush com o piso do nível de cima.
    // Paredes com a junção (0023 F4): cada faixa é extrudada só nas partes que sobram dela, como o corte e a planta. As camadas
    // de prismas retangulares viram caixas instanciadas (`paredesInstanciadas3d.ts`); o resto segue como geometria.
    const caixas = this.instanciar ? new CaixasDoNivel() : null;
    const paredes = !shown('wall') ? { batches: [], caixas: [], arestas: [], arestasPorParede: new Map<Id, number[]>() } : caixas ? buildLevelSolidsComCaixas(lv, juncao, this.frame.edges, p) : { batches: buildLevelSolids(lv, juncao, p).batches, caixas: [], arestas: [], arestasPorParede: new Map<Id, number[]>() };
    for (const c of paredes.caixas) caixas?.adicionar('wall', c.materialId, c.wallId, c.matriz, false);
    caixas?.adicionarArestas(paredes.arestas);
    const floors = shown('floor') ? resolveFloors(p, lv.levelId).filter((f) => !oculto(f.floorId)) : [];
    // Forro, rampa, pilar, viga, sapata e componentes têm categoria própria (adendo 2 do ADR 0060): ocultar `floor`,
    // `stair`, `wall`, `slab` ou `generic` não os leva junto.
    const ceilings = shown('ceiling') ? resolveCeilings(p, lv.levelId).filter((c) => !oculto(c.ceilingId)) : [];
    const slabs = shown('slab') ? resolveSlabs(p, lv.levelId).filter((s) => !oculto(s.slabId)) : [];
    const escadasNivel = shown('stair') ? escadas.filter((s) => s.levelId === lv.levelId && !oculto(s.id)) : [];
    const rampasNivel = shown('ramp') ? rampas.filter((r) => r.levelId === lv.levelId && !oculto(r.id)) : [];
    // Genéricos: o lote continua na categoria `generic` (malha soldada, chapada), mas a ocultação por categoria segue
    // `categoriaDoElemento` — no importado do IFC a categoria vem da classe de origem (adendo 3 do ADR 0060, fase 7),
    // então ocultar a categoria da instalação esconde tubo/duto/cabo e deixa o proxy com o CAD.
    const genericoVisivel = (e: Generic): boolean => {
      const c = categoriaDoElemento(e, p);
      return c === null || shown(c);
    };
    const genericos = buildGenericSolids(pGen, lv.levelId, genericoVisivel);
    // Componentes: cada lote já sai com a categoria da disciplina da família; só os visíveis nesta vista entram.
    // As placas têm camada própria (`placas3d.ts`) e não entram no lote do nível.
    const pComponentes = semComponentesPlaca(pGen);
    const planoLod = this.lodPlanos.get(lv.levelId);
    const componentes = buildComponentSolids(pComponentes, lv.levelId, planoLod && planoLod.simples.size > 0 ? { lodSimples: planoLod.simples } : undefined).filter((b) => shown(b.category));
    if (shown('component')) this.moveis.montar(grupo, this.mats, p, lv.levelId, this.frame.shadows, this.ocultos);
    const batches: LoteSolido[] = [
      ...paredes.batches,
      ...buildFloorSolids(floors, juncao, p),
      ...buildCeilingSolids(ceilings),
      ...buildSlabSolids(slabs, juncao, p),
      ...(shown('pool') ? buildPoolSolids(p, lv.levelId, oculto) : []),
      ...(shown('brise') ? buildBriseSolids(p, lv.levelId, oculto) : []),
      ...buildRoofSolids(roofs),
      ...eave.batches,
      ...buildStairSolids(escadasNivel, (s) => stairArrivalTop(p, s).top),
      ...buildRampSolids(rampasNivel),
      ...genericos,
      ...buildStructuralSolids(p, lv.levelId, oculto).filter((b) => shown(b.category)),
      ...componentes,
    ];
    // Reveal: o modelo normal continua desenhado; os elementos revelados ganham só as arestas azuis (sem preenchimento).
    // As paredes em caixas usam as arestas da união das caixas; o resto usa as arestas dos sólidos, no mesmo ângulo.
    const bordas: number[] = [];
    // Orçamento de arestas dos genéricos decidido pelo projeto inteiro (não por nível): igual em todos os níveis.
    const semGenericos = genericosAcimaDoOrcamento(p.elements);
    const arestasDe = (lotes: readonly LoteSolido[]): void => {
      const g = arestasDosLotes(lotes, EDGE_ANGLE, semGenericos);
      if (!g) return;
      for (const x of g.getAttribute('position').array) bordas.push(x);
      g.dispose();
    };
    if (this.revelados.size) {
      // Paredes reveladas: o mesmo construtor das caixas, com as arestas da união (sem as juntas entre peças da camada).
      const revParedes = Object.values(lv.walls).filter((w) => revelado(w.wallId));
      if (shown('wall') && revParedes.length) {
        const pr = buildLevelSolidsComCaixas(filtrarParedesDoNivel(lv, revelado), juncao, true);
        bordas.push(...pr.arestas);
        arestasDe(pr.batches);
      }
      const revPisos = floors.filter((f) => revelado(f.floorId));
      if (revPisos.length) arestasDe(buildFloorSolids(revPisos, juncao));
      const revForros = ceilings.filter((c) => revelado(c.ceilingId));
      if (revForros.length) arestasDe(buildCeilingSolids(revForros));
      const revLajes = slabs.filter((s) => revelado(s.slabId));
      if (revLajes.length) arestasDe(buildSlabSolids(revLajes, juncao));
      const revTelhados = roofs.filter((r) => revelado(r.roofId));
      if (revTelhados.length) {
        arestasDe(buildRoofSolids(revTelhados));
        arestasDe(buildEaveSolids(p, revTelhados).batches);
      }
      const revEscadas = escadasNivel.filter((s) => revelado(s.id));
      if (revEscadas.length) arestasDe(buildStairSolids(revEscadas, (s) => stairArrivalTop(p, s).top));
      const revRampas = rampasNivel.filter((r) => revelado(r.id));
      if (revRampas.length) arestasDe(buildRampSolids(revRampas));
      const revBrises = Object.values(p.elements).filter((e) => e.kind === 'brise' && e.levelId === lv.levelId && revelado(e.id));
      if (revBrises.length) {
        const idsRevelados = new Set(revBrises.map((e) => e.id));
        arestasDe(buildBriseSolids(p, lv.levelId, (id) => !idsRevelados.has(id)));
      }
      arestasDe(buildGenericSolids(this.soRevelados ?? p, lv.levelId, genericoVisivel));
      const revEstrutural = buildStructuralSolids(p, lv.levelId, (id) => !revelado(id)).filter((b) => shown(b.category));
      if (revEstrutural.length) arestasDe(revEstrutural);
      const revComponentes = buildComponentSolids(semComponentesPlaca(this.soRevelados ?? p), lv.levelId).filter((b) => shown(b.category));
      if (revComponentes.length) arestasDe(revComponentes);
    }
    const materialBaseOf = (id: Id): Material | undefined => {
      return materialDaCena(p.materials, id) ?? eave.materials[id] ?? MATERIAIS_DE_COMPONENTE[id] ?? materialDoCatalogoUnico(id);
    };
    const materialOf = (id: Id): Material | undefined => {
      const mapa = lerMapeamento(id);
      if (mapa !== null) {
        const base = materialBaseOf(mapa.base);
        return base === undefined ? undefined : materialComMapeamento(base, mapa.mapeamento, id);
      }
      const veio = lerVeio(id);
      if (veio === null) return materialBaseOf(id);
      const base = materialBaseOf(veio.base);
      return base === undefined ? undefined : materialComVeio(base, veio.tipo, veio.variante, id);
    };
    // Caminho de referência (`instanciar: false`): cada nível tem as suas malhas. Caminho padrão: os sólidos vão para os
    // lotes globais por categoria/material (o gestor de GPU os junta e atualiza por faixa).
    const lotes: LoteSolido[] = [];
    // Prismas das esquadrias (batente em L): como as caixas das esquadrias, só têm arestas nos estilos de linhas (igual ao caminho de geometria).
    const prismasSemArestas = new Set<LoteSolido>();
    if (!this.instanciar) {
      // Lotes do nível juntados por categoria e material: uma malha por grupo (ver `lotesMalha3d.ts`).
      this.desenharLotes(grupo, batches, this.frame.edges, materialOf, [], semGenericos);
    } else {
      // Meio-tom continua desenhado (a geometria e o material), mas sem faixas: não seleciona no 3D.
      for (const b of batches) lotes.push(this.halftoneCats.has(b.category) ? { ...b, ids: [] } : b);
      for (const b of batches) this.mats.face(materialOf(b.materialId), b.category);
    }
    // Esquadrias: cada uma tem o seu grupo (no vão); as peças fixas são juntadas por material dentro dele, e a folha aberta
    // fica no pivô da dobradiça.
    for (const w of wallsOnLevel(p, lv.levelId)) {
      // A visibilidade da esquadria é dela (`oculto(o.id)`): a parede oculta não leva as aberturas junto.
      const f = frameOfWall(p, w.id);
      if (!f) continue;
      for (const o of openingsOfWall(p, w.id)) {
        if (oculto(o.id)) continue;
        // Base e altura resolvidas (paredes anexadas a pisos mudam de cota); sem resolução, as do modelo.
        const rw = lvBase.walls[w.id];
        const baseZ = rw?.baseZ ?? wallBaseElevation(p, w);
        const altura = rw?.height ?? wallHeight(p, w);
        const linhas = isLineStyle(view.style);
        // Reveal da esquadria: o mesmo contorno azul, das caixas/prismas da montagem (sem preenchimento).
        if (revelado(o.id)) this.bordasDaAbertura(p, o, f, baseZ, altura, view, bordas);
        if (caixas) {
          // Esquadria em caixas instanciadas: as peças em caixa viram instâncias; as peças com seção (batente em L)
          // viram prismas nos lotes de geometria. As arestas do alizar saem da silhueta do grupo, sem as juntas internas.
          const a = caixasEPrismasDaAbertura(p, o, f, baseZ, altura, view);
          if (!a) continue;
          const grupos = new Map<string, number[]>();
          for (const c of a.caixas) {
            caixas.adicionar(o.kind, c.materialId, o.id, c.matriz, linhas && !c.group);
            if (linhas && c.group) {
              const arr = grupos.get(c.group) ?? [];
              for (let i = 0; i < 16; i++) arr.push(c.matriz[i]!);
              grupos.set(c.group, arr);
            }
          }
          for (const pr of a.prismas) {
            const lote = loteDeGeometria(pr.geometry, pr.materialId, o.kind, o.id);
            if (this.halftoneCats.has(o.kind)) lote.ids = [];
            lotes.push(lote);
            if (!linhas) prismasSemArestas.add(lote);
            this.mats.face(materialNoProjeto(p.materials, pr.materialId), o.kind);
          }
          for (const matrizes of grupos.values()) caixas.adicionarArestas(arestasDaSilhuetaDeCaixas(matrizes));
          continue;
        }
        const m = montarAbertura(p, o, f, baseZ, altura, view, linhas, (parent, geo, mat, cat, edges, ranges) => this.draw(parent, geo, mat, cat, edges, ranges));
        if (!m) continue;
        this.desenharLotes(m.grupo, m.lotes, linhas, materialOf, m.arestasGrupos);
        m.grupo.traverse((c) => {
          c.userData.elementId = o.id;
        });
        grupo.add(m.grupo);
      }
    }
    // Linhas do CAD importado do nível (categoria "genérica"): segmentos com a cor ACI da entidade/camada, na cota do
    // nível mais o deslocamento do desenho. São linhas: não entram nas sombras nem nas arestas dos sólidos.
    if (shown('generic')) {
      const cota = p.levels.find((l) => l.id === lv0.levelId)?.elevation ?? 0;
      const cad = buildCadLines(pGen, lv0.levelId, cota);
      if (cad) grupo.add(cad);
    }
    // Contorno azul do Reveal: uma linha só por nível, no grupo (o cache e o `dispose` a levam junto). `renderOrder` alto
    // para as arestas vencerem as faces coplanares na ordenação; sem preenchimento, o modelo normal continua visível.
    if (bordas.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bordas, 3));
      const linhasReveladas = new THREE.LineSegments(geo, this.materialDoReveal());
      linhasReveladas.renderOrder = 8;
      linhasReveladas.userData = { reveal: true };
      grupo.add(linhasReveladas);
    }
    // Malhas de picking (invisíveis) e arestas das caixas: no grupo do nível, para o cache, o picking e o realce as acharem.
    const montadas = caixas?.montar(grupo, this.mats.cached('pick', () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })));
    this.limparFaixasDeMeioTom(grupo);
    let arestasSolidas: Float32Array | undefined;
    let arestas: Float32Array | undefined;
    if (this.instanciar) {
      for (const c of montadas?.colecoes ?? []) this.mats.face(materialNoProjeto(p.materials, c.materialId), c.categoria);
      if (this.frame.edges) {
        this.mats.edge();
        if (lotes.length) {
          const g = arestasDosLotes(prismasSemArestas.size ? lotes.filter((l) => !prismasSemArestas.has(l)) : lotes, EDGE_ANGLE, semGenericos);
          if (g) {
            arestasSolidas = Float32Array.from(g.getAttribute('position').array);
            g.dispose();
          }
        }
      }
      const arestasCaixas = montadas?.arestas;
      if (arestasSolidas?.length && arestasCaixas?.length) {
        arestas = new Float32Array(arestasSolidas.length + arestasCaixas.length);
        arestas.set(arestasSolidas, 0);
        arestas.set(arestasCaixas, arestasSolidas.length);
      } else {
        arestas = arestasSolidas?.length ? arestasSolidas : arestasCaixas?.length ? arestasCaixas : undefined;
      }
    }
    this.picks = picksAnt;
    this.mats.noNivel = matsAnt;
    const bytes = bytesDeNivel(grupo, picks, montadas?.colecoes, montadas?.arestas, this.instanciar ? lotes : [], arestasSolidas);
    const bytesExtrasArestas = arestas && arestas !== arestasSolidas && arestas !== montadas?.arestas ? arestas.byteLength : 0;
    return {
      levelId: lv0.levelId,
      chave,
      grupo,
      picks,
      mats: [...mats],
      bytes: bytes + bytesExtrasArestas,
      ...(montadas ? { instancias: montadas.colecoes, arestasCaixas: montadas.arestas, arestasParedes: paredes.arestasPorParede } : {}),
      ...(this.instanciar ? { lotes, materiais: eave.materials, ...(arestasSolidas ? { arestasSolidas } : {}), ...(arestas ? { arestas } : {}) } : {}),
    };
  }

  /**
   * Arestas azuis de uma esquadria revelada (Reveal): as caixas e os prismas da mesma montagem normal, só o contorno.
   * A geometria dos prismas é desta chamada (as caixas vão por matriz) e é liberada aqui.
   */
  private bordasDaAbertura(
    p: Project,
    o: Opening,
    f: NonNullable<ReturnType<typeof frameOfWall>>,
    baseZ: number,
    altura: number,
    view: View3DSettings,
    saida: number[],
  ): void {
    const a = caixasEPrismasDaAbertura(p, o, f, baseZ, altura, view);
    if (!a) return;
    for (const c of a.caixas) arestasDasCaixas(c.matriz, saida);
    for (const pr of a.prismas) {
      const g = new THREE.EdgesGeometry(pr.geometry, EDGE_ANGLE);
      for (const x of g.getAttribute('position').array) saida.push(x);
      g.dispose();
      pr.geometry.dispose();
    }
  }

  /**
   * Desenha lotes do nível juntados por categoria e material (ver `lotesMalha3d.ts`): uma malha por grupo, com as faixas de
   * elemento deslocadas (picking e realce continuam por triângulo). As arestas de todos os lotes saem numa linha só, com o
   * mesmo ângulo de antes, e só quando `edges`.
   */
  private desenharLotes(parent: THREE.Object3D, lotes: LoteSolido[], edges: boolean, materialOf: (id: Id) => Material | undefined, arestasGrupos: readonly number[] = [], semGenericos?: boolean): void {
    for (const b of juntarLotes(lotes)) this.draw(parent, geometriaDoLote(b), materialOf(b.materialId), b.category, false, b.ids);
    // Peças de um grupo físico desenham uma silhueta só: as arestas internas do grupo não entram na linha.
    const arestas = edges ? arestasDosLotes(lotes.filter((b) => !b.group), EDGE_ANGLE, semGenericos) : null;
    if (arestas) parent.add(new THREE.LineSegments(arestas, this.mats.edge()));
    if (edges && arestasGrupos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arestasGrupos, 3));
      parent.add(new THREE.LineSegments(g, this.mats.edge()));
    }
  }

  bounds(): THREE.Box3 {
    return this.boxCache;
  }

  /** Bytes estimados das malhas guardadas no cache por nível (conta contra o teto). */
  get memoriaMalhas(): number {
    return this.cache.total;
  }

  /** Bytes estimados dos buffers globais na GPU (lotes, instâncias e arestas das faixas). */
  get memoriaGpu(): number {
    return this.lotes.bytes;
  }

  /** Orçamento de VRAM contábil da cena (teto e usado; um só para todas as faixas). */
  get orcamentoVram(): { usado: number; teto: number; excedido: boolean } {
    return { usado: this.lotes.orcamento.usado, teto: this.lotes.orcamento.teto, excedido: this.lotes.orcamento.excedido };
  }

  /** Caixa delimitadora (mundo) dos elementos dados (seleção), ou null se vazia/não encontrada. */
  selectionBounds(ids: readonly Id[]): THREE.Box3 | null {
    // Cortina: o InstancedMesh não tem faixas por elemento; a caixa de cada cortina vem do próprio lote.
    let box = caixaDaSelecao(this.model, ids);
    for (const g of this.cortinaNaCena) {
      for (const id of ids) {
        const c = g.caixas.get(id);
        if (c) (box ??= new THREE.Box3()).union(c);
      }
    }
    return box;
  }

  /**
   * Modo de apresentação do render ao vivo: esconde o que é de edição (datum dos níveis, grade, picking, realces e
   * eixos da origem) e deixa só a construção do usuário. O chão e o modelo continuam. `false` devolve a visibilidade.
   */
  modoApresentacao(ligado: boolean): void {
    const partes = [
      this.niveis3d,
      this.grid,
      this.pickLayer,
      this.realces.camada,
      this.realceCortina.camada,
      this.realceSub.camada,
      this.setasDirecao.camada,
      this.eixosOrigem.group,
      this.lote3d,
    ];
    for (const o of partes) o.visible = !ligado;
  }

  /** Enquadra a câmera orbital pela caixa das cotas e da extensão do projeto antes da primeira montagem de malhas. */
  enquadrarProjeto(p: Project): void {
    if (p.levels.length === 0) return;
    const b = levelProjectBox(p, LEVEL_LINE_OFFSET);
    const cotas = p.levels.map((l) => l.elevation);
    const caixa = new THREE.Box3(
      new THREE.Vector3(b.minX - MARGEM_ENQUADRAMENTO_NIVEIS, b.minY - MARGEM_ENQUADRAMENTO_NIVEIS, Math.min(...cotas)),
      new THREE.Vector3(b.maxX + MARGEM_ENQUADRAMENTO_NIVEIS, b.maxY + MARGEM_ENQUADRAMENTO_NIVEIS, Math.max(...cotas)),
    );
    this.orbit.fit(caixa);
    this.lodDistancia = this.orbit.distance;
  }

  fit(): void {
    if (this.caixaEnquadramento.isEmpty()) {
      this.orbit.target.set(0, 0, 1);
      this.orbit.distance = 14;
      this.orbit.apply();
    } else this.orbit.fit(this.caixaEnquadramento);
  }

  dispose(): void {
    if (this.lodTimer) {
      clearTimeout(this.lodTimer);
      this.lodTimer = null;
    }
    this.moveis.dispose();
    this.ultimaAtualizacao = null;
    this.placas.dispose();
    this.pisoAntiderrapante.dispose();
    this.detach();
    this.liberarNiveis();
    this.niveisAssinatura = null;
    this.faixasDeSombra = [];
    this.ocultos = NADA;
    this.revelados = NADA;
    this.halftoneCats = new Set();
    this.semOcultos = null;
    this.soRevelados = null;
    this.lotes.dispose();
    this.caixaUnitaria.dispose();
    this.realces.soltarTodos();
    for (const g of this.guardaCorpoNaCena) this.liberarGuardaCorpo(g);
    this.guardaCorpoNaCena = [];
    for (const g of this.massaNaCena) this.liberarMassa(g);
    this.massaNaCena = [];
    this.vegetacao.dispose();
    this.massas.limpar();
    for (const g of this.cortinaNaCena) this.liberarCortina(g);
    this.cortinaNaCena = [];
    for (const g of this.terrenoNaCena) this.liberarTerreno(g);
    this.terrenoNaCena = [];
    for (const filho of [...this.lote3d.children]) {
      (filho as THREE.LineSegments).geometry?.dispose();
      this.lote3d.remove(filho);
    }
    this.grupoRealceCortina = [];
    this.realceCortina.dispose();
    this.realceSub.dispose();
    this.setasDirecao.dispose();
    const todas = new Set([...this.cenaNiveis, ...this.cache.limpar()]);
    this.cenaNiveis = [];
    for (const e of todas) disposeNivel(e);
    this.definirTranslucidezDoModelo(false);
    this.mats.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
    this.eixosOrigem.dispose();
    this.sobreposicoesPlugin.dispose();
    this.fonteSobreposicoes = null;
    this.armaduras.dispose();
    this.modoArmaduras = 'off';
  }
}
