import type { Familia } from '@hestia/model';
import type { ResolucaoFamilia } from '@hestia/engine';
import type { PropInput } from './ifcProperties.ts';

/*
 * MEP no IFC4: `PredefinedType`, tipo IFC e os conjuntos padrão (`Pset_*Common`). O exportador já escreve o produto com a
 * classe da família; aqui ficam as decisões que o IFC espera para a rede abrir igual em outro programa:
 *
 * - `PredefinedType` da ocorrência: a família declara em `Familia.ifc.tipoPredefinido`; quando não declara, esta tabela
 *   cobre as famílias da biblioteca MEP e, por último, dá um valor genérico seguro por classe.
 * - `IfcTypeObject`: uma entrada por família + tipo, ligada às ocorrências por `IFCRELDEFINESBYTYPE`; sem tipo IFC para a
 *   classe (mobiliário etc.) nada é escrito.
 * - `Pset_*TypeCommon` no tipo (`HasPropertySets`): `Reference` (id da família); o que é nosso vai em `Hestia_Tipo`.
 *
 * Tudo é opcional: classe sem tipo/pset e família sem `PredefinedType` continuam saindo exatamente como antes.
 */

/** Classe da ocorrência → classe do `IfcTypeObject` (IFC4). */
const TIPO_DA_CLASSE: Readonly<Record<string, string>> = {
  IFCPIPESEGMENT: 'IFCPIPESEGMENTTYPE',
  IFCPIPEFITTING: 'IFCPIPEFITTINGTYPE',
  IFCDUCTSEGMENT: 'IFCDUCTSEGMENTTYPE',
  IFCDUCTFITTING: 'IFCDUCTFITTINGTYPE',
  IFCCABLECARRIERSEGMENT: 'IFCCABLECARRIERSEGMENTTYPE',
  IFCCABLECARRIERFITTING: 'IFCCABLECARRIERFITTINGTYPE',
  IFCCABLESEGMENT: 'IFCCABLESEGMENTTYPE',
  IFCSANITARYTERMINAL: 'IFCSANITARYTERMINALTYPE',
  IFCLIGHTFIXTURE: 'IFCLIGHTFIXTURETYPE',
  IFCOUTLET: 'IFCOUTLETTYPE',
  IFCSWITCHINGDEVICE: 'IFCSWITCHINGDEVICETYPE',
  IFCAIRTERMINAL: 'IFCAIRTERMINALTYPE',
  IFCTANK: 'IFCTANKTYPE',
  IFCPUMP: 'IFCPUMPTYPE',
  IFCFLOWMETER: 'IFCFLOWMETERTYPE',
  IFCBOILER: 'IFCBOILERTYPE',
  IFCVALVE: 'IFCVALVETYPE',
  IFCFIRESUPPRESSIONTERMINAL: 'IFCFIRESUPPRESSIONTERMINALTYPE',
  IFCALARM: 'IFCALARMTYPE',
  IFCSENSOR: 'IFCSENSORTYPE',
  IFCWASTETERMINAL: 'IFCWASTETERMINALTYPE',
  IFCSTACKTERMINAL: 'IFCSTACKTERMINALTYPE',
  IFCELECTRICDISTRIBUTIONBOARD: 'IFCELECTRICDISTRIBUTIONBOARDTYPE',
  IFCJUNCTIONBOX: 'IFCJUNCTIONBOXTYPE',
  IFCPROTECTIVEDEVICE: 'IFCPROTECTIVEDEVICETYPE',
  IFCELECTRICAPPLIANCE: 'IFCELECTRICAPPLIANCETYPE',
  IFCBUILDINGELEMENTPROXY: 'IFCBUILDINGELEMENTPROXYTYPE',
};

