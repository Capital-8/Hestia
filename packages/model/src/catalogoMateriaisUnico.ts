import type { Lang } from './i18n.ts';
import type { MaterialAparencia, MaterialTipoRender } from './materialBlocks.ts';
import type { HatchKind, Material } from './types.ts';

/**
 * Catálogo ÚNICO de materiais de peça (0.2.9, regra do dono de 13/12): o mesmo registro serve o gerenciador de
 * materiais, as famílias/componentes, o editor de móveis, o 3D normal e a cena exportada ao render.
 *
 * Cada material tem um id canônico (`comp_*` para peças, `mat_*` para o catálogo de projeto) e apelidos antigos.
 * `MAPA_MATERIAL_PECA` resolve o apelido para o id canônico sem renomear nada no projeto: o id pedido é preservado
 * (`materialDoCatalogoUnico('mat_carvalho_claro')` devolve um `Material` com id `mat_carvalho_claro` e a MESMA
 * aparência do canônico `comp_carvalho`).
 *
 * Aparência: `texturaId` é a receita procedural (`comp_*`/`basica:*`) ou a imagem do catálogo; `escalaMetros` é a
 * mesma dos três caminhos (o 3D projeta triplanar com 1/1,35 m e o render usa `sizeM = 1/1,35`); `rotacaoGraus` é a
 * direção do veio (0 nos padrões atuais). Tecidos levam `sheen` (o lóbulo existe no sidecar, `SceneSheen`) ou
 * `semSheen` (couro, que tem especular suave e relevo de poros, sem o lóbulo de tecido).
 */

/** Metros por repetição dos acabamentos procedurais, igual ao `SIZE_M_ACABAMENTO_PROCEDURAL` do render. */
export const ESCALA_MATERIAL_PROCEDURAL_M = 1 / 1.35;
/** Ladrilho do tecido procedural: 16 cm com trama de 4 a 6 mm (a repetição some na variação lenta de baixo contraste). */
export const ESCALA_TECIDO_M = 0.16;

export type GrupoMovel = 'madeira' | 'laca' | 'pedra' | 'vidro' | 'metal' | 'tecido';
export type GrupoInstalacao = 'plastico' | 'metal' | 'mineral' | 'neutro';
export type FonteMaterialUnico = 'movel' | 'papel' | 'instalacao' | 'tecido';

export interface NomesMaterialUnico {
  pt: string;
  en: string;
  es: string;
  classePt?: string;
  classeEn?: string;
  classeEs?: string;
}

export interface DefinicaoMaterialUnico {
  id: string;
  apelidos: readonly string[];
  nomes: NomesMaterialUnico;
  fonte: FonteMaterialUnico;
  grupoMovel?: GrupoMovel;
  grupoInstalacao?: GrupoInstalacao;
  hachura: HatchKind;
  categoria?: string;
  cor: string;
  gloss: number;
  opacidade: number;
  /** Unidade de custo/quantitativo (`m2` padrão). */
  unidade?: 'm2' | 'm3' | 'm';
  custo?: number;
  metal?: number;
  rugosidade?: number;
  sheen?: { cor?: string; rugosidade?: number; intensidade?: number };
  /** Tecido que NÃO usa o lóbulo de sheen (couro): `pbrEstendido` não cria o sheen automático da categoria. */
  semSheen?: boolean;
  anisotropia?: { forca?: number; rotacaoGraus?: number };
  tipo?: MaterialTipoRender;
  /** Receita/imagem da textura de cor: id `comp_*` (gerador procedural do 3D) ou `basica:*`. */
  texturaId?: string;
  escalaMetros?: number;
  rotacaoGraus?: number;
  relevoTipo?: 'normal' | 'altura';
  /** Material PBR do projeto equivalente (pacote de móveis), quando existe. */
  materialProjetoId?: string;
  /** Id com que o material aparece no catálogo do projeto (`DEFAULT_MATERIALS`). */
  idCatalogoProjeto?: string;
}

