import type { Lang } from './i18n.ts';
import type { MaterialAparencia, MaterialTipoRender } from './materialBlocks.ts';
import type { HatchKind, Material } from './types.ts';
import { CORES_PLACA } from './familia/biblioteca/placaFaceCores.ts';
import { MATERIAIS_LAMPADA } from './familia/biblioteca/lampadasMateriais.ts';
import { MATERIAIS_ESCALA } from './catalogoMateriaisEscala.ts';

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
export type FonteMaterialUnico = 'movel' | 'papel' | 'instalacao' | 'placa' | 'tecido' | 'terreno';

export interface NomesMaterialUnico {
  pt: string;
  en: string;
  es: string;
  de?: string;
  fr?: string;
  it?: string;
  pl?: string;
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
  /** 0.2.9: transmissão difusa 0..1 (voil deixa passar luz espalhada; blackout não declara = opaco). */
  transmissao?: number;
  /** 0.2.9: folha fina desenhada dos dois lados (voil, blackout). */
  duplaFace?: boolean;
  tipo?: MaterialTipoRender;
  /** Brilho próprio (emissivo): cor `#rrggbb` + força 0..1000 (difusor ou lâmpada acesa). */
  emissivo?: { cor: string; forca: number };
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

/** Material de instalação do catálogo único com nome nos sete idiomas (usado nos módulos DIN e seus acessórios). */
function materialDin(
  id: string,
  nomes: readonly [string, string, string, string, string, string, string],
  cor: string,
  gloss: number,
  rugosidade: number,
  extra: { grupo?: GrupoInstalacao; categoria?: string; metal?: number; tipo?: MaterialTipoRender; hachura?: HatchKind } = {},
): DefinicaoMaterialUnico {
  return {
    id,
    apelidos: [],
    nomes: { pt: nomes[0], en: nomes[1], es: nomes[2], de: nomes[3], fr: nomes[4], it: nomes[5], pl: nomes[6] },
    fonte: 'instalacao',
    grupoInstalacao: extra.grupo ?? 'plastico',
    hachura: extra.hachura ?? 'solid',
    categoria: extra.categoria ?? 'plastic',
    cor,
    gloss,
    opacidade: 1,
    rugosidade,
    ...(extra.metal !== undefined ? { metal: extra.metal } : {}),
    ...(extra.tipo !== undefined ? { tipo: extra.tipo } : {}),
  };
}

const MATERIAIS_MODULO_DIN: readonly DefinicaoMaterialUnico[] = [
  materialDin('comp_disjuntor_branco_acizentado', ['Corpo de disjuntor branco acinzentado', 'Grayish-white breaker body', 'Cuerpo de disyuntor blanco grisáceo', 'Grauweißes Schutzschaltergehäuse', 'Corps de disjoncteur blanc grisâtre', 'Corpo interruttore bianco grigiastro', 'Korpus wyłącznika biało-szary'], '#d9dcd7', 0.32, 0.72),
  materialDin('comp_dr_cinza_claro', ['Corpo de DR cinza claro', 'Light gray RCD body', 'Cuerpo de diferencial gris claro', 'Hellgraues FI-Gehäuse', 'Corps de différentiel gris clair', 'Corpo differenziale grigio chiaro', 'Korpus wyłącznika różnicowego jasnoszary'], '#c7cccb', 0.34, 0.7),
  materialDin('comp_dps_cinza_claro', ['Corpo de DPS cinza claro', 'Light gray SPD body', 'Cuerpo de protector gris claro', 'Hellgraues Überspannungsschutzgehäuse', 'Corps de parafoudre gris clair', 'Corpo scaricatore grigio chiaro', 'Korpus ochronnika jasnoszary'], '#ced2cf', 0.36, 0.68),
  materialDin('comp_tampa_cega_cinza_claro', ['Tampa cega cinza claro', 'Light gray blank cover', 'Tapa ciega gris claro', 'Hellgraue Blindabdeckung', 'Cache aveugle gris clair', 'Tappo cieco grigio chiaro', 'Zaślepka jasnoszara'], '#d2d5d2', 0.34, 0.7),
  materialDin('comp_geral_grafite_fosco', ['Caixa moldada grafite fosca', 'Matte graphite molded case', 'Caja moldeada grafito mate', 'Mattes Graphitgehäuse', 'Boîtier moulé graphite mat', 'Cassa stampata grafite opaca', 'Matowa obudowa grafitowa'], '#33363a', 0.22, 0.82),
  materialDin('comp_alavanca_vermelha', ['Alavanca vermelha', 'Red lever', 'Palanca roja', 'Roter Hebel', 'Levier rouge', 'Leva rossa', 'Czerwona dźwignia'], '#cf231d', 0.48, 0.46),
  materialDin('comp_alavanca_vermelho_escuro', ['Alavanca vermelho-escura', 'Dark red lever', 'Palanca rojo oscuro', 'Dunkelroter Hebel', 'Levier rouge foncé', 'Leva rosso scuro', 'Ciemnoczerwona dźwignia'], '#8f2024', 0.45, 0.5),
  materialDin('comp_alavanca_preta', ['Alavanca preta', 'Black lever', 'Palanca negra', 'Schwarzer Hebel', 'Levier noir', 'Leva nera', 'Czarna dźwignia'], '#24272b', 0.32, 0.66),
  materialDin('comp_alavanca_cinza', ['Alavanca cinza', 'Gray lever', 'Palanca gris', 'Grauer Hebel', 'Levier gris', 'Leva grigia', 'Szara dźwignia'], '#9aa0a5', 0.36, 0.62),
  materialDin('comp_botao_teste_vermelho', ['Botão de teste vermelho', 'Red test button', 'Botón de prueba rojo', 'Roter Prüfknopf', 'Bouton de test rouge', 'Pulsante di test rosso', 'Czerwony przycisk testu'], '#c7211c', 0.52, 0.42),
  materialDin('comp_etiqueta_modulo_branca', ['Etiqueta branca de módulo', 'White module label', 'Etiqueta blanca de módulo', 'Weißes Moduletikett', 'Étiquette blanche de module', 'Etichetta bianca del modulo', 'Biała etykieta modułu'], '#f7f7f2', 0.35, 0.68),
  materialDin('comp_janela_borne_escura', ['Janela escura de borne', 'Dark terminal window', 'Ventana oscura de borne', 'Dunkles Klemmenfenster', 'Fenêtre sombre de borne', 'Finestra scura del morsetto', 'Ciemne okno zacisku'], '#3b3f42', 0.2, 0.8),
  materialDin('comp_fenda_borne_escura', ['Fenda escura de parafuso', 'Dark screw slot', 'Ranura oscura de tornillo', 'Dunkler Schraubenschlitz', 'Fente sombre de vis', 'Fessura scura della vite', 'Ciemny nacięcie śruby'], '#191b1d', 0.2, 0.7),
  materialDin('comp_garra_trilho_acizentada', ['Garra cinza de fixação', 'Gray mounting clip', 'Garra gris de fijación', 'Graue Befestigungsklemme', 'Griffe grise de fixation', 'Aggancio grigio di fissaggio', 'Szary zatrzask montażowy'], '#8f9598', 0.4, 0.55, { grupo: 'metal', categoria: 'metal', metal: 0.25 }),
  materialDin('comp_indicador_dps_ok_verde', ['Indicador verde de operação', 'Green operation indicator', 'Indicador verde de operación', 'Grüne Betriebsanzeige', 'Indicateur vert de fonctionnement', 'Indicatore verde di funzionamento', 'Zielony wskaźnik pracy'], '#2e9b4e', 0.55, 0.34),
  materialDin('comp_indicador_dps_falha_vermelho', ['Indicador vermelho de falha', 'Red failure indicator', 'Indicador rojo de falla', 'Rote Störungsanzeige', 'Indicateur rouge de défaut', 'Indicatore rosso di guasto', 'Czerwony wskaźnik awarii'], '#c62a24', 0.55, 0.34),
  materialDin('comp_impressao_tecnica_escura', ['Impressão técnica escura', 'Dark technical print', 'Impresión técnica oscura', 'Dunkler technischer Aufdruck', 'Impression technique sombre', 'Stampa tecnica scura', 'Ciemny nadruk techniczny'], '#4a4e51', 0.25, 0.75),
  materialDin('comp_aco_zincado_trilho', ['Aço zincado do trilho', 'Zinc-plated rail steel', 'Acero zincado del riel', 'Verzinkter Schienenstahl', 'Acier zingué du rail', 'Acciaio zincato della guida', 'Stal ocynkowana szyny'], '#aab0b4', 0.72, 0.34, { grupo: 'metal', categoria: 'metal', metal: 0.75, tipo: 'metal' }),
  materialDin('comp_rasgo_trilho_escuro', ['Rasgo escuro do trilho', 'Dark rail slot', 'Ranura oscura del riel', 'Dunkler Schienenschlitz', 'Fente sombre du rail', 'Fessura scura della guida', 'Ciemny otwór szyny'], '#4e5357', 0.25, 0.7),
  materialDin('comp_cobre_barramento_pente', ['Cobre do barramento pente', 'Copper comb busbar', 'Cobre de la barra peinada', 'Kupfer der Kamm-Schiene', 'Cuivre du peigne de raccordement', 'Rame della barra a pettine', 'Miedź szyny grzebieniowej'], '#c87a3a', 0.72, 0.32, { grupo: 'metal', categoria: 'metal', metal: 0.7, tipo: 'metal' }),
  materialDin('comp_barramento_neutro_azul_claro', ['Barramento de neutro azul-claro', 'Light blue neutral bar', 'Barra de neutro azul claro', 'Hellblaue Neutralleiterschiene', 'Barre de neutre bleu clair', 'Barra neutro azzurra', 'Jasnoniebieska szyna neutralna'], '#7fb6d9', 0.6, 0.4, { grupo: 'metal', categoria: 'metal', metal: 0.3 }),
  materialDin('comp_barramento_terra_verde', ['Barramento de terra verde', 'Green earth bar', 'Barra de tierra verde', 'Grüne Erdungsschiene', 'Barre de terre verte', 'Barra terra verde', 'Zielona szyna uziemienia'], '#3f9a54', 0.55, 0.45, { grupo: 'metal', categoria: 'metal', metal: 0.3 }),
  materialDin('comp_barramento_terra_faixa_amarela', ['Faixa amarela do barramento de terra', 'Yellow earth bar stripe', 'Franja amarilla de barra de tierra', 'Gelber Streifen der Erdungsschiene', 'Bande jaune de barre de terre', 'Fascia gialla della barra terra', 'Żółty pas szyny uziemienia'], '#e0c62e', 0.55, 0.45, { grupo: 'metal', categoria: 'metal', metal: 0.3 }),
  materialDin('comp_terminal_fase_vermelho', ['Terminal de fase vermelho', 'Red phase terminal', 'Borne de fase rojo', 'Rote Phasenklemme', 'Borne de phase rouge', 'Morsetto di fase rosso', 'Czerwony zacisk fazy'], '#c8312b', 0.55, 0.42),
  materialDin('comp_terminal_fase_branco', ['Terminal de fase branco', 'White phase terminal', 'Borne de fase blanco', 'Weiße Phasenklemme', 'Borne de phase blanc', 'Morsetto di fase bianco', 'Biały zacisk fazy'], '#f1f1ec', 0.45, 0.58),
  materialDin('comp_terminal_fase_preto', ['Terminal de fase preto', 'Black phase terminal', 'Borne de fase negro', 'Schwarze Phasenklemme', 'Borne de phase noir', 'Morsetto di fase nero', 'Czarny zacisk fazy'], '#232629', 0.32, 0.66),
  materialDin('comp_terminal_fase_marrom', ['Terminal de fase marrom', 'Brown phase terminal', 'Borne de fase marrón', 'Braune Phasenklemme', 'Borne de phase marron', 'Morsetto di fase marrone', 'Brązowy zacisk fazy'], '#7b4a2c', 0.42, 0.54),
  materialDin('comp_terminal_fase_azul', ['Terminal de fase azul', 'Blue phase terminal', 'Borne de fase azul', 'Blaue Phasenklemme', 'Borne de phase bleu', 'Morsetto di fase blu', 'Niebieski zacisk fazy'], '#2b5fa8', 0.45, 0.52),
  materialDin('comp_contator_corpo_cinza', ['Corpo de contator cinza', 'Gray contactor body', 'Cuerpo de contactor gris', 'Graues Schützgehäuse', 'Corps de contacteur gris', 'Corpo contattore grigio', 'Szary korpus stycznika'], '#c7cbc9', 0.34, 0.7),
  materialDin('comp_bobina_preta', ['Bobina preta', 'Black coil', 'Bobina negra', 'Schwarze Spule', 'Bobine noire', 'Bobina nera', 'Czarna cewka'], '#23262a', 0.3, 0.68),
  materialDin('comp_botao_azul', ['Botão azul', 'Blue button', 'Botón azul', 'Blauer Knopf', 'Bouton bleu', 'Pulsante blu', 'Niebieski przycisk'], '#2563b8', 0.48, 0.46),
  materialDin('comp_tomada_din_corpo_branco', ['Corpo de tomada para trilho branco', 'White rail outlet body', 'Cuerpo de tomacorriente de riel blanco', 'Weißes Steckdosengehäuse für Schiene', 'Corps de prise sur rail blanc', 'Corpo presa su guida bianco', 'Biały korpus gniazda szynowego'], '#eef0ec', 0.42, 0.6),
  materialDin('comp_tomada_din_contato_escuro', ['Contato escuro de tomada', 'Dark outlet contact', 'Contacto oscuro de tomacorriente', 'Dunkler Steckdosenkontakt', 'Contact sombre de prise', 'Contatto scuro della presa', 'Ciemny styk gniazda'], '#303336', 0.3, 0.7),
  materialDin('comp_fio_neutro_azul_claro', ['Condutor de neutro azul-claro', 'Light blue neutral wire', 'Conductor de neutro azul claro', 'Hellblaue Neutralleiter-Ader', 'Conducteur de neutre bleu clair', 'Conduttore neutro azzurro', 'Jasnoniebieski przewód neutralny'], '#7fb6d9', 0.42, 0.52),
  materialDin('comp_fio_terra_verde_amarelo', ['Condutor de terra verde-amarelo', 'Green-yellow earth wire', 'Conductor de tierra verde-amarillo', 'Grüngelbe Schutzleiter-Ader', 'Conducteur de terre vert-jaune', 'Conduttore terra giallo-verde', 'Żółto-zielony przewód ochronny'], '#8fbf45', 0.42, 0.52),
  materialDin('comp_isolador_azul_claro', ['Isolador azul-claro', 'Light blue insulator', 'Aislador azul claro', 'Hellblauer Isolator', 'Isolateur bleu clair', 'Isolatore azzurro', 'Jasnoniebieski izolator'], '#b7d9ee', 0.45, 0.44),
  materialDin('comp_isolador_cinza_claro', ['Isolador cinza-claro', 'Light gray insulator', 'Aislador gris claro', 'Hellgrauer Isolator', 'Isolateur gris clair', 'Isolatore grigio chiaro', 'Jasnoszary izolator'], '#cfd2d1', 0.42, 0.48),
];

const COMP: readonly DefinicaoMaterialUnico[] = [
  // Marcenaria / pedra / vidro / metal (mesmos valores do catálogo de acabamentos e do gerador procedural do 3D).
  { id: 'comp_carvalho', apelidos: ['mat_carvalho_claro'], nomes: { pt: 'MDF Carvalho Natural', en: 'Natural Oak MDF', es: 'MDF Roble Natural' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#c9a176', gloss: 0.25, opacidade: 1, rugosidade: 0.62, texturaId: 'comp_carvalho', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_freijo', apelidos: ['mat_freijo'], nomes: { pt: 'MDF Louro Freijó', en: 'Freijo MDF', es: 'MDF Freijó' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#9e6b43', gloss: 0.28, opacidade: 1, rugosidade: 0.58, texturaId: 'comp_freijo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_freijo' },
  { id: 'comp_nogueira', apelidos: ['mat_nogueira'], nomes: { pt: 'MDF Nogueira Escura', en: 'Dark Walnut MDF', es: 'MDF Nogal Oscuro' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#5c3c28', gloss: 0.28, opacidade: 1, rugosidade: 0.56, texturaId: 'comp_nogueira', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_nogueira' },
  { id: 'comp_branco', apelidos: ['mat_laca_branca', 'mat_eletro', 'mat_ceramica', 'mat_porcelanato', 'mat_branco_gelo'], nomes: { pt: 'Laca Branca Acetinada', en: 'Satin White Lacquer', es: 'Laca Blanca Satinada' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#f4f4f1', gloss: 0.42, opacidade: 1, rugosidade: 0.36, texturaId: 'comp_branco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_branca' },
  { id: 'comp_offwhite', apelidos: ['mat_mdf_branco', 'mat_estofado', 'mat_ceramica_revestimento'], nomes: { pt: 'Laca Off-White', en: 'Off-White Lacquer', es: 'Laca Off-White' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#e6dfd3', gloss: 0.4, opacidade: 1, rugosidade: 0.38, texturaId: 'comp_offwhite', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_grafite', apelidos: ['mat_laca_preta', 'mat_preto', 'mat_preto_fosco'], nomes: { pt: 'Laca Grafite Fosca', en: 'Matte Graphite Lacquer', es: 'Laca Grafito Mate' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#3c4046', gloss: 0.3, opacidade: 1, rugosidade: 0.48, texturaId: 'comp_grafite', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_preta' },
  { id: 'comp_sage', apelidos: ['mat_azul_petroleo'], nomes: { pt: 'Laca Verde Sage', en: 'Sage Green Lacquer', es: 'Laca Verde Salvia' }, fonte: 'movel', grupoMovel: 'laca', hachura: 'solid', categoria: 'paint', cor: '#7d8f82', gloss: 0.35, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_sage', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_calacatta', apelidos: ['mat_quartzo_branco', 'mat_quartzo'], nomes: { pt: 'Quartzo Calacatta', en: 'Calacatta Quartz', es: 'Cuarzo Calacatta' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#f0ede6', gloss: 0.65, opacidade: 1, rugosidade: 0.22, texturaId: 'comp_calacatta', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_quartzo_branco' },
  { id: 'comp_preto_sg', apelidos: ['mat_granito_sao_gabriel', 'mat_pedra_escura'], nomes: { pt: 'Granito Preto São Gabriel', en: 'Black Granite', es: 'Granito Negro' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#25272b', gloss: 0.68, opacidade: 1, rugosidade: 0.2, texturaId: 'comp_preto_sg', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_vidro_fume', apelidos: ['mat_vidro_fume'], nomes: { pt: 'Vidro Reflecta Fumê', en: 'Smoked Glass', es: 'Vidrio Ahumado' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#49525c', gloss: 0.9, opacidade: 0.42, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_fume', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_fume' },
  { id: 'comp_vidro_incolor', apelidos: ['mat_vidro', 'mat_vidro_incolor'], nomes: { pt: 'Vidro Incolor', en: 'Clear Glass', es: 'Vidrio Incoloro' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#cfe6ea', gloss: 0.9, opacidade: 0.3, rugosidade: 0.06, metal: 0.1, tipo: 'vidro', texturaId: 'comp_vidro_incolor', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro' },
  { id: 'comp_vidro_bronze', apelidos: ['mat_vidro_bronze'], nomes: { pt: 'Vidro Bronze', en: 'Bronze Glass', es: 'Vidrio Bronce' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#8a6a4a', gloss: 0.9, opacidade: 0.4, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_bronze', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_bronze' },
  { id: 'comp_vidro_verde', apelidos: ['mat_vidro_verde'], nomes: { pt: 'Vidro Verde', en: 'Green Glass', es: 'Vidrio Verde' }, fonte: 'movel', grupoMovel: 'vidro', hachura: 'none', categoria: 'glass', cor: '#5f8f7f', gloss: 0.9, opacidade: 0.4, rugosidade: 0.08, metal: 0.15, tipo: 'vidro', texturaId: 'comp_vidro_verde', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_vidro_verde' },
  { id: 'comp_marmore_escuro', apelidos: ['mat_marmore'], nomes: { pt: 'Mármore Nero Marquina', en: 'Nero Marquina Marble', es: 'Mármol Nero Marquina' }, fonte: 'movel', grupoMovel: 'pedra', hachura: 'solid', categoria: 'stone', cor: '#2b2d31', gloss: 0.7, opacidade: 1, rugosidade: 0.2, texturaId: 'comp_marmore_escuro', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_madeira_clara', apelidos: ['mat_madeira_clara', 'mat_areia'], nomes: { pt: 'MDF Madeira Clara', en: 'Light Wood MDF', es: 'MDF Madera Clara' }, fonte: 'movel', grupoMovel: 'madeira', hachura: 'solid', categoria: 'wood', cor: '#e2c9a0', gloss: 0.25, opacidade: 1, rugosidade: 0.6, texturaId: 'comp_madeira_clara', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_aluminio', apelidos: ['mat_inox', 'mat_aluminio', 'mat_metal_escovado'], nomes: { pt: 'Alumínio Escovado', en: 'Brushed Aluminum', es: 'Aluminio Cepillado' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'aluminum', categoria: 'metal', cor: '#b9bec4', gloss: 0.78, opacidade: 1, rugosidade: 0.28, metal: 0.72, tipo: 'metal', texturaId: 'comp_aluminio', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_inox' },
  { id: 'comp_cobre', apelidos: ['mat_cobre', 'mat_aluminio_bronze', 'mat_terracota'], nomes: { pt: 'Bronze / Cobre', en: 'Bronze / Copper', es: 'Bronce / Cobre' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'steel', categoria: 'metal', cor: '#b47a4c', gloss: 0.78, opacidade: 1, rugosidade: 0.28, metal: 0.72, tipo: 'metal', texturaId: 'comp_cobre', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_aluminio_bronze' },
  { id: 'comp_aco_preto_fosco', apelidos: ['mat_aco_preto_fosco'], nomes: { pt: 'Aço Preto Fosco', en: 'Matte Black Steel', es: 'Acero Negro Mate' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'steel', categoria: 'metal', cor: '#2a2c2f', gloss: 0.35, opacidade: 1, rugosidade: 0.55, metal: 0.6, tipo: 'metal', texturaId: 'comp_aco_preto_fosco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_inox_escovado', apelidos: ['mat_inox_escovado'], nomes: { pt: 'Inox Escovado', en: 'Brushed Stainless Steel', es: 'Acero Inoxidable Cepillado' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'steel', categoria: 'metal', cor: '#c3c6c9', gloss: 0.72, opacidade: 1, rugosidade: 0.34, metal: 0.8, tipo: 'metal', texturaId: 'comp_inox_escovado', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_laton', apelidos: ['mat_laton'], nomes: { pt: 'Latão', en: 'Brass', es: 'Latón' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'steel', categoria: 'metal', cor: '#c2a04e', gloss: 0.8, opacidade: 1, rugosidade: 0.3, metal: 0.8, tipo: 'metal', texturaId: 'comp_laton', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  // Espelho: prata refletora no render (metal alto, quase sem rugosidade). O 3D da tela não tem ambiente para refletir: ver `comp_espelho` em `texturasMobiliario.ts`.
  { id: 'comp_espelho', apelidos: ['mat_espelho'], nomes: { pt: 'Espelho', en: 'Mirror', es: 'Espejo' }, fonte: 'movel', grupoMovel: 'metal', hachura: 'none', categoria: 'metal', cor: '#eef1f3', gloss: 0.97, opacidade: 1, rugosidade: 0.03, metal: 0.95, tipo: 'metal', texturaId: 'comp_espelho', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_tecido_linho', apelidos: ['mat_tecido_linho'], nomes: { pt: 'Tecido Linho', en: 'Linen Fabric', es: 'Tela Lino', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#bfb7ab', gloss: 0.12, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#bfb7ab', rugosidade: 0.55, intensidade: 0.5 }, texturaId: 'basica:Fabric030', escalaMetros: 0.45, materialProjetoId: 'mat_tecido_linho' },
  // Tecidos 0.2.9 — textura procedural simples no gerador do 3D (a MESMA receita vai ao render).
  { id: 'comp_tecido_couro', apelidos: ['mat_couro'], nomes: { pt: 'Couro Natural', en: 'Natural Leather', es: 'Cuero Natural', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#6b4a35', gloss: 0.6, opacidade: 1, rugosidade: 0.48, tipo: 'tecido', semSheen: true, relevoTipo: 'normal', texturaId: 'comp_tecido_couro', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_couro', custo: 340 },
  { id: 'comp_tecido_couro_sintetico', apelidos: ['mat_couro_sintetico'], nomes: { pt: 'Couro Sintético', en: 'Synthetic Leather', es: 'Cuero Sintético', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#4a3a33', gloss: 0.62, opacidade: 1, rugosidade: 0.42, tipo: 'tecido', semSheen: true, relevoTipo: 'normal', texturaId: 'comp_tecido_couro_sintetico', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_couro_sintetico', custo: 210 },
  { id: 'comp_tecido_veludo', apelidos: ['mat_veludo'], nomes: { pt: 'Veludo', en: 'Velvet', es: 'Terciopelo', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#3f2a4a', gloss: 0.34, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#6a4a7a', rugosidade: 0.35, intensidade: 0.95 }, texturaId: 'comp_tecido_veludo', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_veludo', custo: 290 },
  { id: 'comp_tecido_camurca', apelidos: ['mat_camurca'], nomes: { pt: 'Camurça', en: 'Suede', es: 'Ante', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#8a6a4f', gloss: 0.38, opacidade: 1, rugosidade: 0.82, tipo: 'tecido', sheen: { cor: '#a08060', rugosidade: 0.6, intensidade: 0.45 }, texturaId: 'comp_tecido_camurca', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_camurca', custo: 260 },
  { id: 'comp_tecido_algodao', apelidos: ['mat_algodao'], nomes: { pt: 'Algodão', en: 'Cotton', es: 'Algodón', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#e8e2d6', gloss: 0.4, opacidade: 1, rugosidade: 0.8, tipo: 'tecido', sheen: { cor: '#e8e2d6', rugosidade: 0.6, intensidade: 0.45 }, texturaId: 'comp_tecido_algodao', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_algodao', custo: 110 },
  { id: 'comp_tecido_chenille', apelidos: ['mat_chenille'], nomes: { pt: 'Chenille / Bouclé', en: 'Chenille / Bouclé', es: 'Chenilla / Bouclé', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#b9a58f', gloss: 0.36, opacidade: 1, rugosidade: 0.85, tipo: 'tecido', sheen: { cor: '#cbb79f', rugosidade: 0.45, intensidade: 0.8 }, texturaId: 'comp_tecido_chenille', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_chenille', custo: 240 },
  { id: 'comp_tecido_la', apelidos: ['mat_la_tecido'], nomes: { pt: 'Lã', en: 'Wool', es: 'Lana', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#9a8f7d', gloss: 0.34, opacidade: 1, rugosidade: 0.88, tipo: 'tecido', sheen: { cor: '#b0a48f', rugosidade: 0.65, intensidade: 0.6 }, texturaId: 'comp_tecido_la', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_la_tecido', custo: 250 },
  { id: 'comp_tecido_voil', apelidos: ['mat_voil'], nomes: { pt: 'Voil', en: 'Voile', es: 'Voile', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#f0ece4', gloss: 0.47, opacidade: 0.35, rugosidade: 0.7, tipo: 'tecido', sheen: { cor: '#ffffff', rugosidade: 0.7, intensidade: 0.3 }, transmissao: 0.6, duplaFace: true, texturaId: 'comp_tecido_voil', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_voil', custo: 90 },
  { id: 'comp_tecido_blackout', apelidos: ['mat_blackout'], nomes: { pt: 'Blackout', en: 'Blackout', es: 'Blackout', classePt: 'Tecidos e Estofados', classeEn: 'Fabrics', classeEs: 'Telas y Tapizados' }, fonte: 'tecido', grupoMovel: 'tecido', hachura: 'none', categoria: 'fabric', cor: '#25262a', gloss: 0.31, opacidade: 1, rugosidade: 0.92, tipo: 'tecido', sheen: { cor: '#3a3b40', rugosidade: 0.8, intensidade: 0.1 }, duplaFace: true, texturaId: 'comp_tecido_blackout', escalaMetros: ESCALA_TECIDO_M, idCatalogoProjeto: 'mat_blackout', custo: 160 },

  // Papéis base do componente (corpo, porta, tampo, fundo, rodapé).
  { id: 'comp_corpo', apelidos: [], nomes: { pt: 'Componente · corpo', en: 'Component · body', es: 'Componente · cuerpo' }, fonte: 'papel', hachura: 'solid', categoria: 'wood', cor: '#c9a176', gloss: 0.25, opacidade: 1, rugosidade: 0.62, texturaId: 'comp_corpo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_carvalho_claro' },
  { id: 'comp_porta', apelidos: ['mat_porta'], nomes: { pt: 'Componente · porta', en: 'Component · door', es: 'Componente · puerta' }, fonte: 'papel', hachura: 'solid', categoria: 'paint', cor: '#ede7dc', gloss: 0.4, opacidade: 1, rugosidade: 0.38, texturaId: 'comp_porta', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_tampo', apelidos: ['mat_tampo'], nomes: { pt: 'Componente · tampo', en: 'Component · top', es: 'Componente · encimera' }, fonte: 'papel', hachura: 'solid', categoria: 'stone', cor: '#e9e5dc', gloss: 0.6, opacidade: 1, rugosidade: 0.24, texturaId: 'comp_tampo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_granito_sao_gabriel' },
  { id: 'comp_fundo', apelidos: ['mat_fundo'], nomes: { pt: 'Componente · fundo', en: 'Component · back', es: 'Componente · fondo' }, fonte: 'papel', hachura: 'solid', categoria: 'wood', cor: '#c2b59f', gloss: 0.15, opacidade: 1, rugosidade: 0.72, texturaId: 'comp_fundo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_mdf_branco' },
  { id: 'comp_rodape', apelidos: [], nomes: { pt: 'Componente · rodapé', en: 'Component · base', es: 'Componente · zócalo' }, fonte: 'papel', hachura: 'solid', categoria: 'paint', cor: '#3c4046', gloss: 0.3, opacidade: 1, rugosidade: 0.5, texturaId: 'comp_rodape', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, materialProjetoId: 'mat_laca_preta' },

  // Instalações (PVC, metais, concreto e neutro): mesma aparência no editor, no 3D e no render.
  { id: 'comp_pvc_branco', apelidos: ['mat_pvc', 'mat_pvc_branco'], nomes: { pt: 'PVC branco (esgoto)', en: 'White PVC (drain)', es: 'PVC blanco (desagüe)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f1f1ec', gloss: 0.42, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_pvc_branco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_bege', apelidos: ['mat_pvc_bege'], nomes: { pt: 'PVC bege (esgoto reforçado)', en: 'Beige PVC (reinforced drain)', es: 'PVC beige (desagüe reforzado)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#d9cdb1', gloss: 0.4, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_bege', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_marrom', apelidos: ['mat_pvc_marrom'], nomes: { pt: 'PVC marrom (água fria soldável)', en: 'Brown PVC (cold water)', es: 'PVC marrón (agua fría)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#a8592e', gloss: 0.4, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_marrom', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_azul', apelidos: ['mat_pvc_azul'], nomes: { pt: 'PVC azul (água fria)', en: 'Blue PVC (cold water)', es: 'PVC azul (agua fría)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#2f6db0', gloss: 0.4, opacidade: 1, rugosidade: 0.42, texturaId: 'comp_pvc_azul', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_cinza', apelidos: ['mat_pvc_cinza'], nomes: { pt: 'PVC cinza (eletroduto, ventilação)', en: 'Gray PVC (conduit)', es: 'PVC gris (conducto)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#8d9399', gloss: 0.35, opacidade: 1, rugosidade: 0.46, texturaId: 'comp_pvc_cinza', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_preto', apelidos: ['mat_pvc_preto'], nomes: { pt: 'PVC preto (eletroduto)', en: 'Black PVC (conduit)', es: 'PVC negro (conducto)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#24272b', gloss: 0.36, opacidade: 1, rugosidade: 0.45, texturaId: 'comp_pvc_preto', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_amarelo', apelidos: ['mat_pvc_amarelo'], nomes: { pt: 'PVC amarelo (eletroduto corrugado, CONFERIR)', en: 'Yellow PVC (corrugated conduit, CHECK)', es: 'PVC amarillo (conducto corrugado, CONFERIR)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#e8c21c', gloss: 0.38, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_amarelo', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_pvc_laranja', apelidos: ['mat_pvc_laranja'], nomes: { pt: 'PVC laranja (eletroduto corrugado reforçado, CONFERIR)', en: 'Orange PVC (reinforced conduit, CHECK)', es: 'PVC naranja (conducto reforzado, CONFERIR)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#e07a1f', gloss: 0.38, opacidade: 1, rugosidade: 0.44, texturaId: 'comp_pvc_laranja', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  // 0.3.1 (elet-luz-visual / elet-luz-visual2): acabamentos opacos das caixas e luminárias, na biblioteca única (sem cor solta).
  { id: 'comp_pvc_branco_fosco', apelidos: ['mat_pvc_branco_fosco'], nomes: { pt: 'PVC branco fosco (luminária, caixa de passagem)', en: 'Matte white PVC (luminaire, junction box)', es: 'PVC blanco mate (luminaria, caja de paso)', de: 'Mattes weißes PVC (Leuchte, Abzweigdose)', fr: 'PVC blanc mat (luminaire, boîte de dérivation)', it: 'PVC bianco opaco (lampada, scatola di derivazione)', pl: 'Matowy biały PVC (oprawa, puszka rozgałęźna)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f7f7f3', gloss: 0.18, opacidade: 1, rugosidade: 0.72 },
  { id: 'comp_pvc_amarelo_opaco', apelidos: ['mat_pvc_amarelo_opaco'], nomes: { pt: 'PVC amarelo opaco (caixa de embutir)', en: 'Opaque yellow PVC (recessed box)', es: 'PVC amarillo opaco (caja empotrada)', de: 'Mattes gelbes PVC (Unterputzdose)', fr: 'PVC jaune opaque (boîte encastrée)', it: 'PVC giallo opaco (scatola da incasso)', pl: 'Matowy żółty PVC (puszka podtynkowa)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#ffd900', gloss: 0.25, opacidade: 1, rugosidade: 0.58 },
  { id: 'comp_pvc_laranja_opaco', apelidos: ['mat_pvc_laranja_opaco'], nomes: { pt: 'PVC laranja opaco (caixa de embutir)', en: 'Opaque orange PVC (recessed box)', es: 'PVC naranja opaco (caja empotrada)', de: 'Mattes oranges PVC (Unterputzdose)', fr: 'PVC orange opaque (boîte encastrée)', it: 'PVC arancione opaco (scatola da incasso)', pl: 'Matowy pomarańczowy PVC (puszka podtynkowa)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#ff8400', gloss: 0.25, opacidade: 1, rugosidade: 0.58 },
  { id: 'comp_difusor_branco', apelidos: ['mat_difusor_branco'], nomes: { pt: 'Difusor branco leitoso aceso', en: 'Lit milky-white diffuser', es: 'Difusor blanco lechoso encendido', de: 'Weißer beleuchteter Milchdiffusor', fr: 'Diffuseur blanc laiteux allumé', it: 'Diffusore bianco latte acceso', pl: 'Biały mleczny podświetlany dyfuzor' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#fcfcf7', gloss: 0.35, opacidade: 1, rugosidade: 0.32, tipo: 'emissivo', emissivo: { cor: '#fffdf0', forca: 2 } },
  { id: 'comp_leitoso_branco', apelidos: ['mat_leitoso_branco'], nomes: { pt: 'Vidro leitoso branco (lâmpada)', en: 'White milky glass (lamp)', es: 'Vidrio lechoso blanco (lámpara)', de: 'Weißes Milchglas (Lampe)', fr: 'Verre opalin blanc (lampe)', it: 'Vetro lattéo bianco (lampada)', pl: 'Białe mleczne szkło (żarówka)' }, fonte: 'instalacao', grupoInstalacao: 'mineral', hachura: 'solid', categoria: 'glass', cor: '#f7f7f2', gloss: 0.55, opacidade: 1, rugosidade: 0.28 },
  { id: 'comp_refletor_branco_prateado', apelidos: ['mat_refletor_branco_prateado'], nomes: { pt: 'Refletor branco prateado (lâmpada)', en: 'White-silver reflector (lamp)', es: 'Reflector blanco plateado (lámpara)', de: 'Weiß-silberner Reflektor (Lampe)', fr: 'Réflecteur blanc argenté (lampe)', it: 'Riflettore bianco argentato (lampada)', pl: 'Biało-srebrny odbłyśnik (żarówka)' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'solid', categoria: 'metal', cor: '#eef1f4', gloss: 0.55, opacidade: 1, rugosidade: 0.32, metal: 0.15 },
  { id: 'comp_aco_galv', apelidos: ['mat_aco_galvanizado'], nomes: { pt: 'Aço galvanizado', en: 'Galvanized steel', es: 'Acero galvanizado' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'steel', categoria: 'metal', cor: '#aeb5bc', gloss: 0.7, opacidade: 1, rugosidade: 0.42, metal: 0.35, tipo: 'metal', texturaId: 'comp_aco_galv', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_aco', apelidos: ['mat_aco', 'mat_metal'], nomes: { pt: 'Aço', en: 'Steel', es: 'Acero' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'steel', categoria: 'metal', cor: '#8a9098', gloss: 0.65, opacidade: 1, rugosidade: 0.38, metal: 0.72, tipo: 'metal', texturaId: 'comp_aco', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M },
  { id: 'comp_concreto', apelidos: ['mat_concreto'], nomes: { pt: 'Concreto', en: 'Concrete', es: 'Hormigón' }, fonte: 'instalacao', grupoInstalacao: 'mineral', hachura: 'concrete', categoria: 'concrete', cor: '#a8a59e', gloss: 0.12, opacidade: 1, rugosidade: 0.91 },
  { id: 'comp_cromado', apelidos: ['mat_cromado'], nomes: { pt: 'Metal cromado', en: 'Chrome', es: 'Metal cromado', de: 'Verchromtes Metall', fr: 'Métal chromé', it: 'Metallo cromato', pl: 'Metal chromowany' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'steel', categoria: 'metal', cor: '#d2d6dc', gloss: 0.9, opacidade: 1, rugosidade: 0.33, metal: 0.35, tipo: 'metal' },
  { id: 'comp_latao', apelidos: ['mat_latao'], nomes: { pt: 'Latão', en: 'Brass', es: 'Latón' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'steel', categoria: 'metal', cor: '#c8a24b', gloss: 0.78, opacidade: 1, rugosidade: 0.42, metal: 0.85, tipo: 'metal' },
  { id: 'comp_vermelho_incendio', apelidos: ['mat_vermelho_incendio'], nomes: { pt: 'Esmalte vermelho (incêndio)', en: 'Red enamel (fire)', es: 'Esmalte rojo (incendio)' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'solid', categoria: 'paint', cor: '#c4221d', gloss: 0.55, opacidade: 1, rugosidade: 0.59 },
  { id: 'comp_vidro_ampola_vermelho', apelidos: ['mat_vidro_ampola_vermelho'], nomes: { pt: 'Vidro vermelho (ampola)', en: 'Red glass (bulb)', es: 'Vidrio rojo (ampolla)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'glass', cor: '#d32f2f', gloss: 0.85, opacidade: 0.8, rugosidade: 0.08, tipo: 'vidro' },
  { id: 'comp_preto_fosco', apelidos: ['mat_preto'], nomes: { pt: 'Polímero preto fosco', en: 'Matte black polymer', es: 'Polímero negro mate' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#2b2e33', gloss: 0.25, opacidade: 1, rugosidade: 0.81 },
  { id: 'comp_branco_eletrico', apelidos: ['mat_eletro'], nomes: { pt: 'Termoplástico branco', en: 'White thermoplastic', es: 'Termoplástico blanco' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f3f2ed', gloss: 0.45, opacidade: 1, rugosidade: 0.66 },
  { id: 'comp_placa_branca_fosca', apelidos: ['mat_placa_branca_fosca'], nomes: { pt: 'Placa branca fosca', en: 'Matte white plate', es: 'Placa blanca mate' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f2f0ea', gloss: 0.3, opacidade: 1, rugosidade: 0.78 },
  { id: 'comp_modulo_vermelho', apelidos: ['mat_modulo_vermelho'], nomes: { pt: 'Módulo vermelho', en: 'Red module', es: 'Módulo rojo' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#b32a22', gloss: 0.36, opacidade: 1, rugosidade: 0.7 },
  { id: 'comp_led_laranja', apelidos: ['mat_led_laranja'], nomes: { pt: 'Luz de sinalização laranja', en: 'Orange indicator light', es: 'Luz de señalización naranja' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#ff8a00', gloss: 0.65, opacidade: 1, rugosidade: 0.3 },
  { id: 'comp_cinza_quadro', apelidos: ['mat_cinza_quadro'], nomes: { pt: 'Chapa pintada cinza', en: 'Painted gray sheet', es: 'Chapa pintada gris' }, fonte: 'instalacao', grupoInstalacao: 'metal', hachura: 'solid', categoria: 'metal', cor: '#c6cbd0', gloss: 0.45, opacidade: 1, rugosidade: 0.66, metal: 0.4, tipo: 'metal' },
  { id: 'comp_cinza_medidor', apelidos: ['mat_cinza_medidor'], nomes: { pt: 'Termoplástico cinza claro (medidor)', en: 'Light gray thermoplastic (meter)', es: 'Termoplástico gris claro (medidor)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#c9cdd0', gloss: 0.42, opacidade: 1, rugosidade: 0.48 },
  { id: 'comp_lcd', apelidos: ['mat_lcd'], nomes: { pt: 'Visor LCD (opaco)', en: 'LCD display (opaque)', es: 'Visor LCD (opaco)' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#3f4a45', gloss: 0.62, opacidade: 1, rugosidade: 0.22 },
  { id: 'comp_cinza_neutro', apelidos: [], nomes: { pt: 'Neutro (sem material)', en: 'Neutral (no material)', es: 'Neutro (sin material)' }, fonte: 'instalacao', grupoInstalacao: 'neutro', hachura: 'solid', categoria: 'other', cor: '#a9adb2', gloss: 0.3, opacidade: 1, rugosidade: 0.78 },
  ...MATERIAIS_MODULO_DIN,
  ...MATERIAIS_ESCALA,

  // Lâmpadas: vidros e materiais emissivos por temperatura de cor (na biblioteca única, sem cor solta).
  ...MATERIAIS_LAMPADA,
  { id: 'comp_difusor_branco_aceso', apelidos: ['mat_difusor_branco_aceso'], nomes: { pt: 'Difusor branco aceso', en: 'Lit white diffuser', es: 'Difusor blanco encendido', de: 'Weißer beleuchteter Diffusor', fr: 'Diffuseur blanc allumé', it: 'Diffusore bianco acceso', pl: 'Biały podświetlany dyfuzor' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f7f5ef', gloss: 0.35, opacidade: 1, rugosidade: 0.55 },
  { id: 'comp_difusor_prismatico', apelidos: ['mat_difusor_prismatico'], nomes: { pt: 'Difusor prismático branco', en: 'White prismatic diffuser', es: 'Difusor prismático blanco', de: 'Weißer Prismendiffusor', fr: 'Diffuseur prismatique blanc', it: 'Diffusore prismatico bianco', pl: 'Biały dyfuzor pryzmatyczny' }, fonte: 'instalacao', grupoInstalacao: 'plastico', hachura: 'solid', categoria: 'plastic', cor: '#f4f6f5', gloss: 0.4, opacidade: 1, rugosidade: 0.48 },

  // Faces das placas de sinalização: as cores são as constantes únicas da face (verde, vermelho, branco, amarelo,
  // preto e os dois claros). Fonte própria `placa`: não entra na lista de instalações nem no mapa de componentes.
  { id: 'comp_placa_verde', apelidos: ['mat_placa_verde'], nomes: { pt: 'Placa verde', en: 'Green sign', es: 'Placa verde' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.verde, gloss: 0.25, opacidade: 1, rugosidade: 0.75 },
  { id: 'comp_placa_vermelho', apelidos: ['mat_placa_vermelho'], nomes: { pt: 'Placa vermelha', en: 'Red sign', es: 'Placa roja' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.vermelho, gloss: 0.25, opacidade: 1, rugosidade: 0.75 },
  { id: 'comp_placa_branco', apelidos: ['mat_placa_branco'], nomes: { pt: 'Placa branca', en: 'White sign', es: 'Placa blanca' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.branco, gloss: 0.25, opacidade: 1, rugosidade: 0.75 },
  { id: 'comp_placa_amarelo', apelidos: ['mat_placa_amarelo'], nomes: { pt: 'Placa amarela', en: 'Yellow sign', es: 'Placa amarilla' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.amarelo, gloss: 0.25, opacidade: 1, rugosidade: 0.75 },
  { id: 'comp_placa_preto', apelidos: ['mat_placa_preto'], nomes: { pt: 'Placa preta', en: 'Black sign', es: 'Placa negra' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.preto, gloss: 0.25, opacidade: 1, rugosidade: 0.75 },
  { id: 'comp_placa_claro_foto', apelidos: ['mat_placa_claro_foto'], nomes: { pt: 'Placa clara fotoluminescente', en: 'Pale photoluminescent sign', es: 'Placa clara fotoluminiscente' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.claroFotoluminescente, gloss: 0.2, opacidade: 1, rugosidade: 0.8 },
  { id: 'comp_placa_claro_ilum', apelidos: ['mat_placa_claro_ilum'], nomes: { pt: 'Placa clara iluminada', en: 'Bright illuminated sign', es: 'Placa clara iluminada' }, fonte: 'placa', hachura: 'solid', categoria: 'paint', cor: CORES_PLACA.claroIluminada, gloss: 0.2, opacidade: 1, rugosidade: 0.8 },

  // Terreno e regiões (grama, terra, brita, cascalho): mesma receita procedural no 3D, na prévia e no render.
  { id: 'comp_grama', apelidos: ['mat_grama'], nomes: { pt: 'Grama', en: 'Grass', es: 'Césped', classePt: 'Terrenos', classeEn: 'Ground', classeEs: 'Terrenos' }, fonte: 'terreno', hachura: 'grass', categoria: 'other', cor: '#7f9f5c', gloss: 0.08, opacidade: 1, rugosidade: 0.92, texturaId: 'comp_grama', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, idCatalogoProjeto: 'mat_grama' },
  { id: 'comp_terra', apelidos: ['mat_terra'], nomes: { pt: 'Terra', en: 'Soil', es: 'Tierra', classePt: 'Terrenos', classeEn: 'Ground', classeEs: 'Terrenos' }, fonte: 'terreno', hachura: 'earth', categoria: 'other', cor: '#8b6b4a', gloss: 0.06, opacidade: 1, rugosidade: 0.96, texturaId: 'comp_terra', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, idCatalogoProjeto: 'mat_terra' },
  { id: 'comp_brita', apelidos: ['mat_brita'], nomes: { pt: 'Brita', en: 'Crushed stone', es: 'Grava triturada', classePt: 'Terrenos', classeEn: 'Ground', classeEs: 'Terrenos' }, fonte: 'terreno', hachura: 'gravel', categoria: 'other', cor: '#9b9a96', gloss: 0.1, opacidade: 1, rugosidade: 0.9, texturaId: 'comp_brita', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, idCatalogoProjeto: 'mat_brita' },
  { id: 'comp_cascalho', apelidos: ['mat_cascalho'], nomes: { pt: 'Cascalho', en: 'Pebbles', es: 'Cascajo', classePt: 'Terrenos', classeEn: 'Ground', classeEs: 'Terrenos' }, fonte: 'terreno', hachura: 'gravel', categoria: 'other', cor: '#a8a094', gloss: 0.08, opacidade: 1, rugosidade: 0.88, texturaId: 'comp_cascalho', escalaMetros: ESCALA_MATERIAL_PROCEDURAL_M, idCatalogoProjeto: 'mat_cascalho' },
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

/** Ids da biblioteca mais parecidos com um id que não existe (palavras em comum no id e nos nomes). */
export function materiaisParecidos(id: string, n = 4): string[] {
  const palavras = (t: string): string[] => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((p) => p.length > 2 && p !== 'comp' && p !== 'mat');
  const pedidas = palavras(id);
  const nota = (d: DefinicaoMaterialUnico): number => {
    const doId = palavras(d.id);
    const todas = [...doId, ...palavras(`${d.nomes.pt} ${d.nomes.en}`)];
    // A primeira palavra pedida é a que diz o que é (couro, vidro, aço); as outras refinam.
    return pedidas.reduce((s, p, i) => s + (todas.some((t) => t === p || (p.length > 3 && t.startsWith(p.slice(0, 4)))) ? (i === 0 ? 3 : 1) + (doId.includes(p) ? 0.5 : 0) : 0), 0);
  };
  return COMP.map((d) => ({ id: d.id, s: nota(d) })).filter((c) => c.s > 0).sort((a, b) => b.s - a.s || a.id.length - b.id.length).slice(0, n).map((c) => c.id);
}

/** Id canônico do material (`mat_*`/`comp_*` antigos resolvem para o mesmo registro). */
export function idCanonicoDeMaterial(id: string | undefined | null): string | undefined {
  return definicaoMaterialUnico(id)?.id;
}

/** Apelido antigo → id canônico (`mat_carvalho_claro` → `comp_carvalho`; `comp_tecido_couro` é canônico). */
export const MAPA_MATERIAL_PECA: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(COMP.flatMap((d) => d.apelidos.map((a) => [a, d.id] as const))),
);

/** Nome do material no idioma pedido (PT/EN/ES e os nomes próprios DE/FR/IT/PL quando existirem; senão EN). */
export function nomeDoMaterialUnico(id: string, lang: Lang = 'pt'): string | undefined {
  const d = definicaoMaterialUnico(id);
  if (!d) return undefined;
  if (lang === 'pt') return d.nomes.pt;
  if (lang === 'es') return d.nomes.es;
  if (lang === 'en') return d.nomes.en;
  return d.nomes[lang] ?? d.nomes.en;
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
  if (d.emissivo !== undefined) ap.emissivo = { ...d.emissivo };
  if (d.rugosidade !== undefined) ap.rugosidade = d.rugosidade;
  if (d.metal !== undefined) ap.metal = d.metal;
  if (d.opacidade !== 1) ap.opacidade = d.opacidade;
  if (d.sheen !== undefined) ap.sheen = { ...d.sheen };
  if (d.semSheen === true) ap.semSheen = true;
  if (d.transmissao !== undefined) ap.transmissao = d.transmissao;
  if (d.duplaFace === true) ap.duplaFace = true;
  if (d.emissivo !== undefined) ap.emissivo = { ...d.emissivo };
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

/** Todos os registros publicados no catálogo do projeto (tecidos e terrenos). */
export function definicoesDoCatalogoProjeto(): readonly DefinicaoMaterialUnico[] {
  return COMP.filter((d) => d.idCatalogoProjeto !== undefined);
}

/** Registros de uma fonte (visão de móvel, papel base, instalação, tecido ou terreno). */
export function definicoesPorFonte(fonte: FonteMaterialUnico): readonly DefinicaoMaterialUnico[] {
  return COMP.filter((d) => d.fonte === fonte);
}

/**
 * Materiais de tecido publicados na Biblioteca de materiais (categoria Tecidos), com o id de projeto (`mat_*`) do
 * catálogo único. Ficam FORA de `DEFAULT_MATERIALS`: o projeto antigo abre com os mesmos materiais de antes; o tecido
 * entra no projeto quando o usuário o aplica pela Biblioteca.
 */
export function materiaisTecidosDoCatalogo(lang: Lang = 'pt'): Material[] {
  return definicoesPorFonte('tecido')
    .filter((d) => d.idCatalogoProjeto !== undefined)
    .map((d) => materialDoCatalogoUnico(d.idCatalogoProjeto!, lang))
    .filter((m): m is Material => m !== undefined);
}

/** Materiais de terreno (grama, terra, brita, cascalho) da Biblioteca única, com o id de projeto (`mat_*`). */
export function materiaisTerrenoDoCatalogo(lang: Lang = 'pt'): Material[] {
  return definicoesPorFonte('terreno')
    .filter((d) => d.idCatalogoProjeto !== undefined)
    .map((d) => materialDoCatalogoUnico(d.idCatalogoProjeto!, lang))
    .filter((m): m is Material => m !== undefined);
}

/** Ids dos materiais de terreno do catálogo único, pelo id de projeto. */
export const MATERIAIS_TERRENO_CATALOGO: readonly string[] = ['mat_grama', 'mat_terra', 'mat_brita', 'mat_cascalho'];

/** Material PBR do projeto equivalente a um id do catálogo (aceita apelido; tecidos usam o id de catálogo). */
export function materialProjetoDoCatalogo(id: string): string | undefined {
  const d = definicaoMaterialUnico(id);
  return d?.materialProjetoId ?? d?.idCatalogoProjeto;
}
