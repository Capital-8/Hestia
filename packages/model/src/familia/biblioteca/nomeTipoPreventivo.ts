import type { Lang } from '../../i18n.ts';
import type { Project } from '../../types.ts';
import { FAMILIA_PISO_ANTIDERRAPANTE } from './pisoAntiderrapante.ts';

/** Prefixo das famílias de placa: a legenda numerada usa as combinações (`combinacoesPlaca`) no lugar da família. */
export const PREFIXO_PLACA = 'fam_inc_placa_';

/*
 * Nome legível do tipo do preventivo nos sete idiomas. A coluna "Tipo" da tela, do CSV e da prancha nunca mostra o id
 * interno: os tipos da biblioteca saem com um nome curto traduzido e os tipos próprios do projeto usam o nome editado
 * pelo usuário. Classes de piso antiderrapante são texto do próprio usuário e saem como estão.
 */
interface TextosTipoPreventivo {
  pqs: string;
  co2: string;
  agua: string;
  abrigoHidrante: string;
  mangotinho: string;
  recalque: string;
  sprinkler: string;
  detectorFumaca: string;
  detectorTemperatura: string;
  acionador: string;
  avisador: string;
  central: string;
  bloco: string;
  placa: string;
  painel: string;
  gas: string;
  gasPlural: string;
  ventPar: string;
  ventUnica: string;
  supParede: string;
  supPiso: string;
  j90: string;
  j45: string;
  te: string;
  luva: string;
  uniao: string;
  registro: string;
  reducao: string;
}