const COMP: readonly DefinicaoMaterialUnico[] = [
  // Marcenaria / pedra / vidro / metal (mesmos valores do catálogo de acabamentos e do gerador procedural do 3D).
  { id: 'comp_carvalho', apelidos: ['mat_carvalho_claro'], nomes: { pt: 'MDF Carvalho Natural', en: 'Natural Oak MDF', es: 'MDF Roble Natural' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#c9a176', gloss: 0.25, opacidade: 1, rugosidade: 0.62, texturaId: 'comp_carvalho', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_freijo', apelidos: ['mat_freijo'], nomes: { pt: 'MDF Louro Freijó', en: 'Freijo MDF', es: 'MDF Freijó' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#9e6b43', gloss: 0.28, opacidade: 1, rugosidade: 0.58, texturaId: 'comp_freijo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_freijo' },
  { id: 'comp_nogueira', apelidos: ['mat_nogueira'], nomes: { pt: 'MDF Nogueira Escura', en: 'Dark Walnut MDF', es: 'MDF Nogal Oscuro' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#5c3c28', gloss: 0.28, opacidade: 1, rugosidade: 0.56, texturaId: 'comp_nogueira', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_nogueira' },
  { id: 'comp_branco', apelidos: ['mat_laca_branca'], nomes: { pt: 'Laca Branca Acetinada', en: 'Satin White Lacquer', es: 'Laca Blanca Satinada' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#f4f4f1', gloss: 0.42, opacidade: 1, rugosidade: 0.36, texturaId: 'comp_branco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_branca' },
  { id: 'comp_offwhite', apelidos: ['mat_mdf_branco'], nomes: { pt: 'Laca Off-White', en: 'Off-White Lacquer', es: 'Laca Off-White' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#e6dfd3', gloss: 0.4, opacidade: 1, rugosidade: 0.38, texturaId: 'comp_offwhite', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_grafite', apelidos: ['mat_laca_preta'], nomes: { pt: 'Laca Grafite Fosca', en: 'Matte Graphite Lacquer', es: 'Laca Grafito Mate' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#3c4046', gloss: 0.3, opacidade: 1, rugosidade: 0.48, texturaId: 'comp_grafite', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_preta' },
  { id: 'comp_sage', apelidos: [], nomes: { pt: 'Laca Verde Sage', en: 'Sage Green Lacquer', es: 'Laca Verde Salvia' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#7d8f82', gloss: 0.35, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_sage', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_calacatta', apelidos: ['mat_quartzo_branco'], nomes: { pt: 'Quartzo Calacatta', en: 'Calacatta Quartz', es: 'Cuarzo Calacatta' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#f0ede6', gloss: 0.65, opacidade: 1, rugosidade: 0.22, texturaId: 'comp_calacatta', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_quartzo_branco' },
  { id: 'comp_preto_sg', apelidos: ['mat_granito_sao_gabriel'], nomes: { pt: 'Granito Preto São Gabriel', en: 'Black Granite', es: 'Granito Negro' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#25272b', gloss: 0.68, opacidade: 1, rugosidade: 0.2, texturaId: 'comp_preto_sg', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_vidro_fume', apelidos: ['mat_vidro_fume'], nomes: { pt: 'Vidro Reflecta Fumê', en: 'Smoked Glass', es: 'Vidrio Ahumado' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#49525c', gloss: 0.9, opacidade: 0.42, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_fume', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_fume' },
  { id: 'comp_vidro_incolor', apelidos: ['mat_vidro'], nomes: { pt: 'Vidro Incolor', en: 'Clear Glass', es: 'Vidrio Incoloro' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#cfe6ea', gloss: 0.9, opacidade: 0.3, rugosidade: 0.06, metal: 0.1, tipo: 'vidro', texturaId: 'comp_vidro_incolor', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro' },
  { id: 'comp_vidro_bronze', apelidos: ['mat_vidro_bronze'], nomes: { pt: 'Vidro Bronze', en: 'Bronze Glass', es: 'Vidrio Bronce' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#8a6a4a', gloss: 0.9, opacidade: 0.4, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_bronze', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_bronze' },
  { id: 'comp_vidro_verde', apelidos: ['mat_vidro_verde'], nomes: { pt: 'Vidro Verde', en: 'Green Glass', es: 'Vidrio Verde' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#5f8f7f', gloss: 0.9, opacidade: 0.4, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_verde', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_verde' },
  { id: 'comp_marmore_escuro', apelidos: [], nomes: { pt: 'Mármore Nero Marquina', en: 'Nero Marquina Marble', es: 'Mármol Nero Marquina' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#2b2d31', gloss: 0.7, opacidade: 1, rugosidade: 0.2, texturaId: 'comp_marmore_escuro', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_madeira_clara', apelidos: [], nomes: { pt: 'MDF Madeira Clara', en: 'Light Wood MDF', es: 'MDF Madera Clara' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#e2c9a0', gloss: 0.25, opacidade: 1, rugosidade: 0.6, texturaId: 'comp_madeira_clara', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_aluminio', apelidos: ['mat_inox', 'mat_aluminio'], nomes: { pt: 'Alumínio Escovado', en: 'Brushed Aluminum', es: 'Aluminio Cepillado' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'solid', categoria: 'metal', cor: '#b9bec4', gloss: 0.78, opacidade: 1, rugosidade: 0.28, metal: 0.72, tipo: 'metal', texturaId: 'comp_aluminio', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_inox' },
  { id: 'comp_cobre', apelidos: ['mat_cobre', 'mat_aluminio_bronze'], nomes: { pt: 'Bronze / Cobre', en: 'Bronze / Copper', es: 'Bronce / Cobre' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'solid', categoria: 'metal', cor: '#b47a4c', gloss: 0.78, opacidade: 1, rugosidade: 0.28, metal: 0.72, tipo: 'metal', texturaId: 'comp_cobre', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_aluminio_bronze' },
  { id: 'comp_aco_preto_fosco', apelidos: ['mat_aco_preto_fosco'], nomes: { pt: 'Aço Preto Fosco', en: 'Matte Black Steel', es: 'Acero Negro Mate' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'solid', categoria: 'metal', cor: '#2a2c2f', gloss: 0.35, opacidade: 1, rugosidade: 0.55, metal: 0.6, tipo: 'metal', texturaId: 'comp_aco_preto_fosco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_inox_escovado', apelidos: ['mat_inox_escovado'], nomes: { pt: 'Inox Escovado', en: 'Brushed Stainless Steel', es: 'Acero Inoxidable Cepillado' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'solid', categoria: 'metal', cor: '#c3c6c9', gloss: 0.72, opacidade: 1, rugosidade: 0.34, metal: 0.8, tipo: 'metal', texturaId: 'comp_inox_escovado', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_laton', apelidos: ['mat_laton'], nomes: { pt: 'Latão', en: 'Brass', es: 'Latón' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'solid', categoria: 'metal', cor: '#c2a04e', gloss: 0.8, opacidade: 1, rugosidade: 0.3, metal: 0.8, tipo: 'metal', texturaId: 'comp_laton', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_tecido_linho', apelidos: ['mat_tecido_linho'], nomes: { pt: 'Tecido Linho', en: 'Linen Fabric', es: 'Tela Lino', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#bfb7ab', gloss: 0.12, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#bfb7ab', rugosidade: 0.55, intensidade: 0.5 }, texturaId: 'basica:Fabric030', escalaMetros: 0.45, materialProjetoId: 'mat_tecido_linho' },
  // Tecidos 0.2.9 — textura procedural simples no gerador do 3D (a MESMA receita vai ao render).
  { id: 'comp_tecido_couro', apelidos: ['mat_couro'], nomes: { pt: 'Couro Natural', en: 'Natural Leather', es: 'Cuero Natural', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#6b4a35', gloss: 0.54, opacidade: 1, rugosidade: 0.62, tipo: 'tecido', semSheen: true, relevoTipo: 'normal', texturaId: 'comp_tecido_couro', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_couro', custo: 340 },
  { id: 'comp_tecido_couro_sintetico', apelidos: ['mat_couro_sintetico'], nomes: { pt: 'Couro Sintético', en: 'Synthetic Leather', es: 'Cuero Sintético', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#4a3a33', gloss: 0.59, opacidade: 1, rugosidade: 0.55, tipo: 'tecido', semSheen: true, relevoTipo: 'normal', texturaId: 'comp_tecido_couro_sintetico', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_couro_sintetico', custo: 210 },
  { id: 'comp_tecido_veludo', apelidos: ['mat_veludo'], nomes: { pt: 'Veludo', en: 'Velvet', es: 'Terciopelo', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#3f2a4a', gloss: 0.34, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#6a4a7a', rugosidade: 0.35, intensidade: 0.95 }, texturaId: 'comp_tecido_veludo', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_veludo', custo: 290 },
  { id: 'comp_tecido_camurca', apelidos: ['mat_camurca'], nomes: { pt: 'Camurça', en: 'Suede', es: 'Ante', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#8a6a4f', gloss: 0.38, opacidade: 1, rugosidade: 0.82, tipo: 'tecido', sheen: { cor: '#a08060', rugosidade: 0.6, intensidade: 0.45 }, texturaId: 'comp_tecido_camurca', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_camurca', custo: 260 },
  { id: 'comp_tecido_algodao', apelidos: ['mat_algodao'], nomes: { pt: 'Algodão', en: 'Cotton', es: 'Algodón', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#e8e2d6', gloss: 0.4, opacidade: 1, rugosidade: 0.8, tipo: 'tecido', sheen: { cor: '#e8e2d6', rugosidade: 0.6, intensidade: 0.45 }, texturaId: 'comp_tecido_algodao', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_algodao', custo: 110 },
  { id: 'comp_tecido_chenille', apelidos: ['mat_chenille'], nomes: { pt: 'Chenille / Bouclé', en: 'Chenille / Bouclé', es: 'Chenilla / Bouclé', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#b9a58f', gloss: 0.36, opacidade: 1, rugosidade: 0.85, tipo: 'tecido', sheen: { cor: '#cbb79f', rugosidade: 0.45, intensidade: 0.8 }, texturaId: 'comp_tecido_chenille', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_chenille', custo: 240 },
  { id: 'comp_tecido_la', apelidos: ['mat_la_tecido'], nomes: { pt: 'Lã', en: 'Wool', es: 'Lana', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#9a8f7d', gloss: 0.34, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#b0a48f', rugosidade: 0.65, intensidade: 0.6 }, texturaId: 'comp_tecido_la', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_la_tecido', custo: 250 },
  { id: 'comp_tecido_voil', apelidos: ['mat_voil'], nomes: { pt: 'Voil', en: 'Voile', es: 'Voile', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#f0ece4', gloss: 0.47, opacidade: 0.35, rugosidade: 0.7, tipo: 'tecido', sheen: { cor: '#ffffff', rugosidade: 0.7, intensidade: 0.3 }, texturaId: 'comp_tecido_voil', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_voil', custo: 90 },
  { id: 'comp_tecido_blackout', apelidos: ['mat_blackout'], nomes: { pt: 'Blackout', en: 'Blackout', es: 'Blackout', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#25262a', gloss: 0.31, opacidade: 1, rugosidade: 0.92, tipo: 'tecido', sheen: { cor: '#3a3b40', rugosidade: 0.8, intensidade: 0.1 }, texturaId: 'comp_tecido_blackout', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_blackout', custo: 160 },

  // Papéis base do componente (corpo, porta, tampo, fundo, rodapé).
  { id: 'comp_corpo', apelidos: [], nomes: { pt: 'Componente · corpo', en: 'Component · body', es: 'Componente · cuerpo' }, fonte: 'papel', hachura: 'solid', categoria: 'wood', cor: '#c9a176', gloss: 0.25, opacidade: 1, rugosidade: 0.62, texturaId: 'comp_corpo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_porta', apelidos: [], nomes: { pt: 'Componente · porta', en: 'Component · door', es: 'Componente · puerta' }, fonte: 'papel', hachura: 'solid', categoria: 'paint', cor: '#ede7dc', gloss: 0.4, opacidade: 1, rugosidade: 0.38, texturaId: 'comp_porta', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_tampo', apelidos: [], nomes: { pt: 'Componente · tampo', en: 'Component · top', es: 'Componente · encimera' }, fonte: 'papel', hachura: 'solid', categoria: 'stone', cor: '#e9e5dc', gloss: 0.6, opacidade: 1, rugosidade: 0.24, texturaId: 'comp_tampo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_fundo', apelidos: [], nomes: { pt: 'Componente · fundo', en: 'Component · back', es: 'Componente · fondo' }, fonte: 'papel', hachura: 'solid', categoria: 'wood', cor: '#c2b59f', gloss: 0.15, opacidade: 1, rugosidade: 0.72, texturaId: 'comp_fundo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_rodape', apelidos: [], nomes: { pt: 'Componente · rodapé', en: 'Component · base', es: 'Componente · zócalo' }, fonte: 'papel', hachura: 'solid', categoria: 'paint', cor: '#3c4046', gloss: 0.3, opacidade: 1, rugosidade: 0.5, texturaId: 'comp_rodape', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_preta' },

  // Instalações (PVC, metais, concreto e neutro): mesma aparência no editor, no 3D e no render.
  { id: 'comp_pvc_branco', apelidos: ['mat_pvc', 'mat_pvc_branco'], nomes: { pt: 'PVC branco (esgoto)', en: 'White PVC (drain)', es: 'PVC blanco (desagüe)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f1f1ec', gloss: 0.42, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_pvc_branco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_bege', apelidos: ['mat_pvc_bege'], nomes: { pt: 'PVC bege (esgoto reforçado)', en: 'Beige PVC (reinforced drain)', es: 'PVC beige (desagüe reforzado)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#d9cdb1', gloss: 0.4, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_bege', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_marrom', apelidos: ['mat_pvc_marrom'], nomes: { pt: 'PVC marrom (água fria soldável)', en: 'Brown PVC (cold water)', es: 'PVC marrón (agua fría)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#a8592e', gloss: 0.4, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_marrom', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_azul', apelidos: ['mat_pvc_azul'], nomes: { pt: 'PVC azul (água fria)', en: 'Blue PVC (cold water)', es: 'PVC azul (agua fría)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#2f6db0', gloss: 0.4, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_pvc_azul', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_cinza', apelidos: ['mat_pvc_cinza'], nomes: { pt: 'PVC cinza (eletroduto, ventilação)', en: 'Gray PVC (conduit)', es: 'PVC gris (conducto)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#8d9399', gloss: 0.35, opacidade: 1, rugosidade: 0.46, texturaId: 'comp_pvc_cinza', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_amarelo', apelidos: ['mat_pvc_amarelo'], nomes: { pt: 'PVC amarelo (eletroduto corrugado, CONFERIR)', en: 'Yellow PVC (corrugated conduit, CHECK)', es: 'PVC amarillo (conducto corrugado, CONFERIR)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#e8c21c', gloss: 0.38, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_amarelo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_laranja', apelidos: ['mat_pvc_laranja'], nomes: { pt: 'PVC laranja (eletroduto corrugado reforçado, CONFERIR)', en: 'Orange PVC (reinforced conduit, CHECK)', es: 'PVC naranja (conducto reforzado, CONFERIR)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#e07a1f', gloss: 0.38, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_laranja', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_aco_galv', apelidos: ['mat_aco_galvanizado'], nomes: { pt: 'Aço galvanizado', en: 'Galvanized steel', es: 'Acero galvanizado' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'diagonal', categoria: 'metal', cor: '#aeb5bc', gloss: 0.7, opacidade: 1, rugosidade: 0.34, metal: 0.7, tipo: 'metal', texturaId: 'comp_aco_galv', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_aco', apelidos: ['mat_aco', 'mat_metal'], nomes: { pt: 'Aço', en: 'Steel', es: 'Acero' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'diagonal', categoria: 'metal', cor: '#8a9098', gloss: 0.65, opacidade: 1, rugosidade: 0.38, metal: 0.72, tipo: 'metal', texturaId: 'comp_aco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_concreto', apelidos: ['mat_concreto'], nomes: { pt: 'Concreto', en: 'Concrete', es: 'Hormigón' }, fonte: 'instalacao', grupoInstalacao: 'mineral', hachura: 'cross', categoria: 'concrete', cor: '#a8a59e', gloss: 0.12, opacidade: 1, rugosidade: 0.91 },
  { id: 'comp_cromado', apelidos: ['mat_cromado'], nomes: { pt: 'Metal cromado', en: 'Chrome', es: 'Metal cromado' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'diagonal', categoria: 'metal', cor: '#d2d6dc', gloss: 0.9, opacidade: 1, rugosidade: 0.33, metal: 0.95, tipo: 'metal' },
  { id: 'comp_latao', apelidos: ['mat_latao'], nomes: { pt: 'Latão', en: 'Brass', es: 'Latón' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'diagonal', categoria: 'metal', cor: '#c8a24b', gloss: 0.78, opacidade: 1, rugosidade: 0.42, metal: 0.85, tipo: 'metal' },
  { id: 'comp_vermelho_incendio', apelidos: ['mat_vermelho_incendio'], nomes: { pt: 'Esmalte vermelho (incêndio)', en: 'Red enamel (fire)', es: 'Esmalte rojo (incendio)' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'solid', categoria: 'paint', cor: '#c4221d', gloss: 0.55, opacidade: 1, rugosidade: 0.59 },
  { id: 'comp_preto_fosco', apelidos: ['mat_preto'], nomes: { pt: 'Polímero preto fosco', en: 'Matte black polymer', es: 'Polímero negro mate' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#2b2e33', gloss: 0.25, opacidade: 1, rugosidade: 0.81 },
  { id: 'comp_branco_eletrico', apelidos: ['mat_eletro'], nomes: { pt: 'Termoplástico branco', en: 'White thermoplastic', es: 'Termoplástico blanco' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f3f2ed', gloss: 0.45, opacidade: 1, rugosidade: 0.66 },
  { id: 'comp_cinza_quadro', apelidos: ['mat_cinza_quadro'], nomes: { pt: 'Chapa pintada cinza', en: 'Painted gray sheet', es: 'Chapa pintada gris' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'solid', categoria: 'metal', cor: '#c6cbd0', gloss: 0.45, opacidade: 1, rugosidade: 0.66, metal: 0.4, tipo: 'metal' },
  { id: 'comp_cinza_neutro', apelidos: [], nomes: { pt: 'Neutro (sem material)', en: 'Neutral (no material)', es: 'Neutro (sin material)' }, fonte: 'instalacao', grupoInstalacao: 'neutro', hachura: 'solid', categoria: 'other', cor: '#a9adb2', gloss: 0.3, opacidade: 1, rugosidade: 0.78 },
];

const POR_ID = new Map<string, DefinicaoMaterialUnico>();
for (const d of COMP) {
  POR_ID.set(d.id, d);
  for (const a of d.apelidos) POR_ID.set(a, d);
}

/** Definição canônica do material (aceita id canônico ou apelido antigo). */
export function definicaoMaterialUnico(id: string | undefined | null): DefinicaoMaterialUnico | undefined {
  return id ? POR_ID.get(id) : undefined;
}

/** Id canônico do material (`mat_*`/`comp_*` antigos resolvem para o mesmo registro). */
export function idCanonicoDeMaterial(id: string | undefined | null): string | undefined {
  return definicaoMaterialUnico(id)?.id;
}

/** Apelido antigo → id canônico (`mat_carvalho_claro` → `comp_carvalho`; `comp_tecido_couro` é canônico). */
export const MAPA_MATERIAL_PECA: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(COMP.flatMap((d) => d.apelidos.map((a) => [a, d.id] as const))),
);

/** Nome do material no idioma pedido (PT/EN/ES; demais idiomas caem no EN, como o resto do catálogo). */
export function nomeDoMaterialUnico(id: string, lang: Lang = 'pt'): string | undefined {
  const d = definicaoMaterialUnico(id);
  if (!d) return undefined;
  return lang === 'pt' ? d.nomes.pt : lang === 'es' ? d.nomes.es : d.nomes.en;
}

function classeDoMaterial(d: DefinicaoMaterialUnico, lang: Lang): string | undefined {
  const pt = d.nomes.classePt;
  if (pt === undefined) return undefined;
  return lang === 'pt' ? pt : lang === 'es' ? (d.nomes.classeEs ?? d.nomes.classeEn ?? pt) : (d.nomes.classeEn ?? pt);
}

/** Aparência no vocabulário do `Material` (a mesma para editor, 3D e render). */
export function aparenciaDoCatalogoUnico(id: string): MaterialAparencia | undefined {
  const d = definicaoMaterialUnico(id);
  if (!d) return undefined;
  const ap: MaterialAparencia = {};
  if (d.tipo !== undefined) ap.tipo = d.tipo;
  if (d.rugosidade !== undefined) ap.rugosidade = d.rugosidade;
  if (d.metal !== undefined) ap.metal = d.metal;
  if (d.opacidade !== 1) ap.opacidade = d.opacidade;
  if (d.sheen !== undefined) ap.sheen = { ...d.sheen };
  if (d.semSheen === true) ap.semSheen = true;
  if (d.anisotropia !== undefined) ap.anisotropia = { ...d.anisotropia };
  if (d.relevoTipo !== undefined) ap.relevoTipo = d.relevoTipo;
  if (d.texturaId !== undefined) {
    ap.textura = {
      imagemId: d.texturaId,
      escalaMetros: d.escalaMetros ?? ESCALA_MATERIAL_PROCEDURAL_M,
      rotacao: d.rotacaoGraus ?? 0,
      deslocamento: [0, 0],
      repetir: true,
    };
  }
  return Object.keys(ap).length > 0 ? ap : undefined;
}

/**
 * Material completo do catálogo único. O `id` pedido é preservado (apelidos antigos abrem iguais); o nome vem do
 * registro canônico. Ausente = `undefined` (nunca lança).
 */
export function materialDoCatalogoUnico(id: string, lang: Lang = 'pt'): Material | undefined {
  const d = definicaoMaterialUnico(id);
  if (!d) return undefined;
  const classe = classeDoMaterial(d, lang);
  const ap = aparenciaDoCatalogoUnico(id);
  return {
    id,
    name: nomeDoMaterialUnico(id, lang) ?? id,
    color: d.cor,
    hatch: d.hachura,
    gloss: d.gloss,
    opacity: d.opacidade,
    cost: d.custo ?? 0,
    unit: d.unidade ?? 'm2',
    ...(d.categoria !== undefined ? { category: d.categoria } : {}),
    ...(classe !== undefined ? { identidade: { classe } } : {}),
    ...(ap !== undefined ? { aparencia: ap } : {}),
  };
}

/** Todos os registros publicados no catálogo do projeto (materiais novos de tecido). */
export function definicoesDoCatalogoProjeto(): readonly DefinicaoMaterialUnico[] {
  return COMP.filter((d) => d.idCatalogoProjeto !== undefined);
}

/** Registros de uma fonte (visão de móvel, papel base, instalação ou tecido). */
export function definicoesPorFonte(fonte: FonteMaterialUnico): readonly DefinicaoMaterialUnico[] {
  return COMP.filter((d) => d.fonte === fonte);
}

/**
 * Materiais de tecido publicados na Biblioteca de materiais (categoria Tecidos), com o id de projeto (`mat_*`) do
 * catálogo único. Ficam FORA de `DEFAULT_MATERIALS`: o projeto antigo abre com os mesmos materiais de antes; o tecido
 * entra no projeto quando o usuário o aplica pela Biblioteca.
 */
export function materiaisTecidosDoCatalogo(lang: Lang = 'pt'): Material[] {
  return definicoesDoCatalogoProjeto()
    .map((d) => materialDoCatalogoUnico(d.idCatalogoProjeto!, lang))
    .filter((m): m is Material => m !== undefined);
}

/** Material PBR do projeto equivalente a um id do catálogo (aceita apelido; tecidos usam o id de catálogo). */
export function materialProjetoDoCatalogo(id: string): string | undefined {
  const d = definicaoMaterialUnico(id);
  return d?.materialProjetoId ?? d?.idCatalogoProjeto;
}
