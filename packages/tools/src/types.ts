import type { DimRef, TempDim } from './dims/types.ts';
import type { HostedLoss } from './hostedLoss.ts';
import type { Vec2 } from '@hestia/geom';
import type { ParedeSubelementos, SectionResult } from '@hestia/engine';
import type { BeamJustify, Command, Id, LocationLine, Project, SectionAnnotations, SubelementoCortina } from '@hestia/model';
import type { InferContext } from './infer.ts';
import type { StairToolOptions, StairTone } from './stairSketchState.ts';
import type { StairRunToolOptions } from './stairRunPlan.ts';
import type { RampToolOptions } from './rampOptions.ts';
import type { StructuralAnchorPreset } from './structuralPresets.ts';
import type { Lang } from './i18n.ts';
import type { ModoMassa, PerfilTipo } from './massToolOpcoes.ts';
import type { OrigemDoTraco } from './tuboOrigem.ts';

export type SnapKind = 'endpoint' | 'face' | 'core' | 'midpoint' | 'intersection' | 'perpendicular' | 'nearest' | 'alignment' | 'ortho' | 'polar' | 'grid' | 'center' | 'tangent' | 'topFace' | 'contour' | 'none';

export interface Guide {
  from: Vec2;
  to: Vec2;
  kind: 'alignment' | 'ortho' | 'polar' | 'perpendicular';
}

export interface Inference {
  point: Vec2;
  kind: SnapKind;
  guides: Guide[];
  /** Parede sobre a qual o cursor está (para portas e janelas). */
  hostId?: Id;
  /** Cota z absoluta (m) do ponto capturado: face superior da parede (`topFace` em planta) ou curva de nível (`contour`). */
  z?: number;
}

/** Tom da prévia: os da escada, o de erro (abertura sem espaço, em vermelho) e os da cobertura do preventivo (M94: verde alcançado, vermelho não alcançado). */
export type PreviewTone = StairTone | 'invalid' | 'covered' | 'uncovered' | 'suggested' | 'reached' | 'balanco';

/** O que a ferramenta mostra antes do clique (docs/03 §5: pré-visualização sempre). */
export type PreviewItem =
  /** `halo`: linha de cota do Medir, mais grossa e com contorno claro por baixo (legível sobre hachura de parede). */
  | { kind: 'line'; a: Vec2; b: Vec2; dashed?: boolean; tone?: PreviewTone; halo?: boolean }
  | { kind: 'polygon'; ring: Vec2[]; dashed?: boolean; tone?: PreviewTone }
  | { kind: 'wallBand'; a: Vec2; b: Vec2; thickness: number; sMid: number; sag?: number }
  | { kind: 'label'; at: Vec2; text: string; dimensionStyle?: boolean; rotation?: number }
  | { kind: 'point'; at: Vec2 }
  /** Alça de salto/vértice da linha de corte segmentada. */
  | { kind: 'sectionHandle'; at: Vec2 }
  | { kind: 'highlight'; ids: Id[] }
  /** Linha de corte ou elevação com a seta do lado de visão (a pré-visualização usa `dashed`). */
  | { kind: 'sectionLine'; a: Vec2; b: Vec2; vertices?: Vec2[]; dashed?: boolean; label?: string; elevation?: boolean };

/** Contexto de uma vista de corte/elevação para as ferramentas que também funcionam nela. */
export interface SectionToolContext {
  /** Vista ativa. */
  id: Id;
  /** Anotações atuais da vista; o conjunto é a fonte da verdade para as ferramentas de anotação. */
  annotations(): SectionAnnotations;
  /** Substitui o conjunto inteiro num único passo de desfazer. */
  setAnnotations(annotations: SectionAnnotations | undefined): void;
  /** Contexto de inferência em coordenadas (t, z) da seção, usando só o que está visível. */
  inferContext(extra?: Partial<InferContext>): InferContext;
  /** Geometria da linha de corte/elevação em planta (`a -> b`, profundidade `depth`). */
  line?: { a: Vec2; b: Vec2; depth: number };
  /** Verdadeiro quando a vista ativa é uma elevação (plano frontal). */
  elevation?: boolean;
  /** Resultado cacheado da seção ativa (geometria já ocluída/visível), em (t,z). */
  result(): SectionResult;
  /** Elementos ocultos nesta vista (Hide in View, isolar, categorias): não são alvo de clique nem de alinhamento. Ausente = nenhum. */
  hidden?(): ReadonlySet<Id>;
}

