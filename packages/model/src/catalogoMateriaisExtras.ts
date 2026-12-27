import type { Lang } from './i18n.ts';
import { normalizarMaterial, type MaterialFisico } from './materialBlocks.ts';
import type { HatchKind, Material } from './types.ts';

/** Propriedades físicas por família do catálogo extra (mesmas unidades de `Material.fisico`: kg/m3, MPa, W/(m·K), 1/K). */
const FIS = {
  tinta: (): MaterialFisico => ({ densidade: 1400, resistenciaCompressao: 5, resistenciaTracao: 1, moduloElasticidade: 1500, condutividade: 0.2, dilatacao: 3e-5 }),
  vidro: (): MaterialFisico => ({ densidade: 2500, resistenciaCompressao: 800, resistenciaTracao: 45, moduloElasticidade: 70000, condutividade: 1, dilatacao: 9e-6 }),
  madeira: (): MaterialFisico => ({ densidade: 600, resistenciaCompressao: 20, resistenciaTracao: 15, moduloElasticidade: 9500, condutividade: 0.15, dilatacao: 5e-6 }),
  alvenaria: (): MaterialFisico => ({ densidade: 1800, resistenciaCompressao: 8, resistenciaTracao: 0.8, moduloElasticidade: 8000, condutividade: 0.9, dilatacao: 1e-5 }),
  pedra: (): MaterialFisico => ({ densidade: 2700, resistenciaCompressao: 100, resistenciaTracao: 8, moduloElasticidade: 40000, condutividade: 2.5, dilatacao: 8e-6 }),
  metal: (): MaterialFisico => ({ densidade: 7850, resistenciaCompressao: 250, resistenciaTracao: 400, moduloElasticidade: 200000, condutividade: 50, dilatacao: 1.2e-5 }),
  concreto: (): MaterialFisico => ({ densidade: 2400, resistenciaCompressao: 25, resistenciaTracao: 2.5, moduloElasticidade: 28000, condutividade: 1.7, dilatacao: 1e-5 }),
  tecido: (): MaterialFisico => ({ densidade: 200, resistenciaCompressao: 2, resistenciaTracao: 2, moduloElasticidade: 500, condutividade: 0.05, dilatacao: 5e-5 }),
  porClasse(classe: string): MaterialFisico {
    const s = String(classe).toLowerCase();
    if (/tinta|paint|laca|lacquer|textur/.test(s)) return FIS.tinta();
    if (/vidro|glass|espelho|mirror/.test(s)) return FIS.vidro();
    if (/madeira|wood|mdf|marcen/.test(s)) return FIS.madeira();
    if (/metal|aço|aco|alum|inox|steel|acm/.test(s)) return FIS.metal();
    if (/pedra|stone|marmore|marble|granito|granite|quartzo|quartz|porcelanato|ceramic|cerâm|tijolo|brick/.test(s)) return FIS.pedra();
    if (/concreto|concrete/.test(s)) return FIS.concreto();
    if (/tecido|fabric|linho/.test(s)) return FIS.tecido();
    return FIS.alvenaria();
  },
} as const;

const L = (lang: Lang, pt: string, en: string, es?: string): string =>
  lang === 'pt' ? pt : lang === 'es' ? (es ?? en) : en;

const tx = (imagemId: string, escalaMetros: number, rugosidade: number): Material['aparencia'] => ({
  rugosidade,
  textura: { imagemId, escalaMetros, rotacao: 0, deslocamento: [0, 0], repetir: true },
});

const txRelevo = (basicaId: string, cor: string, rugosidade: number, metal?: number): Material['aparencia'] => ({
  cor,
  rugosidade,
  ...(metal !== undefined ? { metal } : {}),
  relevoTipo: 'normal',
  relevoMapa: `basica:${basicaId}`,
  rugosidadeMapa: `basica:${basicaId}`,
});

