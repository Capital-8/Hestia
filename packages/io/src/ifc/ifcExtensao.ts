/**
 * Tabela única da extensão nativa Hestia (registro por elemento e esqueleto do projeto no IFC).
 *
 * - `ELEMENTOS_NATIVOS`: tipos de elemento que viajam no `HestiaJSON` (um registro por elemento). Quem cria um tipo
 *   novo declara aqui ou na lista explícita de exceções com motivo (o teste da cobertura confere).
 * - `CAMPOS_PROJETO`: chaves de `Project` que viajam no `Hestia_Project`, com o nome da propriedade, o formato e as
 *   regras de leitura/escrita. A mesma tabela serve à exportação e à importação; chave nova entra aqui ou na lista
 *   explícita de exceções com motivo.
 */
import { CONJUNTO_PADRAO_ID, normalizarConjunto, type Grid, type Level, type Project, type ProjectRender, type RenderOutputDefaults } from '@hestia/model';

export interface ElementoNativo {
  /** O registro nativo do elemento viaja no `Hestia_Element` (`HestiaJSON`) e volta sem heurística. */
  idaVolta: true;
}

/** Tipos de elemento que a extensão nativa carrega (todos os `Element['kind']` do modelo). */
export const ELEMENTOS_NATIVOS: Readonly<Record<string, ElementoNativo>> = {
  wall: { idaVolta: true },
  door: { idaVolta: true },
  window: { idaVolta: true },
  floor: { idaVolta: true },
  slab: { idaVolta: true },
  ceiling: { idaVolta: true },
  roof: { idaVolta: true },
  stair: { idaVolta: true },
  ramp: { idaVolta: true },
  railing: { idaVolta: true },
  brise: { idaVolta: true },
  mass: { idaVolta: true },
  terrain: { idaVolta: true },
  terrainRegion: { idaVolta: true },
  lot: { idaVolta: true },
  room: { idaVolta: true },
  generic: { idaVolta: true },
  cad: { idaVolta: true },
  column: { idaVolta: true },
  beam: { idaVolta: true },
  footing: { idaVolta: true },
  pile: { idaVolta: true },
  component: { idaVolta: true },
  pool: { idaVolta: true },
  planta: { idaVolta: true },
  espalhamento: { idaVolta: true },
  trepadeira: { idaVolta: true },
  furniture: { idaVolta: true },
};

/** Tipos de elemento deliberadamente fora da tabela, com o motivo (vazio: todos entram). */
export const EXCECOES_ELEMENTOS: Readonly<Record<string, string>> = {};

/** `true` quando o `kind` é carregado pelo registro nativo. */
export const elementoNativo = (kind: string): boolean => Object.prototype.hasOwnProperty.call(ELEMENTOS_NATIVOS, kind);

/** Chave do topo do projeto (inclui `modeloRevisao`, campo do arquivo do modelo que não está em `Project`). */
export type ChaveProjeto = keyof Project | 'modeloRevisao';

/** Formato do valor no `Hestia_Project`: JSON (texto), inteiro ou texto puro. */
export type FormatoCampo = 'json' | 'inteiro' | 'texto';

export interface CampoProjeto {
  /** Nome da propriedade no `Hestia_Project`. */
  pset: string;
  formato: FormatoCampo;
  /** `true` quando o valor é uma chave do objeto JSON de `pset` (ex.: mapas de tipo em `TypesJSON`). */
  grupo?: boolean;
  /** Inclui o campo na exportação? Padrão: valor diferente de `undefined`. */
  incluir?: (valor: unknown, p: Project) => boolean;
  /** Transforma o valor antes de gravar (ex.: subconjunto portátil do render). */
  ida?: (valor: unknown, p: Project) => unknown;
  /** Valida/normaliza o valor lido; `undefined` rejeita. */
  ler?: (valor: unknown) => unknown;
  /** Aplica o valor lido ao projeto; padrão grava direto na chave. */
  aplicar?: (p: Project, valor: unknown, campos: Record<string, unknown>) => void;
  /** Lê o valor do projeto (padrão: chave homônima). */
  obter?: (p: Project) => unknown;
}

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const lista = (v: unknown): v is unknown[] => Array.isArray(v);
const texto = (v: unknown): v is string => typeof v === 'string';
const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const lerObjeto = (v: unknown): unknown => (objeto(v) ? v : undefined);
const lerLista = (v: unknown): unknown => (lista(v) ? v : undefined);
const lerTexto = (v: unknown): unknown => (texto(v) ? v : undefined);
const lerMapa = (v: unknown): unknown => (objeto(v) ? v : undefined);

