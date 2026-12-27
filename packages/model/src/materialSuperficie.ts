import type { HatchKind, Material } from './types.ts';

/**
 * Tamanho real (em metros) da peça de um padrão de superfície: largura e altura da peça. O padrão "de modelo"
 * (tamanho real) contrasta com o de papel (passo em mm/px da prancha): aqui o tamanho acompanha o mundo e serve ao
 * desenho em escala real. Opcional e aditivo; ausente = a decisão usa o tamanho padrão do material.
 */
export interface TamanhoPeca {
  larguraM: number;
  alturaM: number;
}

/** Padrão de superfície decidido para um material: tipo do padrão e, quando de peça/trama, o tamanho real. */
export interface PadraoSuperficie {
  padrao: HatchKind;
  tamanho?: TamanhoPeca;
}

type FamiliaSuperficie =
  | 'lisa'
  | 'grade'
  | 'reguas'
  | 'fiadas'
  | 'pedra'
  | 'telha'
  | 'grama'
  | 'terra'
  | 'brita'
  | 'areia'
  | 'agua';

interface RegraSuperficie {
  familia: FamiliaSuperficie;
  padrao: HatchKind;
  /** Tamanho nominal da peça (m) antes de ajustar à textura; `lisa` não tem tamanho. */
  tamanho?: TamanhoPeca;
}

const LISA: RegraSuperficie = { familia: 'lisa', padrao: 'none' };
const GRADE: RegraSuperficie = { familia: 'grade', padrao: 'tileGrid', tamanho: { larguraM: 0.6, alturaM: 0.6 } };
const REGUAS: RegraSuperficie = { familia: 'reguas', padrao: 'planks', tamanho: { larguraM: 0.15, alturaM: 1.2 } };
const FIADAS_TIJOLO: RegraSuperficie = { familia: 'fiadas', padrao: 'exposedBrick', tamanho: { larguraM: 0.24, alturaM: 0.065 } };
const FIADAS_BLOCO: RegraSuperficie = { familia: 'fiadas', padrao: 'exposedBrick', tamanho: { larguraM: 0.39, alturaM: 0.19 } };
const PEDRA: RegraSuperficie = { familia: 'pedra', padrao: 'stone', tamanho: { larguraM: 1, alturaM: 1 } };
const TELHA_CERAMICA: RegraSuperficie = { familia: 'telha', padrao: 'exposedBrick', tamanho: { larguraM: 0.4, alturaM: 0.3 } };
const TELHA_FIBRO: RegraSuperficie = { familia: 'telha', padrao: 'diagonal', tamanho: { larguraM: 0.4, alturaM: 0.3 } };
const TELHA_METAL: RegraSuperficie = { familia: 'telha', padrao: 'horizontal', tamanho: { larguraM: 0.4, alturaM: 0.3 } };
const GRAMA: RegraSuperficie = { familia: 'grama', padrao: 'grass', tamanho: { larguraM: 1, alturaM: 1 } };
const TERRA: RegraSuperficie = { familia: 'terra', padrao: 'earth', tamanho: { larguraM: 1, alturaM: 1 } };
const BRITA: RegraSuperficie = { familia: 'brita', padrao: 'gravel', tamanho: { larguraM: 1, alturaM: 1 } };
const AREIA: RegraSuperficie = { familia: 'areia', padrao: 'sand', tamanho: { larguraM: 1, alturaM: 1 } };
const AGUA: RegraSuperficie = { familia: 'agua', padrao: 'water', tamanho: { larguraM: 1, alturaM: 1 } };

/** Materiais lisos que vêm no programa (pinturas, reboco, argamassa, gesso, metal, vidro, tecido, plásticos...). */
const LISOS: ReadonlySet<string> = new Set([
  // defaults.ts
  'mat_tinta', 'mat_reboco', 'mat_argamassa', 'mat_gesso', 'mat_pvc', 'mat_la', 'mat_perfil', 'mat_aco',
  'mat_vidro', 'mat_aluminio', 'mat_eps', 'mat_camara_ar', 'mat_chapa_aco',
  // catalogoMateriaisExtras.ts
  'mat_branco_gelo', 'mat_areia', 'mat_cinza_claro', 'mat_cinza_chumbo', 'mat_preto_fosco', 'mat_terracota',
  'mat_azul_petroleo', 'mat_vidro_fume', 'mat_vidro_bronze', 'mat_vidro_verde', 'mat_espelho_prata',
  'mat_mdf_branco', 'mat_laca_preta', 'mat_laca_branca', 'mat_inox', 'mat_aluminio_preto', 'mat_aluminio_branco',
  'mat_aluminio_bronze', 'mat_aluminio_anodizado', 'mat_pvc_branco', 'mat_acm_fachada', 'mat_tecido_linho',
  'mat_pintura_texturizada', 'mat_metal_escovado',
]);

/** Porcelanato e cerâmica de revestimento (grade no tamanho da peça). */
const GRADE_IDS: ReadonlySet<string> = new Set([
  'mat_ceramica', 'mat_porcelanato', 'mat_porcelanato_fachada', 'mat_ceramica_revestimento',
]);