/**
 * Declaração dos mapas PBR locais CC0 (ambientCG, CC0 1.0) empacotados em `/texturas-basicas/<id>*.webp`.
 * Todo item aqui tem `<id>.webp` (cor sRGB), `<id>_NormalGL.webp` (normal OpenGL) e `<id>_Roughness.webp`
 * (rugosidade linear); alguns trazem `<id>_AO.webp` (oclusão ambiente).
 */
export interface MapasTexturaBasica {
  readonly normal: true;
  readonly roughness: true;
  readonly ao?: true;
}

export const TEXTURAS_BASICAS_MAPAS: Readonly<Record<string, MapasTexturaBasica>> = {
  Wood022: { normal: true, roughness: true },
  Wood048: { normal: true, roughness: true },
  Wood051: { normal: true, roughness: true },
  Wood026: { normal: true, roughness: true },
  WoodSiding008: { normal: true, roughness: true, ao: true },
  Granite002A: { normal: true, roughness: true },
  Marble001: { normal: true, roughness: true },
  Rock020: { normal: true, roughness: true, ao: true },
  Metal032: { normal: true, roughness: true },
  Plaster003: { normal: true, roughness: true },
  Bricks051: { normal: true, roughness: true },
  Concrete034: { normal: true, roughness: true },
  Tiles074: { normal: true, roughness: true },
  Tiles093: { normal: true, roughness: true, ao: true },
  WoodFloor043: { normal: true, roughness: true, ao: true },
  Fabric030: { normal: true, roughness: true, ao: true },
};

const mk = (
  lang: Lang,
  id: string,
  pt: string,
  en: string,
  es: string,
  classePt: string,
  classeEn: string,
  classeEs: string,
  color: string,
  hatch: HatchKind,
  extra: Partial<Material> = {},
): Material => ({
  id,
  name: L(lang, pt, en, es),
  color,
  hatch,
  gloss: 0.1,
  opacity: 1,
  cost: 0,
  unit: 'm2',
  ...extra,
  fisico: extra.fisico ?? FIS.porClasse(classeEn),
  identidade: { classe: L(lang, classePt, classeEn, classeEs), ...extra.identidade },
});

const p = (lang: Lang, id: string, pt: string, en: string, es: string, color: string, gloss = 0.15, rugosidade = 0.85): Material =>
  mk(lang, id, pt, en, es, 'Tintas e Cores', 'Paints & Colors', 'Pinturas y Colores', color, 'none', { gloss, cost: 42, aparencia: { rugosidade }, fisico: FIS.tinta() });

/** Catálogo enxuto de materiais arquitetônicos (móveis, esquadrias e fachadas PBR CC0 locais + tintas e vidros). */
export function materiaisExtras(lang: Lang = 'pt'): Material[] {
  // `normalizarMaterial` fixa a ordem canônica das chaves dos blocos: salvar → abrir → salvar fica byte a byte estável.
  return materiaisExtrasBrutos(lang).map(normalizarMaterial);
}