const rawDe = (p: Project, chave: string): unknown => (p as unknown as Record<string, unknown>)[chave];
const obterPadrao = (p: Project, chave: string): unknown => rawDe(p, chave);

/**
 * `RenderJSON` — subconjunto **portátil** de `Project.render` (D-R-IFC = A): o bloco inteiro menos os
 * caminhos de máquina (`output.dir`) e os nomes que contenham caminho absoluto/separador/`..`
 * (`basename`/`basenamePattern`), além de `atmosphere.sky.skybox.file` absoluto (vira `null`).
 * Idempotente: aplicado no export e de novo no import, garante que nenhum caminho absoluto volta de um IFC.
 */
export function portableRenderOf(render: ProjectRender): ProjectRender {
  if (!render || typeof render !== 'object' || !render.output || typeof render.output !== 'object') return render;
  const output: RenderOutputDefaults = { ...render.output };
  delete output.dir;
  if (!isPortableName(output.basename)) delete output.basename;
  if (!isPortableName(output.basenamePattern)) delete output.basenamePattern;
  const atmosphere = render.atmosphere;
  const sky = atmosphere?.sky;
  const skybox = sky?.skybox;
  if (skybox && typeof skybox.file === 'string' && !isPortableRelativePath(skybox.file)) {
    return {
      ...render,
      output,
      atmosphere: { ...atmosphere, sky: { ...sky, skybox: { ...skybox, file: null } } },
    };
  }
  return { ...render, output };
}

/** Nome portátil: sem caminho absoluto, sem separador, sem unidade de disco e sem `..` (`SPEC §6.2`; `SCHEMAS §2.3`). */
function isPortableName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && !value.startsWith('/') && !value.startsWith('\\') && !/^[A-Za-z]:/.test(value) && !/[\\/]/.test(value) && !value.includes('..');
}

/** Caminho portátil para o IFC: relativo, sem unidade de disco, sem UNC e sem `..`; aceita subdiretórios. */
function isPortableRelativePath(value: string): boolean {
  return value.trim() !== '' && !value.startsWith('/') && !value.startsWith('\\') && !/^[A-Za-z]:/.test(value) && !value.split(/[\\/]/).some((part) => part === '..');
}

const campoMapa = (): CampoProjeto => ({ pset: 'TypesJSON', formato: 'json', grupo: true, ler: lerMapa });
const campoJson = (pset: string, ler: CampoProjeto['ler'] = lerObjeto, extra: Partial<CampoProjeto> = {}): CampoProjeto => ({
  pset,
  formato: 'json',
  ler,
  ...extra,
});
const campoLista = (pset: string, extra: Partial<CampoProjeto> = {}): CampoProjeto =>
  campoJson(pset, lerLista, extra);