const TEXTOS_TIPO_PREVENTIVO: Record<Lang, TextosTipoPreventivo> = {
  pt: {
    pqs: 'Extintor PQS {kg} kg', co2: 'Extintor CO2 {kg} kg', agua: 'Extintor de água {l} L',
    abrigoHidrante: 'Abrigo de hidrante DN {dn}', mangotinho: 'Mangotinho DN {dn}', recalque: 'Registro de recalque DN {dn}',
    sprinkler: 'Chuveiro automático DN {dn}', detectorFumaca: 'Detector de fumaça DN {dn}', detectorTemperatura: 'Detector de temperatura DN {dn}',
    acionador: 'Acionador manual DN {dn}', avisador: 'Avisador sonoro DN {dn}', central: 'Central de alarme DN {dn}',
    bloco: 'Bloco de iluminação de emergência DN {dn}', placa: 'Placa {w} × {h} mm', painel: 'Painel {w} × {h} mm',
    gas: 'Abrigo de gás para {n} botijão', gasPlural: 'Abrigo de gás para {n} botijões', ventPar: 'Par de aberturas 100 × 100 mm', ventUnica: 'Abertura única 100 × 100 mm',
    supParede: 'Suporte de parede', supPiso: 'Suporte de piso',
    j90: 'Joelho 90° DN {dn}', j45: 'Joelho 45° DN {dn}', te: 'Tê DN {dn}', luva: 'Luva DN {dn}', uniao: 'União DN {dn}', registro: 'Registro de gaveta DN {dn}', reducao: 'Redução DN {a} × {b}',
  },
  en: {
    pqs: 'PQS extinguisher {kg} kg', co2: 'CO2 extinguisher {kg} kg', agua: 'Water extinguisher {l} L',
    abrigoHidrante: 'Hydrant cabinet DN {dn}', mangotinho: 'Hose reel DN {dn}', recalque: 'Fire connection DN {dn}',
    sprinkler: 'Automatic sprinkler DN {dn}', detectorFumaca: 'Smoke detector DN {dn}', detectorTemperatura: 'Heat detector DN {dn}',
    acionador: 'Manual call point DN {dn}', avisador: 'Sounder DN {dn}', central: 'Alarm control panel DN {dn}',
    bloco: 'Emergency luminaire DN {dn}', placa: 'Sign {w} × {h} mm', painel: 'Panel {w} × {h} mm',
    gas: 'Gas shelter for {n} cylinder', gasPlural: 'Gas shelter for {n} cylinders', ventPar: 'Permanent ventilation pair 100 × 100 mm', ventUnica: 'Single ventilation opening 100 × 100 mm',
    supParede: 'Wall support', supPiso: 'Floor support',
    j90: 'Elbow 90° DN {dn}', j45: 'Elbow 45° DN {dn}', te: 'Tee DN {dn}', luva: 'Coupling DN {dn}', uniao: 'Union DN {dn}', registro: 'Gate valve DN {dn}', reducao: 'Reducer DN {a} × {b}',
  },
  es: {
    pqs: 'Extintor PQS {kg} kg', co2: 'Extintor CO2 {kg} kg', agua: 'Extintor de agua {l} L',
    abrigoHidrante: 'Armario de hidrante DN {dn}', mangotinho: 'Carrete de manguera DN {dn}', recalque: 'Registro de conexión DN {dn}',
    sprinkler: 'Rociador automático DN {dn}', detectorFumaca: 'Detector de humo DN {dn}', detectorTemperatura: 'Detector de temperatura DN {dn}',
    acionador: 'Pulsador manual DN {dn}', avisador: 'Sirena DN {dn}', central: 'Central de alarma DN {dn}',
    bloco: 'Luminaria de emergencia DN {dn}', placa: 'Placa {w} × {h} mm', painel: 'Panel {w} × {h} mm',
    gas: 'Abrigo de gas para {n} botella', gasPlural: 'Abrigo de gas para {n} botellas', ventPar: 'Par de aberturas 100 × 100 mm', ventUnica: 'Abertura única 100 × 100 mm',
    supParede: 'Soporte de pared', supPiso: 'Soporte de suelo',
    j90: 'Codo 90° DN {dn}', j45: 'Codo 45° DN {dn}', te: 'Te DN {dn}', luva: 'Manguito DN {dn}', uniao: 'Unión DN {dn}', registro: 'Válvula de compuerta DN {dn}', reducao: 'Reducción DN {a} × {b}',
  },
  de: {
    pqs: 'PQS-Löscher {kg} kg', co2: 'CO2-Löscher {kg} kg', agua: 'Wasserlöscher {l} L',
    abrigoHidrante: 'Hydrantenschrank DN {dn}', mangotinho: 'Schlauchtrommel DN {dn}', recalque: 'Wandhydrant DN {dn}',
    sprinkler: 'Automatischer Sprinkler DN {dn}', detectorFumaca: 'Rauchmelder DN {dn}', detectorTemperatura: 'Temperaturmelder DN {dn}',
    acionador: 'Handmelder DN {dn}', avisador: 'Signalgeber DN {dn}', central: 'Brandmeldezentrale DN {dn}',
    bloco: 'Notleuchte DN {dn}', placa: 'Schild {w} × {h} mm', painel: 'Tafel {w} × {h} mm',
    gas: 'Gasbehälter für {n} Flasche', gasPlural: 'Gasbehälter für {n} Flaschen', ventPar: 'Lüftungspaar 100 × 100 mm', ventUnica: 'Einzelöffnung 100 × 100 mm',
    supParede: 'Wandhalterung', supPiso: 'Bodenhalterung',
    j90: 'Bogen 90° DN {dn}', j45: 'Bogen 45° DN {dn}', te: 'T-Stück DN {dn}', luva: 'Muffe DN {dn}', uniao: 'Kupplung DN {dn}', registro: 'Absperrschieber DN {dn}', reducao: 'Reduzierung DN {a} × {b}',
  },
  fr: {
    pqs: 'Extincteur PQS {kg} kg', co2: 'Extincteur CO2 {kg} kg', agua: 'Extincteur à eau {l} L',
    abrigoHidrante: 'Armoire d’incendie DN {dn}', mangotinho: 'Dévidoir DN {dn}', recalque: 'Raccord d’alimentation DN {dn}',
    sprinkler: 'Sprinkleur automatique DN {dn}', detectorFumaca: 'Détecteur de fumée DN {dn}', detectorTemperatura: 'Détecteur de température DN {dn}',
    acionador: 'Déclencheur manuel DN {dn}', avisador: 'Avertisseur sonore DN {dn}', central: 'Centrale d’alarme DN {dn}',
    bloco: 'Luminaire de secours DN {dn}', placa: 'Plaque {w} × {h} mm', painel: 'Panneau {w} × {h} mm',
    gas: 'Abri à gaz pour {n} bouteille', gasPlural: 'Abri à gaz pour {n} bouteilles', ventPar: 'Paire d’ouvertures 100 × 100 mm', ventUnica: 'Ouverture unique 100 × 100 mm',
    supParede: 'Support mural', supPiso: 'Support au sol',
    j90: 'Coude 90° DN {dn}', j45: 'Coude 45° DN {dn}', te: 'Té DN {dn}', luva: 'Manchon DN {dn}', uniao: 'Union DN {dn}', registro: 'Robinet-vanne DN {dn}', reducao: 'Réduction DN {a} × {b}',
  },
  it: {
    pqs: 'Estintore PQS {kg} kg', co2: 'Estintore CO2 {kg} kg', agua: 'Estintore ad acqua {l} L',
    abrigoHidrante: 'Cassetta antincendio DN {dn}', mangotinho: 'Naspo DN {dn}', recalque: 'Attacco antincendio DN {dn}',
    sprinkler: 'Sprinkler automatico DN {dn}', detectorFumaca: 'Rivelatore di fumo DN {dn}', detectorTemperatura: 'Rivelatore di temperatura DN {dn}',
    acionador: 'Pulsante manuale DN {dn}', avisador: 'Sirena DN {dn}', central: 'Centrale di allarme DN {dn}',
    bloco: 'Lampada di emergenza DN {dn}', placa: 'Cartello {w} × {h} mm', painel: 'Pannello {w} × {h} mm',
    gas: 'Riparo gas per {n} bombola', gasPlural: 'Riparo gas per {n} bombole', ventPar: 'Coppia di aperture 100 × 100 mm', ventUnica: 'Apertura singola 100 × 100 mm',
    supParede: 'Supporto a parete', supPiso: 'Supporto a pavimento',
    j90: 'Curva 90° DN {dn}', j45: 'Curva 45° DN {dn}', te: 'Te DN {dn}', luva: 'Manicotto DN {dn}', uniao: 'Giunto DN {dn}', registro: 'Valvola a saracinesca DN {dn}', reducao: 'Riduzione DN {a} × {b}',
  },
  pl: {
    pqs: 'Gaśnica PQS {kg} kg', co2: 'Gaśnica CO2 {kg} kg', agua: 'Gaśnica wodna {l} L',
    abrigoHidrante: 'Szafka hydrantowa DN {dn}', mangotinho: 'Bęben wężowy DN {dn}', recalque: 'Hydrant zewnętrzny DN {dn}',
    sprinkler: 'Tryskacz automatyczny DN {dn}', detectorFumaca: 'Czujka dymu DN {dn}', detectorTemperatura: 'Czujka temperatury DN {dn}',
    acionador: 'Ręczny ostrzegacz DN {dn}', avisador: 'Sygnalizator dźwiękowy DN {dn}', central: 'Centrala sygnalizacji DN {dn}',
    bloco: 'Oprawa awaryjna DN {dn}', placa: 'Tablica {w} × {h} mm', painel: 'Panel {w} × {h} mm',
    gas: 'Szafka gazowa na {n} butlę', gasPlural: 'Szafka gazowa na {n} butle', ventPar: 'Para otworów 100 × 100 mm', ventUnica: 'Pojedynczy otwór 100 × 100 mm',
    supParede: 'Uchwyt ścienny', supPiso: 'Uchwyt podłogowy',
    j90: 'Kolano 90° DN {dn}', j45: 'Kolano 45° DN {dn}', te: 'Trójnik DN {dn}', luva: 'Mufa DN {dn}', uniao: 'Złączka DN {dn}', registro: 'Zawór zasuwowy DN {dn}', reducao: 'Redukcja DN {a} × {b}',
  },
};

