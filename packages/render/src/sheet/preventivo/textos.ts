import type { Lang } from '../../i18n.ts';
import { EN, ES } from './textosIdiomas.ts';
import { DE, FR } from './textosIdiomas2.ts';
import { IT, PL } from './textosIdiomas3.ts';

/*
 * Textos dos detalhes construtivos e do plano de emergência do preventivo, nos sete idiomas. Dicionário próprio (o do pacote é
 * grande demais para crescer por ficha): a paridade entre idiomas vem do tipo `Record<ChaveTextoPreventivo, string>`.
 * "Valores típicos (conferir)": o programa desenha o que o responsável técnico definir; os números são ponto de partida.
 */

const PT = {
  // nomes das vistas na prancha
  dn_placas_altura: 'Detalhe: altura das placas e da iluminação sobre a porta',
  dn_extintor_parede: 'Detalhe: extintor na parede',
  dn_extintor_piso: 'Detalhe: extintor sobre suporte de piso',
  dn_abrigo_mangueira: 'Detalhe: abrigo de mangueiras',
  dn_registro_recalque: 'Detalhe: registro de recalque na calçada',
  dn_abrigo_gas: 'Detalhe: abrigo de gás',
  dn_acionador_central: 'Detalhe: acionador, central e sinalizador',
  dn_plano_emergencia: 'Plano de emergência',
  // plano de emergência
  pe_legenda: 'LEGENDA',
  pe_voce: 'VOCÊ ESTÁ AQUI',
  pe_encontro: 'PONTO DE ENCONTRO',
  pe_voce_legenda: 'Você está aqui',
  pe_encontro_legenda: 'Ponto de encontro',
  pe_caminho: 'Caminho para a saída',
  pe_saida: 'Saída',
  pe_extintor: 'Extintor',
  pe_hidrante: 'Hidrante ou mangotinho',
  pe_recalque: 'Registro de recalque',
  pe_acionador: 'Acionador de alarme',
  pe_nota: 'Rotas e equipamentos conforme o projeto (conferir).',
  // comuns
  dp_conferir: 'Valores típicos de mercado (conferir) pelo responsável técnico.',
  dp_vista: 'VISTA FRONTAL',
  dp_corte: 'CORTE',
  dp_planta: 'PLANTA',
  // placas e iluminação sobre a porta
  dp_saida: 'SAÍDA',
  dp_placa: 'Placa de saída',
  dp_luminaria: 'Bloco de emergência',
  dp_porta: 'Porta',
  dp_verga: 'Verga',
  dp_laje: 'Laje',
  dp_nota1: 'Placa de saída imediatamente acima da abertura, a até {folga} cm da verga.',
  dp_nota2: 'Bloco autônomo de iluminação de emergência a {de} a {ate} m do piso (base).',
  dp_nota3: 'Alturas medidas do piso acabado. Placa de saída conforme a regra local de montagem (parede ou suspensa).',
  // extintor
  de_extintor: 'EXTINTOR',
  de_extintor_txt: 'Extintor',
  de_placa_seta: 'Placa de seta\n(texto vertical)',
  de_placa_proibido: 'Placa circular\nproibido colocar material',
  de_proibido: 'PROIBIDO\nCOLOCAR\nMATERIAL',
  de_cinta: 'Suporte de parede',
  de_alca: 'alça {h} m',
  de_base: 'base {h} m',
  de_min: 'mín. {min} m',
  de_max: 'máx. {max} m',
  de_nota1: 'Alça do extintor entre {min} e {max} m do piso acabado; base afastada do piso.',
  de_nota2: 'Fixação dimensionada para 2,5 vezes o peso do aparelho.',
  de_nota3: 'Placa de seta acima do aparelho; placas de proibição a 5 cm de cada lado.',
  // extintor sobre suporte de piso
  dpiso_suporte: 'Suporte de piso',
  dpiso_placa: 'Placa de sinalização',
  dpiso_area: 'Área de piso demarcada\n(vermelha com borda amarela)',
  dpiso_nota1: 'Extintor sobre suporte de piso, preso à parede por cinta; área de piso sempre livre e demarcada.',
  dpiso_nota2: 'Placa de sinalização sobre o extintor, na altura indicada.',
  // abrigo de mangueiras
  da_incendio: 'INCÊNDIO',
  da_porta: 'Porta vermelha, sem tranca',
  da_ventilacao: 'Ventilação da porta',
  da_fechado: 'PORTA FECHADA',
  da_aberto: 'PORTA ABERTA',
  da_mangueira: 'Mangueira tipo 2, Ø {dn} mm',
  da_registro: 'Registro de manobra',
  da_esguicho: 'Esguicho regulável',
  da_chave: 'Chave de mangueira',
  da_prof: 'prof. {v} cm',
  da_caixa: 'Caixa metálica\n{l} × {a} × {p} cm',
  da_nota1: 'Porta de abertura fácil, sem tranca, com letreiro INCÊNDIO em branco sobre fundo vermelho e chaveta de abertura.',
  da_nota2: 'Caixa metálica com ventilação, mangueira acondicionada em rolo ou zigue-zague, chaves de mangueira e esguicho regulável.',
  da_nota3: 'Mangueira de incêndio de Ø {dn} mm com juntas de engate rápido.',
  // registro de recalque
  dr_incendio: 'INCÊNDIO',
  dr_interna: 'interno {v} cm',
  dr_registro: 'Registro de gaveta 2½"',
  dr_curva: 'Curva 90°',
  dr_niple: 'Niple duplo',
  dr_adaptador: 'Adaptador com tampão',
  dr_tampa: 'Tampão de ferro fundido\n{l} × {p} cm',
  dr_dreno: 'Dreno Ø {d} mm',
  dr_entrada: 'Tubulação da rede',
  dr_alvenaria: 'Caixa de alvenaria',
  dr_brita: 'Brita {v} cm',
  dr_magro: 'Concreto magro {v} cm',
  dr_calcada: 'Calçada',
  dr_nota1: 'Registro de recalque em caixa de alvenaria na calçada, com tampão de ferro fundido identificado INCÊNDIO.',
  dr_nota2: 'Dreno ligado à drenagem ou a uma camada de brita no fundo da caixa.',
  dr_nota3: 'Diâmetro e componentes conforme o dimensionamento do projeto hidráulico.',
  // abrigo de gás
  dg_gas: 'GÁS',
  dg_botijao: 'Botijão P13',
  dg_tubulacao: 'Tubulação até o ponto de saída',
  dg_vent_baixa: 'Ventilação permanente (piso)\n{l} × {l} cm = {a} cm²', // units-ok: texto desenhado no papel (formatação própria do detalhe)
  dg_vent_alta: 'Ventilação permanente (teto)',
  dg_registro: 'Registro de corte rápido',
  dg_dist: '{v} cm da parede',
  dg_nota1: 'Abrigo ventilado por duas aberturas permanentes, uma junto ao piso e outra junto ao teto.',
  dg_nota2: 'Registro de corte rápido do lado de fora do abrigo, a {v} cm da parede.',
  dg_nota3: 'Botijões P13 sobre piso firme e nivelado, afastados de ralos, aberturas e fontes de ignição.',
  // acionador e central
  dc_central: 'Central de alarme\ncentro a {h} m',
  dc_acionador: 'Acionador manual\ncentro a {h} m',
  dc_sinalizador: 'Sinalizador audiovisual\nbase a {h} m',
  dc_faixa_min: 'mín. 0,90 m',
  dc_faixa_max: 'máx. 1,35 m',
  dc_eletroduto: 'Eletroduto PVC rígido\nvermelho, antichama',
  dc_nota1: 'Alturas do piso acabado ao centro do aparelho; o sinalizador é medido pela base.',
  dc_nota2: 'Acionador manual na faixa de 0,90 a 1,35 m; central de alarme com circuito independente.',
  dc_nota3: 'Eletroduto de PVC rígido vermelho 3/4" antichama, aparente pelo teto ou embutido.',
  // rótulos dos parâmetros editáveis (tela de layout)
  par_peDireito: 'Pé-direito',
  par_portaAltura: 'Altura da porta',
  par_portaLargura: 'Largura da porta',
  par_placaLargura: 'Largura da placa',
  par_placaAltura: 'Altura da placa',
  par_folgaVerga: 'Folga até a verga',
  par_luminariaAltura: 'Altura do bloco de emergência',
  par_alcaAltura: 'Altura da alça do extintor',
  par_extintorAltura: 'Altura do extintor',
  par_extintorDiametro: 'Diâmetro do extintor',
  par_placaTotal: 'Altura total da sinalização',
  par_placaProibidoDiametro: 'Diâmetro da placa de proibição',
  par_suporteAltura: 'Altura do suporte de piso',
  par_cintaAltura: 'Altura da cinta',
  par_areaLado: 'Lado da área de piso',
  par_caixaLargura: 'Largura da caixa',
  par_caixaAltura: 'Altura da caixa',
  par_caixaProfundidade: 'Profundidade da caixa',
  par_baseAltura: 'Altura da base da caixa',
  par_mangueiraDiametro: 'Diâmetro da mangueira',
  par_tampaLargura: 'Largura do tampão',
  par_tampaProfundidade: 'Profundidade do tampão',
  par_paredeAlvenaria: 'Espessura da parede de alvenaria',
  par_caixaInternaLargura: 'Largura interna da caixa',
  par_caixaInternaAltura: 'Altura interna da caixa',
  par_lastroBrita: 'Lastro de brita',
  par_concretoMagro: 'Concreto magro',
  par_diametroDreno: 'Diâmetro do dreno',
  par_abrigoLargura: 'Largura do abrigo',
  par_abrigoAltura: 'Altura do abrigo',
  par_abrigoProfundidade: 'Profundidade do abrigo',
  par_paredeEspessura: 'Espessura da parede',
  par_ventilacaoLado: 'Lado da ventilação',
  par_registroDistancia: 'Distância do registro à parede',
  par_acionadorAltura: 'Altura do acionador',
  par_centralAltura: 'Altura da central',
  par_sirenePisoAltura: 'Altura do sinalizador',
  par_centralLargura: 'Largura da central',
  par_centralAlturaCaixa: 'Altura da caixa da central',
  // textos da tela (campos de edição)
  ui_valores: 'Valores do detalhe (mm)',
  ui_conferir: 'Valores típicos: conferir com o responsável técnico.',
  ui_restaurar: 'Restaurar valores típicos',
} as const;

export type ChaveTextoPreventivo = keyof typeof PT;
export type DicionarioPreventivo = Record<ChaveTextoPreventivo, string>;

/** Nome da vista de detalhe na legenda da prancha. */
export function nomeDoDetalhePreventivo(lang: Lang, id: string): string {
  return tp(lang, `dn_${id.replace(/-/g, '_')}` as ChaveTextoPreventivo);
}

/** Rótulo de um parâmetro editável do detalhe (tela de layout). */
export const rotuloDoParametroPreventivo = (lang: Lang, id: string): string => tp(lang, `par_${id}` as ChaveTextoPreventivo);

const DICIONARIOS: Record<Lang, Record<ChaveTextoPreventivo, string>> = { pt: PT, en: EN, es: ES, de: DE, fr: FR, it: IT, pl: PL };

/** Texto da chave no idioma pedido, com `{nome}` trocado pelos argumentos. Idioma sem dicionário cai em português. */
export function tp(lang: Lang, key: ChaveTextoPreventivo, args?: Record<string, string | number>): string {
  const texto = DICIONARIOS[lang][key] ?? PT[key];
  if (!args) return texto;
  return texto.replace(/\{(\w+)\}/g, (whole, nome: string) => (nome in args ? String(args[nome]) : whole));
}