/** Tabela única das chaves de projeto que viajam no `Hestia_Project` (ordem = ordem das propriedades no arquivo). */
export const CAMPOS_PROJETO: Readonly<Record<Exclude<ChaveProjeto, 'name' | 'elements' | 'thumbnail'>, CampoProjeto>> = {
  schemaVersion: { pset: 'SchemaVersion', formato: 'inteiro', incluir: (v) => numero(v) && v > 0, ler: (v) => (numero(v) && v > 0 ? v : undefined) },
  nextOrder: { pset: 'NextOrder', formato: 'inteiro', incluir: (v) => numero(v) && v > 0, ler: (v) => (numero(v) && v > 0 ? v : undefined) },
  settings: campoJson('SettingsJSON', lerObjeto),
  wallTypes: campoMapa(),
  floorTypes: campoMapa(),
  slabTypes: campoMapa(),
  ceilingTypes: campoMapa(),
  roofTypes: campoMapa(),
  stairTypes: campoMapa(),
  rampTypes: campoMapa(),
  poolTypes: campoMapa(),
  tiposGuardaCorpo: campoMapa(),
  tiposBrise: campoMapa(),
  openingTypes: campoMapa(),
  openingProfiles: campoMapa(),
  perfisNorma: campoMapa(),
  mullionTypes: campoMapa(),
  curtainPanelTypes: campoMapa(),
  columnTypes: campoMapa(),
  beamTypes: campoMapa(),
  footingTypes: campoMapa(),
  pileTypes: campoMapa(),
  gridTypes: campoMapa(),
  materials: campoJson('MaterialsJSON', lerObjeto),
  levels: {
    pset: 'LevelsJSON',
    formato: 'json',
    ler: (v) => (Array.isArray(v) && v.length > 0 && v.every((l) => typeof l?.id === 'string' && numero((l as { elevation?: unknown }).elevation)) ? v : undefined),
  },
  defaults: campoJson('DefaultsJSON', lerObjeto),
  views: campoJson('ViewsJSON', lerLista),
  sheets: campoJson('SheetsJSON', lerLista, { ida: (v) => v ?? [] }),
  grids: campoJson('GridsJSON', lerLista),
  graphics: campoJson('GraphicsJSON', lerObjeto, { ida: (v) => v ?? null }),
  view3d: campoJson('View3DJSON', lerObjeto, { ida: (v) => v ?? null }),
  sectionGraphics: campoJson('SectionGraphicsJSON', lerObjeto, { ida: (v) => v ?? null }),
  render: campoJson('RenderJSON', lerObjeto, {
    incluir: (v) => !!v && typeof v === 'object',
    ida: (v) => portableRenderOf(v as ProjectRender),
    aplicar: (p, v) => {
      p.render = portableRenderOf(v as ProjectRender);
    },
  }),
  preventivoEspecificacoes: campoJson('PreventivoEspecificacoesJSON', lerObjeto, {
    incluir: (v) => objeto(v) && Object.keys(v).length > 0,
  }),
  preventivoNotasGerais: campoJson('PreventivoNotasGeraisJSON', (v) =>
    listaDeTextos(v) ? v : undefined,
  ),
  conjuntosSimbolos: campoJson('ConjuntosSimbolosJSON', (v) => {
    if (!Array.isArray(v)) return undefined;
    const validos = v
      .map((item) => normalizarConjunto(item))
      .filter((c): c is NonNullable<typeof c> => !!c && c.origem === 'escritorio' && c.id !== CONJUNTO_PADRAO_ID);
    return validos.length > 0 ? validos : undefined;
  }, {
    incluir: (v) => Array.isArray(v) && v.length > 0,
    aplicar: (p, v) => {
      if (Array.isArray(v) && v.length > 0) p.conjuntosSimbolos = v as Project['conjuntosSimbolos'];
    },
  }),
  componentFamilies: campoJson('ComponentFamiliesJSON', lerObjeto, {
    // Família cadastrada sem instância não vai ao arquivo (não muda o texto de projetos que só têm o catálogo); com
    // qualquer componente colocado, as famílias viajam para o projeto voltar editável.
    incluir: (v, p) => objeto(v) && Object.keys(v).length > 0 && Object.values(p.elements).some((el) => el.kind === 'component'),
    aplicar: (p, v) => {
      p.componentFamilies = { ...(p.componentFamilies ?? {}), ...(v as Project['componentFamilies']) };
    },
  }),
  circuitosEletricos: campoJson('CircuitosEletricosJSON', lerObjeto, {
    incluir: (v) => objeto(v) && Object.keys(v).length > 0,
    aplicar: (p, v) => {
      p.circuitosEletricos = { ...(p.circuitosEletricos ?? {}), ...(v as Project['circuitosEletricos']) };
    },
  }),
  quadrosEletricos: campoJson('QuadrosEletricosJSON', lerObjeto, {
    incluir: (v) => objeto(v) && Object.keys(v).length > 0,
    aplicar: (p, v) => {
      p.quadrosEletricos = { ...(p.quadrosEletricos ?? {}), ...(v as Project['quadrosEletricos']) };
    },
  }),
  planViews: campoJson('PlanViewsJSON', lerLista, {
    incluir: (v) => Array.isArray(v) && v.length > 0,
    aplicar: (p, v, campos) => {
      const levels = campos.levels;
      if (!Array.isArray(levels)) return;
      const niveis = new Set((levels as Level[]).map((l) => l.id));
      const validas = (v as Array<{ id?: unknown; levelId?: unknown }>).filter((x) => typeof x?.id === 'string' && typeof x.levelId === 'string' && niveis.has(x.levelId));
      if (validas.length > 0) p.planViews = validas as Project['planViews'];
    },
  }),
  areaPlans: campoLista('AreaPlansJSON'),
  stampTemplates: campoLista('StampTemplatesJSON'),
  sheetTemplates: campoLista('SheetTemplatesJSON'),
  modeloRevisao: {
    pset: 'ModeloRevisao',
    formato: 'inteiro',
    obter: (p) => rawDe(p, 'modeloRevisao'),
    ler: (v) => (numero(v) ? Math.trunc(v) : undefined),
  },
  view3dViews: campoLista('View3DViewsJSON'),
  detalhamentoEscalas: campoJson('DetalhamentoEscalasJSON', lerObjeto),
  detalhamentoEscalasPorElemento: campoJson('DetalhamentoEscalasPorElementoJSON', lerObjeto),
  comandosEletricos: campoJson('ComandosEletricosJSON', lerObjeto),
  sistemasMep: campoJson('SistemasMepJSON', lerObjeto),
  client: campoJson('ClientJSON', lerTexto),
  lang: campoJson('LangJSON', lerTexto),
  vento: campoJson('VentoJSON', lerObjeto),
  componentGroups: campoJson('ComponentGroupsJSON', lerObjeto),
  tiposTubulacaoEdicoes: campoJson('TiposTubulacaoEdicoesJSON', lerObjeto),
  notasProjeto: campoJson('NotasProjetoJSON', lerObjeto),
  proximoPassoIgnorados: campoLista('ProximoPassoIgnoradosJSON'),
  dimensionamentoEletrico: campoJson('DimensionamentoEletricoJSON', lerObjeto),
  rotasFuga: campoJson('RotasFugaJSON', lerObjeto),
  catalog: campoJson('CatalogJSON', lerObjeto),
  localizacao: campoJson('LocalizacaoJSON', lerObjeto),
  copyLinks: campoLista('CopyLinksJSON'),
  penSets: campoJson('PenSetsJSON', lerObjeto),
  lineStyles: campoLista('LineStylesJSON'),
  filledRegionTypes: campoLista('FilledRegionTypesJSON'),
  plugins: campoJson('PluginsJSON', lerObjeto),
  furniture: campoJson('FurnitureJSON', lerObjeto),
  view3dPoints: campoLista('View3dPointsJSON'),
  sheetViewLabel: campoJson('SheetViewLabelJSON', lerObjeto),
  titleData: campoJson('TitleDataJSON', lerObjeto),
  stampFields: campoLista('StampFieldsJSON'),
  disciplines: campoLista('DisciplinesJSON'),
  disciplineProfiles: campoJson('DisciplineProfilesJSON', lerObjeto),
  categoryDiscipline: campoJson('CategoryDisciplineJSON', lerObjeto),
  roomCategories: campoLista('RoomCategoriesJSON'),
  colorSchemes: campoLista('ColorSchemesJSON'),
  dxfLayers: campoJson('DxfLayersJSON', lerObjeto),
};