/** `Pset_*TypeCommon` de cada classe (o nome é o do IFC4; não há conjunto padrão para toda classe). */
const PSET_DA_CLASSE: Readonly<Record<string, string>> = {
  IFCPIPESEGMENT: 'Pset_PipeSegmentTypeCommon',
  IFCPIPEFITTING: 'Pset_PipeFittingTypeCommon',
  IFCDUCTSEGMENT: 'Pset_DuctSegmentTypeCommon',
  IFCDUCTFITTING: 'Pset_DuctFittingTypeCommon',
  IFCCABLECARRIERSEGMENT: 'Pset_CableCarrierSegmentTypeCommon',
  IFCCABLECARRIERFITTING: 'Pset_CableCarrierFittingTypeCommon',
  IFCCABLESEGMENT: 'Pset_CableSegmentTypeCommon',
  IFCSANITARYTERMINAL: 'Pset_SanitaryTerminalTypeCommon',
  IFCLIGHTFIXTURE: 'Pset_LightFixtureTypeCommon',
  IFCOUTLET: 'Pset_OutletTypeCommon',
  IFCSWITCHINGDEVICE: 'Pset_SwitchingDeviceTypeCommon',
  IFCAIRTERMINAL: 'Pset_AirTerminalTypeCommon',
  IFCTANK: 'Pset_TankTypeCommon',
  IFCPUMP: 'Pset_PumpTypeCommon',
  IFCFLOWMETER: 'Pset_FlowMeterTypeCommon',
  IFCBOILER: 'Pset_BoilerTypeCommon',
  IFCVALVE: 'Pset_ValveTypeCommon',
  IFCFIRESUPPRESSIONTERMINAL: 'Pset_FireSuppressionTerminalTypeCommon',
  IFCALARM: 'Pset_AlarmTypeCommon',
  IFCSENSOR: 'Pset_SensorTypeCommon',
  IFCWASTETERMINAL: 'Pset_WasteTerminalTypeCommon',
  IFCSTACKTERMINAL: 'Pset_StackTerminalTypeCommon',
  IFCELECTRICDISTRIBUTIONBOARD: 'Pset_ElectricDistributionBoardTypeCommon',
  IFCJUNCTIONBOX: 'Pset_JunctionBoxTypeCommon',
  IFCPROTECTIVEDEVICE: 'Pset_ProtectiveDeviceTypeCommon',
  IFCELECTRICAPPLIANCE: 'Pset_ElectricApplianceTypeCommon',
  IFCBUILDINGELEMENTPROXY: 'Pset_BuildingElementProxyCommon',
};

/** Classes cujo `Pset_*TypeCommon` do IFC4 tem `NominalDiameter`; nas demais o diâmetro vai no conjunto `Hestia_`. */
const DIAMETRO_NO_PADRAO = new Set(['IFCPIPESEGMENT']);

/** `PredefinedType` de `IfcWasteTerminal` (IFC4) pelo papel do ralo/caixa, lido do id da família. */
function predefinidoDeTerminalDeResiduo(id: string): string | undefined {
  if (/ralo.*sifonado/.test(id)) return 'FLOORTRAP';
  if (/^fam_ralo/.test(id)) return 'FLOORWASTE';
  if (/caixa_sifonada/.test(id)) return 'GULLYSUMP';
  if (/caixa_gordura/.test(id)) return 'GREASEINTERCEPTOR';
  if (/caixa_inspecao|caixa_quadrada|caixa_circular/.test(id)) return 'GULLYSUMP';
  return undefined;
}

/** `PredefinedType` de `IfcCableCarrierFitting` (IFC4) pelo id da curva, luva ou junção. */
function predefinidoDeConexaoDeEletroduto(id: string): string | undefined {
  if (/curva|bend/.test(id)) return 'BEND';
  if (/luva|conector|connector/.test(id)) return 'NOTDEFINED';
  if (/juncao|junction|_te$|_te_|tee/.test(id)) return 'JUNCTION';
  return undefined;
}