export interface ToolEnv {
  project(): Project;
  /** Presente quando a vista ativa é um corte/elevação; ausente na planta e no 3D. */
  section?(): SectionToolContext | null;
  /** A vista ativa é um corte/elevação, mesmo que o cálculo (worker) ainda não tenha terminado. Escolhe a ferramenta certa. */
  isSectionView?(): boolean;
  /** A vista ativa é o 3D (para a ajuda da ferramenta ser a do 3D, não a da planta). Ausente = planta. */
  is3dView?(): boolean;
  levelId(): Id;
  selection(): Id[];
  setSelection(ids: Id[]): void;
  exec(cmd: Command): void;
  /** `session`: chave da sessão da ferramenta; transações da mesma sessão viram um só passo de desfazer. */
  transaction(label: string, fn: () => void, session?: object): void;
  /** Metros por pixel na vista atual; usado para tolerâncias de clique. */
  metersPerPixel(): number;
  /**
   * Escala de impressão (1:N) da vista ativa: planta de piso, planta de área ou corte/elevação. É o que converte as
   * medidas de papel (cota, texto, marca) em metros do desenho, igual na tela, na prancha e no DXF. Ausente = 100.
   */
  viewScale?(): number;
  /** Elementos ocultos na planta atual (fora do intervalo de vista ou categoria oculta): não são alvo de captura (S-07). Ausente = nenhum. */
  hiddenInView?(): ReadonlySet<Id>;
  /**
   * Elementos em meio-tom na planta atual (tom `halftone` da disciplina): continuam capturáveis e servem de referência
   * de cota, mas não são selecionáveis por clique nem por caixa (decisão 0060 §4.1). Ausente = nenhum.
   */
  halftoneInView?(): ReadonlySet<Id>;
  /**
   * Elementos bloqueados por disciplina na vista ativa (plano de UX de 2026-11-23): visíveis e capturáveis, mas não
   * selecionáveis por clique, caixa ou filtro. Ausente = nenhum.
   */
  bloqueados?(): ReadonlySet<Id>;
  /**
   * Mensagem “Pertence a <disciplina>; …” para o elemento bloqueado, no idioma da interface. Ausente = sem mensagem.
   */
  mensagemBloqueado?(id: Id): string | null;
  /** Abre o traçado de Tubo ou Eletroduto na porta livre do componente `id` (Dividir com tê: o ramal). Ausente = só avisa. */
  abrirTracado?(componentId: Id): void;
  /** Abre o traçado já na porta escolhida (alça de ligação da peça selecionada), com o DN e a cota da porta. Ausente = só avisa. */
  iniciarTracadoEm?(origem: OrigemDoTraco): void;
  /** Alça de ligação: começa Tubo/Eletroduto na porta `ligacaoId` do componente; `destino` (arraste) já lança o primeiro trecho até lá. */
  iniciarTuboDaLigacao?(componentId: Id, ligacaoId: string, destino?: PointerInfo): void;
  /** Planta de área aberta na vista, quando a planta ativa é uma planta de área; null/ausente na planta de piso. */
  areaPlanId?(): Id | null;
  /**
   * Planta de disciplina aberta na vista (`PlanView` adicional do nível), quando a planta ativa é uma; null/ausente na
   * planta padrão e na de área. É planta de piso: o modelo edita como na padrão, e só as anotações são da planta.
   */
  planViewId?(): Id | null;
  /** Pavimento de referência visível na planta (o de baixo, com Subpavimento ligado), ou null. A captura usa o que se vê. */
  underlayLevelId?(): Id | null;
  gridStep(): number;
  /** Mensagem da barra de status. */
  say(msg: string): void;
  /**
   * Alerta modal que o usuário precisa confirmar (OK). Ausente = só a barra de status.
   * `ids` são os elementos do conflito (decisão 0044: a parede que impede a operação), para a vista realçá-los.
   * A interface usa o diálogo; os testes podem capturar as mensagens.
   */
  alert?(message: string, ids?: readonly Id[]): void;
  /**
   * Confirma uma operação que deixaria aberturas fora da parede. Ausente = não pergunta (aplica e exclui).
   * Síncrono nos testes; na interface abre o diálogo e resolve quando o usuário escolhe.
   */
  confirmHostedLoss?(losses: readonly HostedLoss[], message: string): boolean | Promise<boolean>;
  /**
   * Pergunta de sim ou não genérica (ex.: fundir células vizinhas para caber uma porta). Ausente = recusa. Síncrono nos
   * testes; na interface abre o diálogo de confirmação e resolve quando o usuário escolhe.
   */
  confirm?(message: string): boolean | Promise<boolean>;
  /** Pede à interface para voltar à ferramenta de seleção. */
  done(): void;
  /** Troca para a ferramenta Porta, Janela ou Ligar a partir da ferramenta ativa. Ausente = a ferramenta só avisa. */
  trocarFerramenta?(id: 'door' | 'window' | 'ligar'): void;
  /** Abre uma vista de corte/elevação na área de desenho. Ausente = a interface não abre a vista sozinha. */
  openView?(id: Id): void;
  /** Ferramenta "Definir norte na planta": recebe o ângulo medido (graus) para reabrir a Localização preenchida. */
  definirNorteNaPlanta?(anguloGraus: number): void;
  /** Ferramenta "Definir norte na planta" cancelada: reabre a Localização sem mudar nada. */
  cancelarDefinirNorte?(): void;
  /** Ferramenta "Definir norte na planta": recebe o ângulo medido (graus) para reabrir a Localização preenchida. */
  definirNorteNaPlanta?(anguloGraus: number): void;
  /** Ferramenta "Definir norte na planta" cancelada (Esc): reabre a Localização sem mudar nada. */
  cancelarDefinirNorte?(): void;
  /** Opções vindas da barra de opções. */
  options(): ToolOptions;
  /** Altera opções da barra a partir da ferramenta (ex.: inclinação depois do Ajustar). Ausente = a ferramenta grava no objeto de `options()`. */
  setOptions?(patch: Partial<ToolOptions>): void;
  /**
   * Gravidade (ficha G1): cota do terreno proposto (z do projeto) no ponto, ou null (botão desligado, sem kernel ou fora do terreno).
   * É só o valor inicial do elemento no primeiro clique: sem vínculo. Ausente = sem gravidade.
   */
  cotaDoTerreno?(x: number, y: number): number | null;
  /** Idioma da interface: as mensagens traduzíveis das ferramentas (ex.: Matriz) saem nele. Ausente = português. */
  lang?(): Lang;
  /** Encaixe do arrasto de componentes pelo seletor da interface (`alt` solta tudo). Ausente = parede + vizinho, só o Alt solta. */
  opcoesEncaixe?(alt: boolean): { semEncaixe: boolean; encaixeVizinho: boolean };
  /** Subelementos (linhas, segmentos e células) de uma parede cortina, lidos da grade do kernel; null sem kernel ou se não for cortina. Ausente = nenhum. */
  subelementos?(wallId: Id): ParedeSubelementos | null;
  /** Subelemento de cortina escolhido com o Tab (null = a parede inteira). Ausente = sempre a parede. */
  subelemento?(): SubelementoCortina | null;
  setSubelemento?(sub: SubelementoCortina | null): void;
}