function listaDeTextos(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/** Chaves de projeto explicitamente fora da tabela, com o motivo. */
export const EXCECOES_PROJETO: Readonly<Record<string, string>> = {
  name: 'Vai no atributo Name do IfcProject e volta por projectName.',
  elements: 'Cada elemento viaja no seu Hestia_Element (tabela ELEMENTOS_NATIVOS).',
  thumbnail: 'Miniatura de interface (data URL): não é dado de modelagem e duplicaria uma imagem no IFC.',
};

/** Propriedade do `Hestia_Project` já pronta para o escritor STEP. */
export interface PropriedadeProjeto {
  nome: string;
  formato: FormatoCampo;
  valor: unknown;
}

/** Lê os valores do `Hestia_Project` e devolve a lista de propriedades a escrever, na ordem da tabela. */
export function propriedadesDoProjeto(p: Project): PropriedadeProjeto[] {
  const out: PropriedadeProjeto[] = [];
  const grupos = new Map<string, { propriedade: PropriedadeProjeto; objeto: Record<string, unknown> }>();
  for (const [chave, campo] of Object.entries(CAMPOS_PROJETO) as Array<[ChaveProjeto, CampoProjeto]>) {
    let valor = campo.obter ? campo.obter(p) : obterPadrao(p, chave);
    if (campo.ida) valor = campo.ida(valor, p);
    if (valor === undefined) continue;
    if (campo.incluir && !campo.incluir(valor, p)) continue;
    if (campo.grupo) {
      let grupo = grupos.get(campo.pset);
      if (!grupo) {
        const propriedade: PropriedadeProjeto = { nome: campo.pset, formato: 'json', valor: null };
        grupo = { propriedade, objeto: {} };
        grupos.set(campo.pset, grupo);
        out.push(propriedade);
      }
      grupo.objeto[chave] = valor;
      grupo.propriedade.valor = grupo.objeto;
      continue;
    }
    out.push({ nome: campo.pset, formato: campo.formato, valor });
  }
  return out;
}

/** Esqueleto do projeto decodificado do `Hestia_Project` (mais o mapa de campos já validados). */
export interface DadosProjetoNativo {
  schemaVersion?: number;
  nextOrder?: number;
  levels?: Level[];
  grids?: Grid[];
  planViews?: Project['planViews'];
  /** Valores por chave de `Project` (e `modeloRevisao`), já validados pela tabela. */
  campos: Record<string, unknown>;
}

function intDeTexto(textoValor: string): number | null {
  const valor = Number(textoValor.trim());
  return Number.isFinite(valor) ? Math.trunc(valor) : null;
}

/**
 * Decodifica as propriedades do `Hestia_Project` (valores já como texto) pela tabela única. Texto inválido numa
 * propriedade é ignorado sem derrubar o restante do projeto.
 */
export function lerProjetoNativo(valores: ReadonlyMap<string, string>): DadosProjetoNativo {
  const campos: Record<string, unknown> = {};
  const parseCache = new Map<string, { ok: boolean; valor?: unknown }>();
  const parse = (pset: string, textoValor: string): { ok: boolean; valor?: unknown } => {
    const hit = parseCache.get(pset);
    if (hit) return hit;
    let r: { ok: boolean; valor?: unknown };
    try {
      r = { ok: true, valor: JSON.parse(textoValor) };
    } catch {
      r = { ok: false };
    }
    parseCache.set(pset, r);
    return r;
  };
  for (const [chave, campo] of Object.entries(CAMPOS_PROJETO) as Array<[ChaveProjeto, CampoProjeto]>) {
    const textoValor = valores.get(campo.pset);
    if (textoValor == null) continue;
    let bruto: unknown;
    if (campo.formato === 'inteiro') {
      const n = intDeTexto(textoValor);
      if (n === null) continue;
      bruto = n;
    } else if (campo.formato === 'texto') {
      bruto = textoValor;
    } else {
      const parsed = parse(campo.pset, textoValor);
      if (!parsed.ok) continue;
      if (campo.grupo) {
        if (!objeto(parsed.valor)) continue;
        bruto = parsed.valor[chave];
        if (bruto === undefined) continue;
      } else {
        bruto = parsed.valor;
      }
    }
    const valor = campo.ler ? campo.ler(bruto) : bruto;
    if (valor === undefined) continue;
    campos[chave] = valor;
  }
  const data: DadosProjetoNativo = { campos };
  if (typeof campos.schemaVersion === 'number') data.schemaVersion = campos.schemaVersion;
  if (typeof campos.nextOrder === 'number') data.nextOrder = campos.nextOrder;
  if (Array.isArray(campos.levels)) data.levels = campos.levels as Level[];
  if (Array.isArray(campos.grids)) data.grids = campos.grids as Grid[];
  return data;
}

/** Aplica o esqueleto do projeto lido pela tabela única. */
export function aplicarProjetoNativo(p: Project, data: DadosProjetoNativo | null): void {
  if (!data) return;
  for (const [chave, campo] of Object.entries(CAMPOS_PROJETO) as Array<[ChaveProjeto, CampoProjeto]>) {
    const valor = data.campos[chave];
    if (valor === undefined) continue;
    if (campo.aplicar) campo.aplicar(p, valor, data.campos);
    else (p as unknown as Record<string, unknown>)[chave] = valor;
  }
}