function preencherTipo(modelo: string, valores: Record<string, number | string>): string {
  return modelo.replace(/\{(\w+)\}/g, (_, chave: string) => String(valores[chave] ?? ''));
}

const FAMILIA_TIPO_TEMPLATE: Readonly<Record<string, keyof TextosTipoPreventivo>> = {
  fam_inc_joelho90: 'j90',
  fam_inc_joelho45: 'j45',
  fam_inc_te: 'te',
  fam_inc_luva: 'luva',
  fam_inc_uniao: 'uniao',
  fam_inc_registro_gaveta: 'registro',
  fam_inc_reducao: 'reducao',
  fam_inc_sprinkler_pendente: 'sprinkler',
  fam_inc_detector_fumaca: 'detectorFumaca',
  fam_inc_detector_temperatura: 'detectorTemperatura',
  fam_inc_acionador_manual: 'acionador',
  fam_inc_avisador_sonoro: 'avisador',
  fam_inc_central_alarme: 'central',
  fam_inc_bloco_emergencia: 'bloco',
};

/** Largura e altura do tipo na família do projeto (projeto antigo mantém as suas); sem ela, as medidas dadas. */
function medidasDoTipo(p: Project, familiaId: string, tipoId: string, w: number, h: number): { w: number; h: number } {
  const valores = p.componentFamilies?.[familiaId]?.tipos.find((t) => t.id === tipoId)?.valores;
  return { w: typeof valores?.L === 'number' ? valores.L : w, h: typeof valores?.A === 'number' ? valores.A : h };
}