/** Tipo da ferramenta Matriz: linear (repete pelo espaçamento) ou radial (gira em torno de um centro). */
export type ArrayKind = 'linear' | 'radial';

/** "Mover para" da Matriz: Segundo (o valor vai do 1º ao 2º item) ou Último (vai do 1º ao último, dividido entre os itens). */
export type ArrayAnchor = 'second' | 'last';

/**
 * Modo do Aparar/Estender (Revit): 'canto' ajusta as duas paredes ao canto; 'unico' mantém a referência e muda só a
 * segunda parede; 'varios' acumula paredes com Shift e aplica todas na referência.
 */
export type TrimMode = 'canto' | 'unico' | 'varios';
export type SplitTuboInserir = 'luva' | 'uniao' | 'te' | 'livre';

/** Quais capturas estão ligadas (AutoCAD / Revit Snaps). */
export interface SnapOptions {
  /** Chave mestre: se falso, desativa todas as capturas temporariamente (AutoCAD F3 / Revit SO). */
  enabled?: boolean;
  grid: boolean;
  /** Eixo das paredes e arestas estruturais. */
  axis: boolean;
  /** Cantos, arestas e pontos médios das faces de acabamento (por dentro e por fora dos cômodos). */
  faces: boolean;
  /** Cantos e arestas das faces do núcleo. */
  core: boolean;
  intersections: boolean;
  perpendicular: boolean;
  /** Alinhamento dinâmico e ortogonal com outros pontos e eixos (AutoCAD F11 / Revit). */
  alignment: boolean;
  /** Captura de extremidades/vértices (AutoCAD Endpoint - quadrado). */
  endpoint?: boolean;
  /** Captura de pontos médios (AutoCAD Midpoint - triângulo). */
  midpoint?: boolean;
  /** Captura nos desenhos CAD importados (DXF): vértices, meios, pontos e cruzamentos das linhas. */
  cad?: boolean;
  /** Face superior das paredes (arestas e cantos do topo, com a cota z). Padrão: ligada; depende de Faces (e de Núcleo para o núcleo). */
  topFaces?: boolean;
}

export const DEFAULT_SNAP: SnapOptions = {
  enabled: true,
  // Grade desligada por padrão: a captura usa os pontos reais, e a grade entra só quando o usuário pede.
  grid: false,
  axis: true,
  faces: true,
  core: false,
  intersections: true,
  perpendicular: true,
  alignment: true,
  endpoint: true,
  midpoint: true,
  // O DXF importado serve de referência por padrão: é para isso que ele entra no projeto.
  cad: true,
  topFaces: true,
};