/** Madeira e laminado (réguas na largura real). */
const REGUAS_IDS: ReadonlySet<string> = new Set([
  'mat_madeira', 'mat_madeira_topo', 'mat_carvalho_claro', 'mat_freijo', 'mat_cumaru', 'mat_nogueira',
  'mat_piso_madeira', 'mat_madeira_fachada', 'mat_pvc_amadeirado', 'mat_piso_vinilico',
]);

/** Tijolo aparente (fiadas no tamanho real do tijolo). */
const TIJOLO_IDS: ReadonlySet<string> = new Set([
  'mat_tijolo_aparente', 'mat_tijolinho_ingles', 'mat_tijolo_escuro', 'mat_tijolinho_branco',
]);

/** Bloco aparente (fiadas no tamanho real do bloco). */
const BLOCO_IDS: ReadonlySet<string> = new Set(['mat_bloco14', 'mat_bloco9', 'mat_bloco19', 'mat_cmu']);

const PEDRA_IDS: ReadonlySet<string> = new Set([
  'mat_pedra', 'mat_quartzo_branco', 'mat_marmore_carrara', 'mat_granito_sao_gabriel', 'mat_pedra_fachada',
]);

/** Concreto (e argamassa): sem padrão de superfície; o desenho de concreto fica só no corte. */
const CONCRETO_IDS: ReadonlySet<string> = new Set([
  'mat_concreto', 'mat_concreto_armado', 'mat_concreto_aparente', 'comp_concreto',
]);

const GRAMA_IDS: ReadonlySet<string> = new Set(['mat_grama', 'comp_grama']);
const TERRA_IDS: ReadonlySet<string> = new Set(['mat_terra', 'comp_terra']);
const BRITA_IDS: ReadonlySet<string> = new Set(['mat_brita', 'comp_brita', 'mat_cascalho', 'comp_cascalho']);
const AREIA_IDS: ReadonlySet<string> = new Set(['mat_areia_solo']);
const AGUA_IDS: ReadonlySet<string> = new Set(['mat_agua']);

/** Categorias explícitas do material (catálogo único, blocos importados e materiais do usuário). */
function regraPorCategoria(categoria: string | undefined): RegraSuperficie | undefined {
  if (!categoria) return undefined;
  const c = categoria
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (!c) return undefined;
  if (c === 'wood' || c === 'madeira' || c === 'laminado' || c === 'laminate') return REGUAS;
  if (c === 'stone' || c === 'pedra' || c === 'marble' || c === 'marmore' || c === 'granite' || c === 'granito' || c === 'quartzo' || c === 'quartz') return PEDRA;
  if (c === 'brick' || c === 'tijolo' || c === 'alvenaria' || c === 'masonry') return FIADAS_TIJOLO;
  if (c === 'block' || c === 'bloco' || c === 'cmu') return FIADAS_BLOCO;
  if (c === 'ceramic' || c === 'ceramica' || c === 'ceramicapolida' || c === 'ceramica_polida' || c === 'porcelain' || c === 'porcelanato' || c === 'tile' || c === 'azulejo') return GRADE;
  if (c === 'concrete' || c === 'concreto') return LISA;
  if (c === 'roof_tile' || c === 'telha' || c === 'telhado') return TELHA_CERAMICA;
  if (c === 'grass' || c === 'grama' || c === 'vegetacao') return GRAMA;
  if (c === 'earth' || c === 'soil' || c === 'terra' || c === 'solo') return TERRA;
  if (c === 'gravel' || c === 'brita' || c === 'cascalho') return BRITA;
  if (c === 'sand' || c === 'areia') return AREIA;
  if (c === 'water' || c === 'agua') return AGUA;
  if (
    c === 'paint' || c === 'tinta' || c === 'plaster' || c === 'reboco' || c === 'gypsum' || c === 'gesso' ||
    c === 'mortar' || c === 'argamassa' || c === 'metal' || c === 'glass' || c === 'vidro' || c === 'fabric' ||
    c === 'tecido' || c === 'plastic' || c === 'plastico' || c === 'insulation' || c === 'isolamento' ||
    c === 'air' || c === 'ar'
  ) return LISA;
  return undefined;
}

function regraPorId(id: string): RegraSuperficie {
  if (LISOS.has(id)) return LISA;
  if (GRADE_IDS.has(id)) return GRADE;
  if (REGUAS_IDS.has(id)) return REGUAS;
  if (TIJOLO_IDS.has(id)) return FIADAS_TIJOLO;
  if (BLOCO_IDS.has(id)) return FIADAS_BLOCO;
  if (PEDRA_IDS.has(id)) return PEDRA;
  if (CONCRETO_IDS.has(id)) return LISA;
  if (GRAMA_IDS.has(id)) return GRAMA;
  if (TERRA_IDS.has(id)) return TERRA;
  if (BRITA_IDS.has(id)) return BRITA;
  if (AREIA_IDS.has(id)) return AREIA;
  if (AGUA_IDS.has(id)) return AGUA;
  if (id === 'mat_telha_ceramica') return TELHA_CERAMICA;
  if (id === 'mat_fibrocimento') return TELHA_FIBRO;
  if (id === 'mat_telha_metalica') return TELHA_METAL;
  return LISA;
}