function materiaisExtrasBrutos(lang: Lang): Material[] {
  return [
    // Tintas e Cores Sólidas (7)
    p(lang, 'mat_branco_gelo', 'Tinta Branco Gelo', 'Ice White Paint', 'Pintura Blanco Hielo', '#eef2f5'),
    p(lang, 'mat_areia', 'Tinta Areia', 'Sand Paint', 'Pintura Arena', '#dfd1b8'),
    p(lang, 'mat_cinza_claro', 'Tinta Cinza Claro', 'Light Gray Paint', 'Pintura Gris Claro', '#c8ccd0'),
    p(lang, 'mat_cinza_chumbo', 'Tinta Cinza Chumbo', 'Charcoal Gray Paint', 'Pintura Gris Plomo', '#4a4f55'),
    p(lang, 'mat_preto_fosco', 'Tinta Preto Fosco', 'Matte Black Paint', 'Pintura Negro Mate', '#26292e', 0.05, 0.92),
    p(lang, 'mat_terracota', 'Tinta Terracota', 'Terracotta Paint', 'Pintura Terracota', '#b85c42'),
    p(lang, 'mat_azul_petroleo', 'Tinta Azul Petróleo', 'Petrol Blue Paint', 'Pintura Azul Petróleo', '#285966'),

    // Vidros e Espelhos (4)
    mk(lang, 'mat_vidro_fume', 'Vidro Fumê', 'Smoked Glass', 'Vidrio Ahumado', 'Vidros e Espelhos', 'Glass & Mirrors', 'Vidrios y Espejos', '#4f565c', 'none', { gloss: 0.92, opacity: 0.45, cost: 290, aparencia: { rugosidade: 0.05, opacidade: 0.45 }, fisico: FIS.vidro() }),
    mk(lang, 'mat_vidro_bronze', 'Vidro Bronze', 'Bronze Glass', 'Vidrio Bronce', 'Vidros e Espelhos', 'Glass & Mirrors', 'Vidrios y Espejos', '#7a6350', 'none', { gloss: 0.92, opacity: 0.45, cost: 300, aparencia: { rugosidade: 0.05, opacidade: 0.45 }, fisico: FIS.vidro() }),
    mk(lang, 'mat_vidro_verde', 'Vidro Verde', 'Green Glass', 'Vidrio Verde', 'Vidros e Espelhos', 'Glass & Mirrors', 'Vidrios y Espejos', '#7eb0a0', 'none', { gloss: 0.92, opacity: 0.4, cost: 260, aparencia: { rugosidade: 0.05, opacidade: 0.4 }, fisico: FIS.vidro() }),
    mk(lang, 'mat_espelho_prata', 'Espelho Prata', 'Silver Mirror', 'Espejo Plata', 'Vidros e Espelhos', 'Glass & Mirrors', 'Vidrios y Espejos', '#d8dde0', 'none', { gloss: 0.98, opacity: 1, cost: 320, aparencia: { metal: 0.95, rugosidade: 0.02 }, fisico: FIS.vidro() }),

    // Madeiras e Pacote de Móveis PBR (10)
    mk(lang, 'mat_carvalho_claro', 'Madeira Carvalho Claro', 'Light Oak Wood', 'Madera Roble Claro', 'Madeiras', 'Wood', 'Maderas', '#ceaa74', 'timber', { gloss: 0.3, cost: 290, aparencia: tx('basica:Wood022', 1.2, 0.55), fisico: FIS.madeira() }),
    mk(lang, 'mat_freijo', 'Madeira Freijó', 'Freijo Wood', 'Madera Freijó', 'Madeiras', 'Wood', 'Maderas', '#b09065', 'timber', { gloss: 0.35, cost: 280, aparencia: tx('basica:Wood048', 1.2, 0.55), fisico: FIS.madeira() }),
    mk(lang, 'mat_cumaru', 'Madeira Cumaru', 'Cumaru Wood', 'Madera Cumaru', 'Madeiras', 'Wood', 'Maderas', '#683817', 'timber', { gloss: 0.42, cost: 380, aparencia: tx('basica:Wood026', 1.2, 0.48), fisico: FIS.madeira() }),
    mk(lang, 'mat_nogueira', 'Madeira Nogueira', 'Walnut Wood', 'Madera Nogal', 'Madeiras', 'Wood', 'Maderas', '#41342e', 'timber', { gloss: 0.4, cost: 360, aparencia: tx('basica:Wood051', 1.2, 0.5), fisico: FIS.madeira() }),
    mk(lang, 'mat_piso_madeira', 'Piso de Madeira', 'Wood Flooring', 'Piso de Madera', 'Madeiras', 'Wood', 'Maderas', '#9a7a5d', 'timber', { gloss: 0.45, cost: 320, aparencia: tx('basica:WoodFloor051', 1.5, 0.45), fisico: FIS.madeira() }),
    mk(lang, 'mat_mdf_branco', 'MDF Branco', 'White MDF', 'MDF Blanco', 'Marcenaria e Lacas', 'Cabinetry & Lacquers', 'Carpintería y Lacas', '#eceae4', 'none', { gloss: 0.52, cost: 180, aparencia: txRelevo('Wood022', '#eceae4', 0.48) }),
    mk(lang, 'mat_laca_preta', 'Laca Preta', 'Black Lacquer', 'Laca Negra', 'Marcenaria e Lacas', 'Cabinetry & Lacquers', 'Carpintería y Lacas', '#282b30', 'none', { gloss: 0.78, cost: 240, aparencia: txRelevo('Plaster003', '#282b30', 0.22) }),
    mk(lang, 'mat_laca_branca', 'Laca Branca', 'White Lacquer', 'Laca Blanca', 'Marcenaria e Lacas', 'Cabinetry & Lacquers', 'Carpintería y Lacas', '#f0f1f3', 'none', { gloss: 0.78, cost: 240, aparencia: txRelevo('Plaster003', '#f0f1f3', 0.22) }),
    mk(lang, 'mat_quartzo_branco', 'Quartzo Branco', 'White Quartz', 'Cuarzo Blanco', 'Pedras e Mármores', 'Stone & Marble', 'Piedras y Mármoles', '#e6e4de', 'none', { gloss: 0.86, cost: 620, aparencia: txRelevo('Marble001', '#e6e4de', 0.14) }),
    mk(lang, 'mat_inox', 'Aço Inox', 'Stainless Steel', 'Acero Inoxidable', 'Metais', 'Metals', 'Metales', '#cdd2d6', 'steel', { category: 'metal', gloss: 0.76, cost: 460, aparencia: { cor: '#cdd2d6', metal: 0.96, rugosidade: 0.24, textura: { imagemId: 'basica:Metal032', escalaMetros: 0.6, rotacao: 0, deslocamento: [0, 0], repetir: true } } }),

    // Esquadrias PBR (6)
    mk(lang, 'mat_aluminio_preto', 'Alumínio Preto', 'Black Aluminum', 'Aluminio Negro', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#282c32', 'aluminum', { category: 'metal', unit: 'm', gloss: 0.66, cost: 190, aparencia: txRelevo('Metal032', '#282c32', 0.34, 0.94) }),
    mk(lang, 'mat_aluminio_branco', 'Alumínio Branco', 'White Aluminum', 'Aluminio Blanco', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#edeff2', 'aluminum', { category: 'metal', unit: 'm', gloss: 0.68, cost: 185, aparencia: txRelevo('Metal032', '#edeff2', 0.32, 0.92) }),
    mk(lang, 'mat_aluminio_bronze', 'Alumínio Bronze', 'Bronze Aluminum', 'Aluminio Bronce', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#6e5642', 'aluminum', { category: 'metal', unit: 'm', gloss: 0.7, cost: 205, aparencia: txRelevo('Metal032', '#6e5642', 0.3, 0.94) }),
    mk(lang, 'mat_aluminio_anodizado', 'Alumínio Anodizado', 'Anodized Aluminum', 'Aluminio Anodizado', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#b8bec4', 'aluminum', { category: 'metal', unit: 'm', gloss: 0.72, cost: 195, aparencia: { cor: '#b8bec4', metal: 0.94, rugosidade: 0.28, textura: { imagemId: 'basica:Metal032', escalaMetros: 0.6, rotacao: 0, deslocamento: [0, 0], repetir: true } } }),
    mk(lang, 'mat_pvc_branco', 'PVC Branco', 'White PVC', 'PVC Blanco', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#ebeae4', 'none', { unit: 'm', gloss: 0.55, cost: 165, aparencia: txRelevo('Plaster003', '#ebeae4', 0.45) }),
    mk(lang, 'mat_pvc_amadeirado', 'PVC Amadeirado', 'Woodgrain PVC', 'PVC Amaderado', 'Esquadrias e Perfis', 'Frames & Profiles', 'Carpintería y Perfiles', '#b88b58', 'cross', { unit: 'm', gloss: 0.4, cost: 195, aparencia: tx('basica:Wood022', 0.8, 0.48) }),

    // Tijolos, Pedras e Fachadas PBR (9)
    mk(lang, 'mat_tijolinho_ingles', 'Tijolo Aparente Tradicional', 'Exposed Red Brick', 'Ladrillo Visto Tradicional', 'Cerâmicas e Tijolos', 'Ceramic & Brick', 'Cerámicas y Ladrillos', '#a7705e', 'diagonal', { gloss: 0.1, cost: 160, aparencia: tx('basica:Bricks051', 1.2, 0.85), fisico: FIS.alvenaria() }),
    mk(lang, 'mat_tijolo_escuro', 'Tijolo Aparente Rústico', 'Rustic Exposed Brick', 'Ladrillo Visto Rústico', 'Cerâmicas e Tijolos', 'Ceramic & Brick', 'Cerámicas y Ladrillos', '#b49174', 'diagonal', { gloss: 0.1, cost: 170, aparencia: tx('basica:Bricks090', 1.2, 0.85), fisico: FIS.alvenaria() }),
    mk(lang, 'mat_tijolinho_branco', 'Tijolinho Branco', 'White Brick', 'Ladrillo Blanco', 'Cerâmicas e Tijolos', 'Ceramic & Brick', 'Cerámicas y Ladrillos', '#dbd6d2', 'diagonal', { gloss: 0.15, cost: 175, aparencia: tx('basica:Bricks060', 1.2, 0.8), fisico: FIS.alvenaria() }),
    mk(lang, 'mat_marmore_carrara', 'Mármore Branco Carrara', 'Carrara White Marble', 'Mármol Blanco Carrara', 'Pedras e Mármores', 'Stone & Marble', 'Piedras y Mármoles', '#dfddd7', 'none', { gloss: 0.82, cost: 680, aparencia: tx('basica:Marble001', 1.6, 0.18), fisico: FIS.pedra() }),
    mk(lang, 'mat_granito_sao_gabriel', 'Granito Cinza', 'Gray Granite', 'Granito Gris', 'Pedras e Mármores', 'Stone & Marble', 'Piedras y Mármoles', '#b4b1ac', 'stone', { gloss: 0.72, cost: 340, aparencia: tx('basica:Granite002A', 1.0, 0.42), fisico: FIS.pedra() }),
    mk(lang, 'mat_pedra_fachada', 'Pedra Natural de Fachada', 'Natural Facade Stone', 'Piedra Natural de Fachada', 'Pedras e Mármores', 'Stone & Marble', 'Piedras y Mármoles', '#7a756c', 'stone', { gloss: 0.12, cost: 310, aparencia: tx('basica:Rock020', 1.5, 0.86) }),
    mk(lang, 'mat_porcelanato_fachada', 'Porcelanato de Fachada', 'Facade Porcelain Tile', 'Porcelanato de Fachada', 'Fachadas e Revestimentos', 'Facades & Cladding', 'Fachadas y Revestimientos', '#e0dbd2', 'none', { gloss: 0.78, cost: 240, aparencia: tx('basica:Tiles074', 1.2, 0.22) }),
    mk(lang, 'mat_madeira_fachada', 'Madeira de Fachada', 'Timber Cladding', 'Madera de Fachada', 'Fachadas e Revestimentos', 'Facades & Cladding', 'Fachadas y Revestimientos', '#9c6e46', 'timber', { gloss: 0.28, cost: 340, aparencia: tx('basica:WoodSiding008', 1.4, 0.62) }),
    mk(lang, 'mat_acm_fachada', 'ACM Metálico de Fachada', 'Architectural ACM Cladding', 'ACM Metálico de Fachada', 'Fachadas e Revestimentos', 'Facades & Cladding', 'Fachadas y Revestimientos', '#c5cad0', 'aluminum', { category: 'metal', gloss: 0.75, cost: 340, aparencia: txRelevo('Metal032', '#c5cad0', 0.25, 0.92) }),

    // Complemento CC0 com cor + normal + rugosidade em escala real (7)
    mk(lang, 'mat_porcelanato', 'Porcelanato Polido', 'Polished Porcelain Tile', 'Porcelanato Pulido', 'Cerâmicas e Tijolos', 'Ceramic & Brick', 'Cerámicas y Ladrillos', '#e6e2da', 'none', { gloss: 0.84, cost: 210, aparencia: tx('basica:Tiles074', 1.2, 0.16) }),
    mk(lang, 'mat_ceramica_revestimento', 'Cerâmica Acetinada', 'Satin Ceramic Tile', 'Cerámica Satinada', 'Cerâmicas e Tijolos', 'Ceramic & Brick', 'Cerámicas y Ladrillos', '#c7bfb5', 'none', { gloss: 0.62, cost: 145, aparencia: tx('basica:Tiles093', 0.9, 0.38) }),
    mk(lang, 'mat_concreto_aparente', 'Concreto Aparente', 'Architectural Concrete', 'Hormigón Visto', 'Pedras e Mármores', 'Stone & Marble', 'Piedras y Mármoles', '#8d9094', 'concrete', { gloss: 0.2, cost: 260, aparencia: tx('basica:Concrete034', 2.0, 0.8) }),
    // Implantação: pavimentos da rua e do passeio
    mk(lang, 'mat_asfalto', 'Asfalto', 'Asphalt', 'Asfalto', 'Pavimentação', 'Paving', 'Pavimentación', '#4a4b4e', 'gravel', { category: 'asphalt', gloss: 0.08, cost: 95, aparencia: txRelevo('Concrete034', '#4a4b4e', 0.94), fisico: FIS.concreto() }),
    mk(lang, 'mat_piso_passeio', 'Piso de Passeio em Concreto', 'Sidewalk Concrete Paving', 'Pavimento de Acera de Hormigón', 'Pavimentação', 'Paving', 'Pavimentación', '#bcb8ae', 'concrete', { category: 'concrete', gloss: 0.08, cost: 90, aparencia: txRelevo('Concrete034', '#bcb8ae', 0.9) }),
    mk(lang, 'mat_tecido_linho', 'Tecido Linho', 'Linen Fabric', 'Tela Lino', 'Tecidos e Estofados', 'Fabrics', 'Telas y Tapizados', '#bfb7ab', 'none', { category: 'fabric', gloss: 0.12, cost: 130, aparencia: tx('basica:Fabric030', 0.45, 0.88) }),
    mk(lang, 'mat_pintura_texturizada', 'Pintura Texturizada', 'Textured Plaster Paint', 'Pintura Texturizada', 'Tintas e Cores', 'Paints & Colors', 'Pinturas y Colores', '#e4e0d8', 'none', { gloss: 0.15, cost: 65, aparencia: tx('basica:Plaster003', 1.2, 0.85) }),
    mk(lang, 'mat_metal_escovado', 'Metal Escovado', 'Brushed Metal', 'Metal Cepillado', 'Metais', 'Metals', 'Metales', '#b8bdc2', 'steel', { category: 'metal', gloss: 0.7, cost: 420, aparencia: { metal: 0.95, rugosidade: 0.3, textura: { imagemId: 'basica:Metal032', escalaMetros: 0.6, rotacao: 0, deslocamento: [0, 0], repetir: true } } }),
    mk(lang, 'mat_piso_vinilico', 'Piso Vinílico Amadeirado', 'Vinyl Wood Plank', 'Piso Vinílico Amaderado', 'Madeiras', 'Wood', 'Maderas', '#a58464', 'cross', { gloss: 0.64, cost: 185, aparencia: tx('basica:WoodFloor043', 1.5, 0.36) }),
  ];
}