/** Padrões do "Desconectar": Mover e Espelhar acompanham a vizinha (falso) e Rotacionar é livre (verdadeiro). */
export const DEFAULT_DISJOIN = { move: false, rotate: true, mirror: false } as const;

/** Alinhar: feição inicial oferecida nas paredes (Faces, Eixos ou Núcleo). */
export type AlignPrefer = 'faces' | 'eixos' | 'nucleo';

/**
 * Grupo Orto/Polar (F8/F10): rastreamento angular global. `ortho` trava em 0°/90° e tem prioridade quando os dois estão
 * ligados; `polar` trava nos múltiplos de `polarIncrementDeg` (15° por padrão, aceita valores personalizados).
 */
export interface AngleMode {
  ortho: boolean;
  polar: boolean;
  polarIncrementDeg: number;
}

export type WallDrawShape =
  | 'line'
  | 'arc'
  | 'rect'
  | 'poly-inscribed'
  | 'poly-circumscribed'
  | 'circle'
  | 'arc-center'
  | 'arc-tangent'
  | 'ellipse';

export type BeamDrawShape =
  | 'line'
  | 'rect'
  | 'poly-inscribed'
  | 'poly-circumscribed'
  | 'circle'
  | 'arc'
  | 'arc-3pt'
  | 'arc-center'
  | 'arc-tangent'
  | 'ellipse'
  | 'pick-face';