/** `PredefinedType` por id de família (só quando a própria família não declara). */
const PREDEFINIDO_DA_FAMILIA: Readonly<Record<string, string>> = {
  // Aparelhos sanitários (IfcSanitaryTerminalTypeEnum).
  fam_pia_cozinha: 'SINK',
  fam_tanque_lavar: 'SINK',
  fam_maquina_lavar_roupa: 'USERDEFINED',
  fam_chuveiro_eletrico: 'SHOWER',
  fam_chuveiro_misturador: 'SHOWER',
  fam_torneira_jardim: 'USERDEFINED',
  fam_bacia_caixa_acoplada: 'TOILETPAN',
  fam_mictorio: 'URINAL',
  fam_bide: 'BIDET',
  // Pontos elétricos (IfcOutletTypeEnum).
  fam_tomada_2p_t: 'POWEROUTLET',
  fam_tomada_dupla: 'POWEROUTLET',
  fam_tomada_especifica: 'POWEROUTLET',
  fam_ponto_tv: 'AUDIOVISUALOUTLET',
  fam_ponto_dados: 'DATAOUTLET',
  fam_ponto_telefone: 'TELEPHONEOUTLET',
  // Incêndio (IfcFireSuppressionTerminalTypeEnum).
  // O IFC4 não tem valor de enum para extintor portátil em `IfcFireSuppressionTerminalTypeEnum`; o tipo do IFC fica
  // USERDEFINED e o `Reference` do Pset leva o id da família (o extintor não é terminal de rede).
  fam_inc_extintor_pqs: 'USERDEFINED',
  fam_inc_extintor_co2: 'USERDEFINED',
  fam_inc_extintor_agua: 'USERDEFINED',
  fam_inc_hidrante_abrigo: 'FIREHYDRANT',
  fam_inc_hidrante_mangotinho: 'HOSEREEL',
  fam_inc_hidrante_recalque: 'BREECHINGINLET',
  fam_inc_sprinkler_pendente: 'SPRINKLER',
  // Alarme (IfcAlarmTypeEnum).
  fam_inc_acionador_manual: 'BREAKGLASSBUTTON',
  fam_inc_avisador_sonoro: 'SIREN',
  fam_inc_central_alarme: 'USERDEFINED',
  fam_inc_bloco_emergencia: 'LIGHT',
  // Sensores (IfcSensorTypeEnum).
  fam_sensor_presenca: 'MOVEMENTSENSOR',
  fam_inc_detector_fumaca: 'SMOKESENSOR',
  fam_inc_detector_temperatura: 'HEATSENSOR',
  // Gás e suporte no preventivo (0.3.0): proxy com tipo declarado pelo usuário.
  fam_inc_abrigo_gas: 'USERDEFINED',
  fam_inc_ventilacao_permanente: 'USERDEFINED',
  fam_inc_suporte_extintor: 'USERDEFINED',
  // Reservatórios (IfcTankTypeEnum).
  fam_caixa_dagua: 'STORAGE',
  // Equipamentos hidráulicos.
  fam_bomba_centrifuga: 'ENDSUCTION',
  fam_hidrometro: 'WATERMETER',
  fam_aquecedor_gas_passagem: 'WATER',
  // Ventilação do esgoto (IfcStackTerminalTypeEnum).
  fam_vent_terminal: 'COWL',
  // Ar (IfcAirTerminalTypeEnum).
  fam_difusor_quadrado: 'DIFFUSER',
  fam_difusor_redondo: 'DIFFUSER',
  fam_grelha: 'GRILLE',
};

/** `PredefinedType` genérico por classe quando a família não diz nada (valor seguro do enum IFC4). */
const PREDEFINIDO_DA_CLASSE: Readonly<Record<string, string>> = {
  IFCPIPESEGMENT: 'RIGIDSEGMENT',
  IFCPIPEFITTING: 'NOTDEFINED',
  IFCDUCTSEGMENT: 'RIGIDSEGMENT',
  IFCDUCTFITTING: 'NOTDEFINED',
  IFCCABLECARRIERSEGMENT: 'NOTDEFINED',
  IFCCABLECARRIERFITTING: 'NOTDEFINED',
  IFCCABLESEGMENT: 'CONDUCTORSEGMENT',
  IFCSANITARYTERMINAL: 'NOTDEFINED',
  IFCLIGHTFIXTURE: 'POINTSOURCE',
  IFCOUTLET: 'POWEROUTLET',
  IFCSWITCHINGDEVICE: 'TOGGLESWITCH',
  IFCAIRTERMINAL: 'NOTDEFINED',
  IFCTANK: 'NOTDEFINED',
  IFCPUMP: 'NOTDEFINED',
  IFCFLOWMETER: 'NOTDEFINED',
  IFCBOILER: 'NOTDEFINED',
  IFCVALVE: 'ISOLATING',
  IFCFIRESUPPRESSIONTERMINAL: 'NOTDEFINED',
  IFCALARM: 'NOTDEFINED',
  IFCSENSOR: 'NOTDEFINED',
  IFCWASTETERMINAL: 'NOTDEFINED',
  IFCSTACKTERMINAL: 'COWL',
  IFCELECTRICDISTRIBUTIONBOARD: 'DISTRIBUTIONBOARD',
  IFCJUNCTIONBOX: 'POWER',
  IFCPROTECTIVEDEVICE: 'CIRCUITBREAKER',
  IFCELECTRICAPPLIANCE: 'NOTDEFINED',
};

