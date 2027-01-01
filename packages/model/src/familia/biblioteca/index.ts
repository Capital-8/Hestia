import type { Familia } from '../tipos.ts';
import { FAMILIA_ARMARIO } from '../exemplos.ts';
import { COZINHA } from './cozinha.ts';
import { DORMITORIO } from './dormitorio.ts';
import { GERAL } from './geral.ts';
import { SALA_AREAS } from './salaAreas.ts';
import { FAMILIA_GAVETA } from './gaveta.ts';
import { ALTO_PADRAO } from './altoPadrao.ts';
import { NOVAS } from './novas.ts';
import { ILUMINACAO } from './iluminacao.ts';
import { DISCIPLINAS_EXEMPLO } from './disciplinasExemplo.ts';
import { TUBULACAO_ESGOTO } from './tuboEsgoto.ts';
import { TUBULACAO_AGUA_FRIA } from './tuboAguaFria.ts';
import { CAIXAS_HIDRO } from './caixasHidro.ts';
import { PERFIS_METALICOS } from './perfisMetalicos.ts';
import { ELETRICA } from './eletrica.ts';
import { ELETRODUTOS_REDUCAO } from './eletricaEletrodutos.ts';
import { FOSSAS_SEPTICAS } from './fossasSeptica.ts';
import { LUMINARIAS, LUMINARIAS_NOVAS } from './luminarias.ts';
import { LAMPADAS } from './lampadas.ts';
import { CAIXAS_LUMINARIA } from './luminariasTeto.ts';
import { LUMINARIAS_EXTRAS_031 } from './luminariasExtras031.ts';
import { HVAC } from './hvac.ts';
import { KRONA_ESGOTO_FAMILIAS } from './kronaEsgoto.ts';
import { KRONA_ESGOTO_ESPECIAIS } from './kronaEsgotoEspeciais.ts';
import { KRONA_SOLDAVEL_FAMILIAS } from './kronaSoldavel.ts';
import { ELETRICA_CATALOGO_FAMILIAS } from './eletricaCatalogo.ts';
import { ELETRICA_CORRUGADO_FAMILIAS } from './eletricaCorrugado.ts';
import { ELETRODUTOS_CONEXOES_REAIS } from './eletricaEletrodutosReais.ts';
import { CALHAS_REAIS } from './eletricaCalhasReais.ts';
import { CALHAS_PECAS_031 } from './eletricaCalhas.ts';
import { CALHAS_VERTICAIS } from './eletricaCalhasVerticais.ts';
import { CALHA_LIGACAO_031 } from './eletricaCalhaLigacao031.ts';
import { DUTOS_CONEXOES_031, DUTOS_CURVAS_VERTICAIS } from './hvacDutos031.ts';
import { QUADROS_ELETRICOS } from './quadroDistribuicao.ts';
import { APARELHOS_COZINHA_SERVICO } from './aparelhosCozinhaServico.ts';
import { APARELHOS_BANHO } from './aparelhosBanho.ts';
import { BANHEIRAS } from './banhoBanheiras.ts';
import { ACESSORIOS_BANHEIRO } from './acessoriosBanheiro.ts';
import { EXTERNO_ESCALA } from './externoEscala.ts';
import { METAIS_BANHEIRO } from './metaisBanheiro.ts';
import { DUCHAS } from './banhoDucha.ts';
import { CUBAS_APOIO } from './cubaApoio.ts';
import { LOUCAS_SANITARIAS } from './loucasSanitarias.ts';
import { RESERVATORIO_PRUMADAS } from './reservatorioPrumadas.ts';
import { EQUIPAMENTOS_HIDRO } from './equipamentosHidro.ts';
import { PECAS_EM_LINHA } from './pecasEmLinha.ts';
import { TUBULACAO_VENTILACAO } from './tuboVentilacao.ts';
import { TUBULACAO_PLUVIAL } from './tuboPluvial.ts';
import { TUBULACAO_AGUA_QUENTE } from './tuboAguaQuente.ts';
import { TUBULACAO_GAS } from './tuboGas.ts';
import { TUBULACAO_INCENDIO } from './tuboIncendio.ts';
import { FALTANTES_BANHO_COZINHA, FALTANTES_BANHO_COZINHA_MEP } from './faltantesBanhoCozinha.ts';
import { PONTOS_ELETRICOS, PONTOS_LUZ_TETO } from './pontosEletricos.ts';
import { PECAS_ELETRICAS } from './pecasEletricas.ts';
import { MEDICAO_ELETRICA_031 } from './medicao031.ts';
import { PECAS_ELETRICAS_MODULOS } from './pecasEletricasModulos.ts';
import { INTERRUPTORES_SIMPLES_031 } from './pecasEletricasInterruptores.ts';
import { INCENDIO_EXTINTORES } from './incendioExtintores.ts';
import { INCENDIO_HIDRANTES } from './incendioHidrantes.ts';
import { INCENDIO_DETECCAO } from './incendioDeteccao.ts';
import { INCENDIO_SINALIZACAO } from './incendioSinalizacao.ts';
import { INCENDIO_GAS } from './incendioGas.ts';
import { INCENDIO_SUPORTES } from './incendioSuportes.ts';
import { INCENDIO_PLANO_EMERGENCIA } from './incendioPlanoEmergencia.ts';
import { FALTANTES_QUARTOS_SALA } from './faltantesQuartosSala.ts';
import { COBERTURA_ENTRADA } from './coberturaEntrada.ts';
import { GERADORES_MOVEIS } from './geradores.ts';
import { GERADORES_CORTINA } from './geradoresCortina.ts';
export { GERADORES_MOVEIS } from './geradores.ts';
export { GERADORES_CORTINA } from './geradoresCortina.ts';