export interface ToolOptions {
  /** Capturas ligadas; ausente = padrão. */
  snap?: SnapOptions;
  /** Plano de trabalho 3D (0.2.9): nível ativo (padrão), face sob o cursor ou outro nível. Ver `planoTrabalho3d.ts`. */
  plano3d?: import('./planoTrabalho3d.ts').ConfigPlano3D;
  /** Anexar topo/base: 'top' (padrão) ou 'base'. Lido pela ferramenta `attachroof` a cada aplicação. */
  attachKind?: 'top' | 'base';
  wallTypeId: Id;
  locationLine: LocationLine;
  wallHeight: number;
  /** Restrições padrão para paredes novas. `null` mantém o topo livre e usa `wallHeight`. */
  wallBaseOffset?: number;
  /** Restrição da base escolhida na criação (planta e 3D). Ausente/null = o nível do plano de trabalho (ativo, ou o do piso/face no 3D). */
  wallBaseLevelId?: Id | null;
  wallTopLevelId?: Id | null;
  wallTopOffset?: number;
  wallFlipped?: boolean;
  chain: boolean;
  /**
   * Forma da parede ao desenhar: reta, arco por três pontos, retângulo por dois cantos opostos, polígono regular
   * (centro + raio), círculo (centro + raio), elipse (centro, semieixo, ponto do outro semieixo) ou spline (pontos).
   */
  wallShape: 'line' | 'arc' | 'arc-center' | 'arc-tangent' | 'rect' | 'polygon' | 'circle' | 'ellipse' | 'spline';
  /** Polígono: número de lados (3 a 64; padrão 6) e se é circunscrito ao raio (padrão: inscrito). */
  wallPolygonSides?: number;
  wallPolygonCircumscribed?: boolean;
  /** Inclinação (graus, + = topo à esquerda de a→b) das paredes criadas; ausente = 0 (vertical). Limite e validação no modelo. */
  wallTilt?: number;
  /** Elipse e spline: tolerância do ajuste a arcos, em metros (padrão 0,005). */
  wallFitTol?: number;
  doorTypeId: Id;
  windowTypeId: Id;
  /** Porta/janela na cortina: "ajustar grade à porta" (`grid`, padrão: a esquadria tem o tamanho do tipo) ou "preencher célula" (`cell`: ela assume o tamanho da célula), e o alinhamento da grade. */
  curtainFit?: 'cell' | 'grid';
  curtainAlign?: 'center' | 'start' | 'end';
  openingFlipHand?: boolean;
  openingFlipFacing?: boolean;
  /** Sentido da abertura na colocação: pelo lado do cursor (padrão) ou manual (`openingFlipFacing`). */
  openingFacingMode?: 'cursor' | 'fixed';
  /** Com sentido pelo cursor: abre para o lado do cursor (padrão) ou para o lado oposto. */
  openingToward?: 'cursor' | 'away';
  /** Ponto do cursor na abertura: centro (padrão), ombreira da dobradiça ou ombreira do trinco. */
  openingAnchor?: 'center' | 'hinge' | 'latch';
  /** Folga (m) da borda da abertura até a face da parede perpendicular. Ausente = 0,10 m. */
  openingClear?: number;
  /** Etiquetar ao inserir (Revit: Tag on Placement): liga `settings.showOpeningTags` ao colocar. Ausente = ligado. */
  openingTagOnPlace?: boolean;
  openingSillOverride?: number | null;
  placementMark?: string;
  placementComments?: string;
  /**
   * Modo "clicar no ambiente" da ferramenta Componente (ficha M45): id do kit em colocação. Ausente = componente comum. O clique
   * dentro de um ambiente aplica o kit inteiro; R gira a prévia. As opções voltam a vazio ao sair da ferramenta.
   */
  kitAmbienteId?: string;
  /** Quartos de volta (0–3) da prévia do kit; R avança um. */
  kitGiros?: number;
  /** "Ligar à rede" escolhido na paleta do kit: o aplicador registrado pela interface liga os aparelhos criados (M13). */
  kitLigarAoAplicar?: boolean;
  roomName?: string;
  roomNumber?: string;
  roomHeightOffset?: number;
  roomCeilingHeight?: number;
  roomFloorFinish?: string;
  roomWallFinish?: string;
  roomCeilingFinish?: string;
  roomColor?: string;
  textHeight?: number;
  textRotation?: number;
  textWidth?: number;
  textLeader?: 'none' | 'straight' | 'elbow';
  textFamilyId?: Id | null;
  spotElevationFamilyId?: Id | null;
  spotCoordinateFamilyId?: Id | null;
  revisionCloudFamilyId?: Id | null;
  northArrowFamilyId?: Id | null;
  dimensionMode?: 'auto' | 'aligned' | 'horizontal' | 'vertical';
  dimensionString?: 'single' | 'continuous' | 'baseline';
  /** Família de cotas da cota nova (ausente/null = família padrão do projeto). */
  dimensionFamilyId?: Id | null;
  /** Último afastamento digitado/arrastado: a cota nova nasce nele (como no Revit). */
  dimensionOffset?: number;
  dimensionUnit?: 'm' | 'cm' | 'mm';
  dimensionPrecision?: 0 | 1 | 2 | 3;
  dimensionPrefix?: string;
  dimensionSuffix?: string;
  dimensionTextHeight?: number;
  dimensionTickStyle?: 'slash' | 'arrow' | 'dot';
  tagProperty?: 'type' | 'name' | 'mark' | 'level' | 'width' | 'height';
  /** Família das etiquetas novas (ausente = a padrão do projeto). */
  tagFamilyId?: Id;
  tagLeader?: boolean;
  tagOrientation?: 'horizontal' | 'vertical';
  regionMask?: boolean;
  regionColor?: string;
  /** Tipo (família) das regiões preenchidas novas (`Project.filledRegionTypes`); ausente = Sólida. */
  regionTypeId?: Id;
  /** Posição das regiões novas em relação ao modelo; ausente = na frente. */
  regionPosition?: 'front' | 'back';
  /** Estilo de linha (`Project.lineStyles`) das linhas de detalhe novas; ausente = Fina. */
  detailLineStyleId?: Id;
  /** Rótulo de comprimento das linhas novas: ausente herda do estilo. */
  detailLineShowLength?: boolean;
  detailLineShape?: WallDrawShape;
  /** Lados do polígono da linha de detalhe (3..64; padrão 6). */
  detailLinePolygonSides?: number;
  /** Topografia (curvas de nível): forma da galeria (ou 'spline'), flecha máxima da discretização (m) e lados do polígono. */
  terrainShape?: WallDrawShape | 'spline';
  terrainFlecha?: number;
  terrainPolygonSides?: number;
  columnTypeId?: Id;
  columnMode?: 'vertical' | 'slanted';
  columnDepthMode?: 'depth' | 'height';
  columnTopLevelId?: Id | null;
  columnBaseOffset?: number;
  columnTopOffset?: number;
  columnHeight?: number;
  columnRotation?: number;
  /** Ponto de ancoragem/lançamento em planta para colocação de pilares (centrado por padrão). */
  columnAnchor?: StructuralAnchorPreset;
  /** Vegetação (0.3.0): espécie e medidas da planta, mistura e regra do pincel, e a trepadeira. */
  plantaEspecieId?: string;
  plantaAltura?: number;
  plantaCopa?: number;
  plantaGiro?: number;
  /** Variar escala e giro a cada clique (padrão ligado). */
  plantaVariar?: boolean;
  pincelModo?: 'pintar' | 'borracha' | 'regiao' | 'cerca';
  pincelRaio?: number;
  pincelDensidade?: number;
  pincelMistura?: import('@hestia/model').ItemMisturaVegetacao[];
  pincelVariacaoEscala?: number;
  pincelVariacaoGiro?: number;
  pincelDistanciaMinima?: number;
  pincelPermitirConstrucao?: boolean;
  trepadeiraCobertura?: number;
  trepadeiraEspessura?: number;
  trepadeiraAltura?: number;
  beamTypeId?: Id;
  beamJustify?: BeamJustify;
  beamZOffset?: number;
  beamShape?: BeamDrawShape;
  footingTypeId?: Id;
  /** Ferramenta Estaca: tipo reutilizável, comprimento abaixo do topo (m), deslocamento de topo (m) e rotação. */
  pileTypeId?: Id;
  pileLengthM?: number;
  pileTopOffset?: number;
  pileRotation?: number;
  footingMode?: 'free' | 'atColumns';
  footingRotation?: number;
  footingHeightOffset?: number;
  footingEccentric?: boolean;
  footingEccentricityX?: number;
  footingEccentricityY?: number;
  /** Guarda-corpo: tipo usado pela ferramenta ao criar. Ausente = o padrão do projeto. */
  railingTypeId?: Id;
  /** Brise: tipo usado pela ferramenta ao criar. Ausente = o padrão do projeto. */
  briseTypeId?: Id;
  /** Ferramenta Laje: dividir o contorno pelas vigas do nível (ausente = ligado quando houver vigas no nível). */
  slabSplitByBeams?: boolean;
  /** Ferramenta Laje: modo "Clicar no vão" (ausente = desligado). */
  slabClickSpan?: boolean;
  orthoLock: boolean;
  /** Grupo Orto/Polar; ausente usa `orthoLock` para compatibilidade. */
  angleMode?: AngleMode;
  arrayCount: number;
  /** Matriz: linear (repete pelo espaçamento) ou radial (gira em torno de um centro). Ausente = linear. */
  arrayKind?: ArrayKind;
  /** Matriz radial: ângulo total em graus (positivo = anti-horário). Ausente = 360. */
  arrayAngle?: number;
  /** Matriz: "Mover para". Segundo = o espaçamento/ângulo é o do 1º ao 2º item; Último = o do 1º ao último. Ausente = Segundo. */
  arrayAnchor?: ArrayAnchor;
  /** Alinhar: qual feição da parede é a candidata inicial sob o cursor. Ausente = faces. */
  alignPrefer?: AlignPrefer;
  offsetDistance: number;
  /** Aparar/Estender: canto (duas paredes), um elemento (só a segunda muda) ou vários (Shift+clique). Ausente = vários. */
  trimMode?: TrimMode;
  /** Dividir sobre tubo ou eletroduto (ficha F6a): o que entra no corte. Ausente = luva. */
  splitTuboInserir?: SplitTuboInserir;
  rotateCopy: boolean;
  mirrorCopy: boolean;
  offsetCopy: boolean;
  /** Deslocar: "Cadeia" desloca todas as paredes ligadas (junção pair) à clicada, pelo mesmo lado, recalculando os cantos. Ausente = verdadeiro. */
  offsetChain?: boolean;
  /** Mover: "Desconectar" solta a ponta das vizinhas em vez de esticá-las. Ausente = falso (padrão do Revit). */
  moveDisjoin?: boolean;
  /** Rotacionar: "Desconectar" solta a ponta das vizinhas. Ausente = verdadeiro (giro livre). */
  rotateDisjoin?: boolean;
  /** Espelhar: "Desconectar" solta a ponta das vizinhas. Ausente = falso (a vizinha acompanha). */
  mirrorDisjoin?: boolean;
  floorTypeId: Id;
  /** Deslocamento do topo do piso em relação ao nível (m). */
  floorOffset: number;
  /** Estender até o núcleo (perímetro do piso): o contorno avança por baixo do reboco até a face do núcleo. Ausente = falso. */
  floorCore?: boolean;
  /** Piso, laje, forro e telhado no 3D: escolher paredes (o clique na parede acrescenta a face/eixo ao contorno). Ausente = falso. */
  outlinePickWalls?: boolean;
  /** Parede paralela: distância medida entre faces (padrão) ou entre eixos. */
  offsetFrom?: 'axis' | 'face';
  /** Tipo, deslocamento do topo (m) e inclinação (%) da ferramenta Laje e de "Definir inclinação". */
  slabTypeId: Id;
  slabOffset: number;
  slabSlopePercent: number;
  /** Forro: tipo e cota do topo (m, relativa ao nível). Ausentes = padrão (primeiro tipo, 2,60 m). */
  ceilingTypeId?: Id;
  ceilingOffset?: number;
  /** Telhado: tipo, inclinação (%), balanço do beiral (m) e cota do beiral (m, relativa ao nível). Ausentes = padrão. */
  roofTypeId?: Id;
  roofSlope?: number;
  roofOverhang?: number;
  /** Poço (abertura na laje/piso): níveis de base e de topo escolhidos na barra. Ausentes = o nível da face e o seguinte. */
  shaftBaseLevelId?: Id;
  shaftTopLevelId?: Id;
  /** Deslocamento do beiral (m). `null` = automático: altura da parede mais alta do nível, ou 2,8 m sem paredes. */
  roofOffset?: number | null;
  /** Grade (ferramenta `grid`): modo de desenho e tipo. Ausente = linha, primeiro tipo padrão. */
  grid?: GridToolOptions;
  /** Escada por croqui: tipo, sub-modo, primitiva, N para distribuir e cotas da criação. Ausente = padrão. */
  stair?: StairToolOptions;
  /** Escada reta, em L, em U ou com leque, criada pronta por cliques (ferramenta `stairrun`). Ausente = reta, 1,20 m, giro à esquerda. */
  stairRun?: StairRunToolOptions;
  /** Rampa (ferramenta `ramp`). Ausente = reta, modo comprimento e padrões do tipo. */
  ramp?: RampToolOptions;
  /** Piscina (ferramenta `pool`): tipo e forma pronta. Ausentes = primeiro tipo do projeto e retangular. */
  poolTypeId?: Id;
  poolShape?: 'rect' | 'lshape' | 'oval' | 'circle' | 'free';
  /** Massa (ferramenta `mass`): modo, perfil, altura (m) e lados do polígono. Ausente = padrões da ficha T1a (extrusão, círculo, 9 m, 6 lados). */
  mass?: { modo: ModoMassa; perfil: PerfilTipo; altura: number; lados: number };
  /** Componente (ferramenta `component`): família escolhida na barra de opções. Ausente = nenhuma. */
  componentFamilyId?: Id;
  /** Tipo da família (`null` = tipo padrão da família). */
  componentTypeId?: Id | null;
  /** Ajustes da inserção de UM componente por ação headless (cota, giro, espelho, marca e valores); ausente = gesto da interface. */
  insercaoComponente?: {
    rotacao?: number;
    espelhado?: boolean;
    marca?: string;
    valores?: Readonly<Record<string, number | string | boolean>>;
    cota?: number;
    semCaixaTeto?: boolean;
  };
  /** Luminária de teto: coloca a caixa octogonal no forro junto com ela. Ausente = ligado; `false` desliga. */
  caixaNoForro?: boolean;
  /** Peça em linha (ferramenta `pecaLinha`): família escolhida e giro em torno do eixo (múltiplos de 90°). */
  pecaLinhaFamilyId?: Id;
  pecaLinhaGiro?: number;
  /** Profundidade de trabalho (m) em relação ao plano de corte/elevação. */
  vistaProfundidade?: number;
  /** Grade de chuveiros no ambiente (M96): ligar à rede de incêndio via M13 ao confirmar. */
  gradeLigarRede?: boolean;
  /** T2: proposta de inserir caixa de passagem no vértice quando o eletroduto rígido muda de direção fora de 0°/45°/90°. */
  propostaCaixaVertice?: { anguloGraus: number; motivo: string };
}