/** Famílias MEP com id próprio: o `PredefinedType` do tipo enriquece o registro, sem mudar a classe. */
function predefinidoPorId(familia: Familia, classe: string): string | undefined {
  if (classe === 'IFCVALVE') return /retencao|reten\u00e7\u00e3o|check/i.test(familia.id) ? 'CHECKVALVE' : 'ISOLATING';
  if (classe === 'IFCCABLECARRIERSEGMENT') return /eletrocalha|bandeja/i.test(familia.id) ? 'CABLELADDERSEGMENT' : 'CONDUITSEGMENT';
  if (classe === 'IFCWASTETERMINAL') return predefinidoDeTerminalDeResiduo(familia.id);
  if (classe === 'IFCCABLECARRIERFITTING') return predefinidoDeConexaoDeEletroduto(familia.id);
  if (classe === 'IFCFLOWMETER') return 'WATERMETER';
  if (classe === 'IFCSTACKTERMINAL') return 'COWL';
  if (classe === 'IFCPROTECTIVEDEVICE') return 'CIRCUITBREAKER';
  return PREDEFINIDO_DA_FAMILIA[familia.id];
}

/** `PredefinedType` da ocorrência: o da família, o da tabela por id ou o genérico da classe. */
export function predefinidoDoComponente(familia: Familia | undefined, classe: string): string | undefined {
  const declarado = familia?.ifc?.tipoPredefinido;
  if (declarado) return declarado;
  const porId = familia ? predefinidoPorId(familia, classe) : undefined;
  return porId ?? PREDEFINIDO_DA_CLASSE[classe];
}

/** Classe do `IfcTypeObject` para a classe da ocorrência (sem tipo IFC, `undefined`). */
export function tipoIfcDaClasse(classe: string): string | undefined {
  return TIPO_DA_CLASSE[classe];
}

/** Nome do `Pset_*TypeCommon` da classe, ou `undefined` quando não há conjunto padrão. */
export function psetComumDaClasse(classe: string): string | undefined {
  return PSET_DA_CLASSE[classe];
}

/** Número finito e positivo do meio resolvido da família (mm), ou `undefined`. */
function medida(res: ResolucaoFamilia, nome: string): number | undefined {
  const v = res.env[nome];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

/** Diâmetro nominal (mm) das classes hidráulicas que o têm, ou `undefined`. */
function diametroNominal(classe: string, res: ResolucaoFamilia): [string, PropInput] | undefined {
  if (!['IFCPIPESEGMENT', 'IFCPIPEFITTING', 'IFCVALVE'].includes(classe)) return undefined;
  const dn = medida(res, 'DN') ?? medida(res, 'DNs') ?? medida(res, 'DNr');
  return dn === undefined ? undefined : ['NominalDiameter', { ifc: 'IFCPOSITIVELENGTHMEASURE', value: dn }];
}

/** Propriedades do padrão no tipo: `Reference` é o id da família (IfcIdentifier) e, no tubo, o diâmetro nominal (mm). */
export function propriedadesComuns(classe: string, familia: Familia, res: ResolucaoFamilia): Array<[string, PropInput]> {
  const props: Array<[string, PropInput]> = [['Reference', familia.id]];
  const dn = diametroNominal(classe, res);
  if (dn && DIAMETRO_NO_PADRAO.has(classe)) props.push(dn);
  return props;
}

/** Propriedades nossas do tipo (fora do padrão), para o conjunto `Hestia_Tipo`. */
export function propriedadesProprias(classe: string, res: ResolucaoFamilia): Array<[string, PropInput]> {
  const props: Array<[string, PropInput]> = [];
  const dn = diametroNominal(classe, res);
  if (dn && !DIAMETRO_NO_PADRAO.has(classe)) props.push(dn);
  if (classe === 'IFCLIGHTFIXTURE') {
    const fluxo = medida(res, 'fluxoLuminoso');
    const temperatura = medida(res, 'temperaturaCor');
    if (fluxo !== undefined) props.push(['LuminousFlux', Math.round(fluxo)]);
    if (temperatura !== undefined) props.push(['ColorTemperature', Math.round(temperatura)]);
  }
  return props;
}