/*
 * Biblioteca base de famílias AUTORAIS do Hestia (ADR 0049 §3.3: nenhum ativo de terceiros). Cada grupo vive em seu arquivo; este
 * registro só junta. Medidas em mm; as regras de montagem e as folgas são PROPOSTAS do Hestia, a validar com marceneiro ou fabricante.
 * Uma família pode aninhar `fam_gaveta` e `fam_armario_baixo` (o teste de biblioteca entrega a lista toda como `biblioteca`).
 */

export { FAMILIA_GAVETA };
export { NOVAS as FAMILIAS_NOVAS };
export * from './geradores.ts';
export * from './geradoresCortina.ts';
export * from './incendioPlanoEmergencia.ts';
export { FALTANTES_QUARTOS_SALA };
export { ILUMINACAO };
export { EXTERNO_ESCALA };
export { ID_LAMPADA, LAMPADAS } from './lampadas.ts';
export { DISCIPLINAS_EXEMPLO };
/*
 * Tubulação de esgoto (ficha F1): exportada aqui, mas FORA de BIBLIOTECA_BASE de propósito. O teste de conectores da biblioteca
 * exige cada família da base na tabela de etiquetas com conectores laterais de móvel, e a de snapshot exige uma entrada nova
 * por família; a decisão de registrar fica com o orquestrador (ver relatório da ficha F1).
 */
export { TUBULACAO_ESGOTO };
/* Estrutura metálica (ficha F7): perfis, tubos, chapa de base e parafuso. Fora de BIBLIOTECA_BASE, pela mesma razão. */
export { PERFIS_METALICOS };
export { FAMILIA_QUADRO_ELETRICO, ID_QUADRO_ELETRICO } from './quadroDistribuicao.ts';
export { corposDosModulosDoQuadro } from './mepCorposEletrica.ts';
export { MATERIAL_MODULO_DIN, MATERIAL_ALAVANCA_POR_COR, MATERIAL_FASE_POR_VALOR, materialDaAlavanca, materialDaFase, type CorAlavancaDin, type OpcoesModulosDin, type PosicaoAlavancaDin, type ValorFaseDin } from './moduloDinMateriais.ts';
export { MATERIAL_MODULO_POTENCIA, materialDoSinalizador, materialDaFuncaoBorne } from './moduloDinPotenciaMateriais.ts';
export { LUMINARIAS_EXTRAS_031, MATERIAIS_LUMINARIAS_EXTRAS_031 } from './luminariasExtras031.ts';
export { DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM, corposDoInteriorQuadroConfiguravel, filtrarCorposInteriorLegado, temInteriorQuadroExplicito, corpoInteriorLegadoSubstituido, type InteriorInstanciaQuadro } from './quadroInteriorCorpos.ts';
export { PECAS_ELETRICAS };
export { PECAS_ELETRICAS_MODULOS };
export { INTERRUPTORES_SIMPLES_031 };
export const BIBLIOTECA_BASE: readonly Familia[] = [FAMILIA_ARMARIO, FAMILIA_GAVETA, ...COZINHA, ...DORMITORIO, ...SALA_AREAS, ...GERAL, ...ALTO_PADRAO, ...NOVAS, ...ILUMINACAO, ...DISCIPLINAS_EXEMPLO, ...ACESSORIOS_BANHEIRO, ...FALTANTES_BANHO_COZINHA, ...FALTANTES_QUARTOS_SALA, ...EXTERNO_ESCALA];

/*
 * Biblioteca MEP (ficha F1b): famílias de instalações (hoje, a tubulação de esgoto e as conexões). Separada de BIBLIOTECA_BASE,
 * que é só de móveis: os testes de conectores e de snapshot da base não se aplicam a elas.
 */