export interface PointerInfo {
  /** Posição crua do cursor em metros. */
  raw: Vec2;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /**
   * Vista 3D: elemento sob o cursor, o mesmo que a 3D destaca (`pickElement`); null no vazio. Ausente na planta, onde a
   * ferramenta acha o elemento pelo ponto (`raw`).
   */
  hit3d?: Id | null;
  /** Vista 3D: altura absoluta (m) do ponto da superfície sob o cursor (com `hit3d`). Ausente na planta. */
  hitZ?: number;
  /** Vista 3D: raio do mouse no mundo e candidatos de superfície em ordem. */
  ray3d?: Raio3DInfo;
  superficies3d?: readonly Superficie3DInfo[];
  /** Vista 3D: a câmera em pixels (tolerância dos snaps em pixels de tela, como na planta, e snap entre níveis pela tela). */
  tela3d?: Tela3DInfo;
}

/** Câmera da vista 3D vista pelas ferramentas: só o que os snaps precisam, sem depender da biblioteca gráfica. */
export interface Tela3DInfo {
  /** Posição do cursor na tela (pixels do viewport). */
  cursorPx: readonly [number, number];
  /** Metros do mundo que um pixel de tela cobre na profundidade de `p` (perspectiva: cresce com a distância da câmera). */
  metrosPorPixel(p: readonly [number, number, number]): number;
  /** Ponto do mundo em pixels de tela; null atrás da câmera ou fora do volume visível. */
  projetar(p: readonly [number, number, number]): readonly [number, number] | null;
}