function regraDe(m: Material): RegraSuperficie {
  const porCategoria = regraPorCategoria(m.category);
  if (porCategoria) return porCategoria;
  return regraPorId(m.id);
}

/** Material de gramado (o do programa, os de categoria grama e as cópias, que guardam a hachura de grama). */
export function materialDeGrama(m: Pick<Material, 'id' | 'category' | 'hatch'>): boolean {
  if (m.hatch === 'grass') return true;
  return (regraPorCategoria(m.category) ?? regraPorId(m.id)) === GRAMA;
}

/** Hachuras que representam solo (terra, areia, brita e pedra): as únicas que podem preencher a massa cortada. */
const HACHURAS_DE_SOLO: ReadonlySet<HatchKind> = new Set(['earth', 'sand', 'gravel', 'stone']);

/**
 * Critério único de "material de solo" no modelo, sem ler nome nem id: vale a hachura de corte (terra, areia, brita ou
 * pedra) ou a categoria explícita do material que mapeia para uma dessas famílias (terra, areia, brita ou pedra).
 * Materiais só de superfície (grama, água, revestimentos...) não preenchem a massa cortada do terreno.
 */
export function materialDeSolo(m: Pick<Material, 'hatch' | 'category'> | undefined): boolean {
  if (!m) return false;
  if (HACHURAS_DE_SOLO.has(m.hatch)) return true;
  const familia = regraPorCategoria(m.category)?.familia;
  return familia === 'terra' || familia === 'areia' || familia === 'brita' || familia === 'pedra';
}

/**
 * Tamanho padrão coerente com a textura quando ela declara `escalaMetros`: a repetição da imagem é um número inteiro
 * de peças (grade/tijolo/régua) ou o próprio módulo da trama (pedra/grama/brita...). Sem textura, fica o nominal.
 */
function tamanhoDaRegra(r: RegraSuperficie, m: Material): TamanhoPeca | undefined {
  if (!r.tamanho) return undefined;
  const tex = m.aparencia?.textura;
  const sx = tex && typeof tex.escalaMetros === 'number' && Number.isFinite(tex.escalaMetros) && tex.escalaMetros > 0 ? tex.escalaMetros : 0;
  if (sx <= 0) return { ...r.tamanho };
  const syRaw = tex?.escalaMetrosY;
  const sy = typeof syRaw === 'number' && Number.isFinite(syRaw) && syRaw > 0 ? syRaw : sx;
  if (r.familia === 'grade' || r.familia === 'reguas' || r.familia === 'fiadas') {
    const nx = Math.max(1, Math.round(sx / r.tamanho.larguraM));
    const ny = Math.max(1, Math.round(sy / r.tamanho.alturaM));
    return { larguraM: sx / nx, alturaM: sy / ny };
  }
  return { larguraM: sx, alturaM: sy };
}

interface CacheSuperficie {
  id: string;
  categoria: string | undefined;
  sx: number;
  sy: number;
  out: PadraoSuperficie;
}

const cache = new WeakMap<Material, CacheSuperficie>();

/**
 * Decisão ÚNICA do padrão de superfície quando o usuário não escolheu um em `graficos.superficie`. Nunca lê nem
 * devolve a hachura de corte (`Material.hatch`): usa a tabela dos materiais do programa por categoria/id e, para
 * projeto já salvo sem blocos, deriva os mesmos valores na leitura (sem migrar nem gravar). Material desconhecido do
 * usuário é liso (`none`), assim como concreto e argamassa. O tamanho real vem junto para o desenho em escala real.
 * Cache O(1) por material (WeakMap)
 * evita refazer a decisão a cada redesenho.
 */
export function superficiePadraoDoMaterial(material: Material): PadraoSuperficie {
  const tex = material.aparencia?.textura;
  const sx = tex && typeof tex.escalaMetros === 'number' && Number.isFinite(tex.escalaMetros) && tex.escalaMetros > 0 ? tex.escalaMetros : 0;
  const syRaw = tex?.escalaMetrosY;
  const sy = sx > 0 && typeof syRaw === 'number' && Number.isFinite(syRaw) && syRaw > 0 ? syRaw : sx;
  const categoria = material.category;
  const emCache = cache.get(material);
  if (emCache && emCache.id === material.id && emCache.categoria === categoria && emCache.sx === sx && emCache.sy === sy) return emCache.out;
  const r = regraDe(material);
  const tamanho = tamanhoDaRegra(r, material);
  const out: PadraoSuperficie = tamanho ? { padrao: r.padrao, tamanho } : { padrao: r.padrao };
  cache.set(material, { id: material.id, categoria, sx, sy, out });
  return out;
}