/** Famílias MEP e estruturais (ADR 0061). UMA entrada por linha: acrescentar uma lista nova não conflita com as outras. */
export const BIBLIOTECA_MEP: readonly Familia[] = [
  ...TUBULACAO_ESGOTO,
  ...TUBULACAO_AGUA_FRIA,
  ...CAIXAS_HIDRO,
  ...PERFIS_METALICOS,
  ...ELETRICA,
  ...ELETRODUTOS_REDUCAO,
  ...FOSSAS_SEPTICAS,
  ...LUMINARIAS,
  ...LUMINARIAS_NOVAS,
  ...LUMINARIAS_EXTRAS_031,
  ...PONTOS_LUZ_TETO,
  ...CAIXAS_LUMINARIA,
  ...HVAC,
  ...KRONA_ESGOTO_FAMILIAS,
  ...KRONA_ESGOTO_ESPECIAIS,
  ...KRONA_SOLDAVEL_FAMILIAS,
  ...ELETRICA_CATALOGO_FAMILIAS,
  ...ELETRICA_CORRUGADO_FAMILIAS,
  ...ELETRODUTOS_CONEXOES_REAIS,
  ...CALHAS_REAIS,
  ...CALHAS_PECAS_031,
  ...CALHAS_VERTICAIS,
  ...CALHA_LIGACAO_031,
  ...DUTOS_CONEXOES_031,
  ...DUTOS_CURVAS_VERTICAIS,
  ...QUADROS_ELETRICOS,
  ...APARELHOS_COZINHA_SERVICO,
  ...APARELHOS_BANHO,
  ...BANHEIRAS,
  ...DUCHAS,
  ...METAIS_BANHEIRO,
  ...LOUCAS_SANITARIAS,
  ...CUBAS_APOIO,
  ...RESERVATORIO_PRUMADAS,
  ...EQUIPAMENTOS_HIDRO,
  ...PECAS_EM_LINHA,
  ...FALTANTES_BANHO_COZINHA_MEP,
  ...TUBULACAO_VENTILACAO,
  ...TUBULACAO_PLUVIAL,
  ...TUBULACAO_AGUA_QUENTE,
  ...TUBULACAO_GAS,
  ...TUBULACAO_INCENDIO,
  ...PONTOS_ELETRICOS,
  ...PECAS_ELETRICAS,
  ...MEDICAO_ELETRICA_031,
  ...PECAS_ELETRICAS_MODULOS,
  ...INTERRUPTORES_SIMPLES_031,
  ...INCENDIO_EXTINTORES,
  ...INCENDIO_HIDRANTES,
  ...INCENDIO_DETECCAO,
  ...INCENDIO_SINALIZACAO,
  ...INCENDIO_GAS,
  ...INCENDIO_SUPORTES,
  ...INCENDIO_PLANO_EMERGENCIA,
  ...LAMPADAS,
  ...COBERTURA_ENTRADA,
];

/** Ids que cada grupo TEM de conter (o teste confere). */
export const IDS_OBRIGATORIOS = {
  cozinha: ['fam_base_gavetas', 'fam_base_pia', 'fam_base_cooktop', 'fam_aereo', 'fam_aereo_basculante', 'fam_torre_forno', 'fam_paneleiro', 'fam_canto_l'],
  dormitorio: ['fam_guarda_roupa_modulo', 'fam_guarda_roupa_conjunto', 'fam_comoda', 'fam_criado_mudo', 'fam_cama_bau', 'fam_painel_tv'],
  salaAreas: ['fam_rack', 'fam_estante', 'fam_mesa_gaveteiro', 'fam_gabinete_banheiro', 'fam_armario_lavanderia', 'fam_escrivaninha'],
  geral: ['fam_modulo_branco', 'fam_bloco_livre', 'fam_mesa', 'fam_banco', 'fam_prateleira', 'fam_painel_ripado'],
  iluminacao: ['fam_luz_spot_embutir', 'fam_luz_plafon', 'fam_luz_pendente', 'fam_luz_arandela', 'fam_luz_piso', 'fam_luz_painel_led', 'fam_luz_fita_led', 'fam_luz_lustre'],
  disciplinasExemplo: ['fam_vaso_sanitario', 'fam_lavatorio', 'fam_ralo', 'fam_tomada', 'fam_interruptor', 'fam_luminaria_teto', 'fam_quadro_distribuicao', 'fam_difusor_teto'],
} as const;

/** Família da biblioteca (base, MEP ou geradores) pelo id; `undefined` se não existe em nenhuma. */
export function familiaDaBiblioteca(id: string): Familia | undefined {
  return BIBLIOTECA_BASE.find((f) => f.id === id)
    ?? BIBLIOTECA_MEP.find((f) => f.id === id)
    ?? GERADORES_MOVEIS.find((f) => f.id === id)
    ?? GERADORES_CORTINA.find((f) => f.id === id);
}