export interface Raio3DInfo {
  origem: readonly [number, number, number];
  direcao: readonly [number, number, number];
}

export interface Superficie3DInfo {
  elementId: Id;
  ponto: readonly [number, number, number];
  distancia: number;
}

export interface SegmentoPrevia3D {
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  dashed?: boolean;
  invalid?: boolean;
  point?: readonly [number, number, number];
  /** Marcador de snap em ponto de ligação 3D: 'livre' (anel azul) ou 'ativa' (anel duplo + seta verde). */
  portKind?: 'livre' | 'ativa';
  normal?: readonly [number, number, number];
  label?: string;
  /** Eixo do mundo que o segmento indica (inferência 3D): a vista pinta X vermelho, Y verde, Z azul. */
  eixo?: 'x' | 'y' | 'z';
  /** Guia de eixo mais fina (opacidade menor) que o traço ativo. */
  fina?: boolean;
  /** Linha da grade do plano de trabalho (traço fino e discreto, sem tracejado azul). */
  grade?: boolean;
}

/** Contrato único de ferramenta (docs/01 §7). A ferramenta nunca altera o modelo: ela emite comandos. */
/** Como a Grade é desenhada: linha (2 cliques), arco (início, fim e flecha), escolher linhas (paredes) ou multissegmento. */
export type GridMode = 'line' | 'arc' | 'pick' | 'multi';