/** Nome legível do tipo de um item do preventivo, no idioma pedido. Não devolve o id interno dos tipos da biblioteca. */
export function nomeDoTipoPreventivo(p: Project, familiaId: string, tipoId: string, lang: Lang = 'pt'): string {
  if (familiaId === FAMILIA_PISO_ANTIDERRAPANTE) return tipoId.trim();
  const textos = TEXTOS_TIPO_PREVENTIVO[lang] ?? TEXTOS_TIPO_PREVENTIVO.pt;
  const id = tipoId.trim();
  if (familiaId === 'fam_inc_extintor_pqs') {
    const m = /^pqs(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.pqs, { kg: Number(m[1]) });
  } else if (familiaId === 'fam_inc_extintor_co2') {
    const m = /^co2_(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.co2, { kg: Number(m[1]) });
  } else if (familiaId === 'fam_inc_extintor_agua') {
    const m = /^agua(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.agua, { l: Number(m[1]) });
  } else if (familiaId === 'fam_inc_hidrante_abrigo') {
    const m = /^hid_(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.abrigoHidrante, { dn: Number(m[1]) });
  } else if (familiaId === 'fam_inc_hidrante_mangotinho') {
    const m = /^mgt(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.mangotinho, { dn: Number(m[1]) });
  } else if (familiaId === 'fam_inc_hidrante_recalque') {
    const m = /^rec(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.recalque, { dn: Number(m[1]) });
  } else if (familiaId === 'fam_inc_abrigo_gas') {
    const m = /^gas(\d+)$/.exec(id);
    if (m) {
      const n = Number(m[1]);
      return preencherTipo(n === 1 ? textos.gas : textos.gasPlural, { n });
    }
  } else if (familiaId === 'fam_inc_ventilacao_permanente') {
    if (id === 'par') return textos.ventPar;
    if (id === 'unica') return textos.ventUnica;
  } else if (familiaId === 'fam_inc_suporte_extintor') {
    if (id === 'parede') return textos.supParede;
    if (id === 'piso') return textos.supPiso;
  } else if (familiaId === 'fam_inc_voce_aqui') {
    return preencherTipo(textos.painel, medidasDoTipo(p, familiaId, id, 600, 450));
  } else if (familiaId === 'fam_inc_ponto_encontro') {
    return preencherTipo(textos.placa, medidasDoTipo(p, familiaId, id, 600, 850));
  } else if (familiaId.startsWith(PREFIXO_PLACA)) {
    const m = /^p(\d+)$/.exec(id);
    if (m) {
      const w = Number(m[1]);
      return preencherTipo(textos.placa, { w, h: Math.round(w / 2) });
    }
    if (id === 'padrao') return preencherTipo(textos.placa, medidasDoTipo(p, familiaId, id, 200, 200));
  } else if (familiaId === 'fam_inc_reducao') {
    const m = /^r(\d+)_(\d+)$/.exec(id);
    if (m) return preencherTipo(textos.reducao, { a: Number(m[1]), b: Number(m[2]) });
  } else if (FAMILIA_TIPO_TEMPLATE[familiaId] !== undefined) {
    const m = /^dn(\d+)$/.exec(id);
    if (m) return preencherTipo(textos[FAMILIA_TIPO_TEMPLATE[familiaId]!], { dn: Number(m[1]) });
  }
  const familia = p.componentFamilies?.[familiaId];
  const doProjeto = familia?.tipos.find((t) => t.id === id)?.nome;
  return doProjeto ?? id;
}