export interface GridToolOptions {
  mode: GridMode;
  typeId: Id;
}

export interface Tool {
  readonly id: string;
  readonly label: string;
  /** Texto de ajuda para a barra de status. */
  readonly hint: string;
  /** Aceita clique na vista 3D: o ponto entregue é o (x, y) da superfície sob o cursor (`pickModelPoint`). */
  readonly pick3d?: boolean;
  /** Recebe o elemento e a altura sob o cursor também no movimento (vista 3D), não só no clique. */
  readonly hover3d?: boolean;
  /** Campo de valor aceita texto livre (letras e espaços), não só números. */
  readonly freeText?: boolean;
  start(): void;
  /** Atualiza a pré-visualização. */
  move(p: PointerInfo): void;
  click(p: PointerInfo): void;
  /** Valor digitado (medida em metros, ângulo em graus ou contagem), confirmado com Enter. */
  type(text: string): boolean;
  /** Tab alterna uma opção da ferramenta. */
  tab(reverso?: boolean): void;
  /** Espaço alterna uma opção secundária quando a ferramenta declara suporte. */
  space?(): void;
  /** Tecla avulsa tratada pela ferramenta antes dos atalhos globais; retorne `true` se consumida. */
  onKey?(key: string): boolean | void;
  /** Tecla de atalho da ferramenta (ex.: R gira e M espelha no Componente). Devolve true se consumiu a tecla. */
  key?(tecla: string, shift?: boolean): boolean;
  /** Esc: cancela o passo; segundo Esc sai da ferramenta. */
  cancel(): void;
  confirm(): void;
  /** Arrastar com o botão pressionado (só ferramentas que usam arrasto). */
  down?(p: PointerInfo): void;
  drag?(p: PointerInfo): void;
  up?(p: PointerInfo): void;
  preview(): PreviewItem[];
  /** Prévia em 3D (M22): segmentos e marcador de snap no espaço 3D do mundo. Ausente fora das ferramentas 3D. */
  preview3d?(): SegmentoPrevia3D[];
  /** Cursor "não permitido": verdadeiro quando o clique agora não grava nada (sem alvo válido). Ausente = nunca. */
  blocked?(): boolean;
  /** Recalcula a prévia no último ponteiro (ex.: o resultado do corte foi publicado depois da última passada). */
  refreshPreviewAtPointer?(): void;
  /** Cotas dinâmicas da prévia (sistema único de cotas); ausente = a ferramenta não mostra cotas ao desenhar. */
  tempDims?(overrides?: Readonly<Record<string, DimRef>>): TempDim[];
  /** Inferência corrente, para o desenho de guias e marcadores. */
  inference(): Inference | null;
  /** Delete com um vértice de piso em foco: remove o vértice e devolve true; false deixa o Delete excluir a seleção. */
  deleteKey?(): boolean;
  /** Tecla A: ajusta o desenho em andamento à norma (rampa livre). Devolve false se não há o que ajustar. */
  adjust?(): boolean;
  /** Rótulo do campo numérico pendente (ex.: "Comprimento"), ou null se a ferramenta não espera valor. */
  inputPrompt(): string | null;
  /** Há um passo em andamento que o primeiro Esc cancela (ex.: origem do Tubo/Ligar já escolhida). */
  emAndamento?(): boolean;
  /** Começa o Ligar numa porta livre já resolvida (clique perto do ponto de ligação no 3D). */
  iniciarNaLigacao?(componentId: Id, ligacaoId: string): boolean;
}
