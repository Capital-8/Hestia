import type { Lang } from './i18n.ts';
import type { Project } from './types.ts';

/*
 * ESPECIFICAÇÕES DO PREVENTIVO (0.3.0): os quadros de especificação da prancha e o quadro de notas gerais.
 * Cada equipamento usado no projeto tem um quadro com modelo, tensão, autonomia e grau de proteção; os valores padrão são
 * desta tabela (textos próprios, nos sete idiomas), marcados como valor típico (conferir), e o usuário os edita no projeto.
 * Nenhum nome de norma, empresa ou produto de terceiros entra aqui.
 */

export const EQUIPAMENTOS_ESPECIFICACAO = ['central', 'sirene', 'acionador', 'detector', 'cabo', 'luminaria'] as const;
export type EquipamentoEspecificacao = (typeof EQUIPAMENTOS_ESPECIFICACAO)[number];

export const CAMPOS_ESPECIFICACAO = ['modelo', 'tensao', 'autonomia', 'grauProtecao'] as const;
export type CampoEspecificacao = (typeof CAMPOS_ESPECIFICACAO)[number];

export type EspecificacaoEquipamento = Partial<Record<CampoEspecificacao, string>>;
/** Especificações editadas por equipamento; ausente = os padrões da tabela (por idioma). */
export type EspecificacoesPreventivo = Partial<Record<EquipamentoEspecificacao, EspecificacaoEquipamento>>;

const NOMES: Record<EquipamentoEspecificacao, Record<Lang, string>> = {
  central: { pt: 'Central de alarme', en: 'Alarm control panel', es: 'Central de alarma', de: 'Brandmeldezentrale', fr: 'Centrale d’alarme', it: 'Centrale di allarme', pl: 'Centrala alarmowa' },
  sirene: { pt: 'Sirene', en: 'Sounder', es: 'Sirena', de: 'Signalgeber', fr: 'Sirène', it: 'Sirena', pl: 'Sygnalizator dźwiękowy' },
  acionador: { pt: 'Acionador manual', en: 'Manual call point', es: 'Pulsador manual', de: 'Handmelder', fr: 'Déclencheur manuel', it: 'Pulsante manuale', pl: 'Ręczny przycisk alarmowy' },
  detector: { pt: 'Detector', en: 'Detector', es: 'Detector', de: 'Melder', fr: 'Détecteur', it: 'Rilevatore', pl: 'Czujka' },
  cabo: { pt: 'Cabo', en: 'Cable', es: 'Cable', de: 'Kabel', fr: 'Câble', it: 'Cavo', pl: 'Kabel' },
  luminaria: { pt: 'Luminária', en: 'Luminaire', es: 'Luminaria', de: 'Leuchte', fr: 'Appareil d’éclairage', it: 'Lampada', pl: 'Oprawa oświetleniowa' },
};

const CAMPOS: Record<CampoEspecificacao, Record<Lang, string>> = {
  modelo: { pt: 'Modelo', en: 'Model', es: 'Modelo', de: 'Modell', fr: 'Modèle', it: 'Modello', pl: 'Model' },
  tensao: { pt: 'Tensão', en: 'Voltage', es: 'Tensión', de: 'Spannung', fr: 'Tension', it: 'Tensione', pl: 'Napięcie' },
  autonomia: { pt: 'Autonomia', en: 'Autonomy', es: 'Autonomía', de: 'Autonomie', fr: 'Autonomie', it: 'Autonomia', pl: 'Czas podtrzymania' },
  grauProtecao: { pt: 'Grau de proteção', en: 'Protection degree', es: 'Grado de protección', de: 'Schutzart', fr: 'Degré de protection', it: 'Grado di protezione', pl: 'Stopień ochrony' },
};

const MARCAR: Record<Lang, string> = { pt: '(conferir)', en: '(to check)', es: '(comprobar)', de: '(prüfen)', fr: '(à vérifier)', it: '(verificare)', pl: '(do sprawdzenia)' };

const TITULO_QUADRO: Record<Lang, string> = {
  pt: 'Quadro de especificação',
  en: 'Specification table',
  es: 'Tabla de especificación',
  de: 'Spezifikationstabelle',
  fr: 'Tableau de spécification',
  it: 'Tabella di specifica',
  pl: 'Tabela specyfikacji',
};

const TITULO_NOTAS: Record<Lang, string> = {
  pt: 'Notas gerais do preventivo',
  en: 'Fire protection general notes',
  es: 'Notas generales de protección contra incendios',
  de: 'Allgemeine Hinweise zum Brandschutz',
  fr: 'Notes générales de protection incendie',
  it: 'Note generali antincendio',
  pl: 'Ogólne uwagi przeciwpożarowe',
};

const COLUNA_NOTA: Record<Lang, string> = {
  pt: 'Nota',
  en: 'Note',
  es: 'Nota',
  de: 'Hinweis',
  fr: 'Note',
  it: 'Nota',
  pl: 'Uwaga',
};

const PADRAO: Record<Lang, Record<EquipamentoEspecificacao, Record<CampoEspecificacao, string>>> = {
  pt: {
    central: { modelo: 'Central modular', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Sirene eletrônica', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Acionador manual com rearme', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Detector de teto', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Cabo rígido de cobre', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Bloco de emergência', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  en: {
    central: { modelo: 'Modular panel', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Electronic sounder', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Manual call point with reset', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Ceiling detector', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Rigid copper cable', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Emergency light unit', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  es: {
    central: { modelo: 'Central modular', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Sirena electrónica', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Pulsador manual con rearme', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Detector de techo', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Cable rígido de cobre', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Bloque de emergencia', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  de: {
    central: { modelo: 'Modulare Zentrale', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Elektronischer Signalgeber', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Handmelder mit Rückstellung', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Deckenmelder', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Starres Kupferkabel', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Notleuchte', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  fr: {
    central: { modelo: 'Centrale modulaire', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Sirène électronique', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Déclencheur manuel à réarmement', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Détecteur de plafond', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Câble rigide en cuivre', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Bloc d’éclairage de secours', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  it: {
    central: { modelo: 'Centrale modulare', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Sirena elettronica', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Pulsante manuale con riarmo', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Rilevatore a soffitto', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Cavo rigido in rame', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Lampada di emergenza', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
  pl: {
    central: { modelo: 'Centrala modułowa', tensao: '127/220 V', autonomia: '24 h', grauProtecao: 'IP54' },
    sirene: { modelo: 'Sygnalizator elektroniczny', tensao: '127/220 V', autonomia: '—', grauProtecao: 'IP54' },
    acionador: { modelo: 'Ręczny przycisk z ponownym uzbrojeniem', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    detector: { modelo: 'Czujka sufitowa', tensao: '24 V', autonomia: '—', grauProtecao: 'IP54' },
    cabo: { modelo: 'Kabel miedziany sztywny', tensao: '750 V', autonomia: '—', grauProtecao: '—' },
    luminaria: { modelo: 'Oprawa oświetlenia awaryjnego', tensao: '127/220 V', autonomia: '1 h', grauProtecao: 'IP54' },
  },
};

const NOTAS_PADRAO: Record<Lang, readonly string[]> = {
  pt: [
    'Valores típicos de mercado (conferir): confirmar com o responsável técnico antes de usar no projeto.',
    'As especificações dos equipamentos são editáveis no projeto e acompanham esta prancha.',
    'O programa confere o que foi colocado; não escolhe a posição dos equipamentos.',
  ],
  en: [
    'Typical market values (to check): confirm with the responsible professional before using them in the project.',
    'Equipment specifications are editable in the project and travel with this sheet.',
    'The program checks what was placed; it does not choose equipment positions.',
  ],
  es: [
    'Valores típicos de mercado (comprobar): confirmar con el responsable técnico antes de usarlos en el proyecto.',
    'Las especificaciones de los equipos son editables en el proyecto y acompañan esta lámina.',
    'El programa comprueba lo colocado; no elige la posición de los equipos.',
  ],
  de: [
    'Marktübliche Werte (prüfen): vor der Verwendung im Projekt mit der verantwortlichen Fachperson abstimmen.',
    'Die Gerätespezifikationen sind im Projekt editierbar und begleiten dieses Blatt.',
    'Das Programm prüft das Platzierte; es wählt keine Gerätepositionen.',
  ],
  fr: [
    'Valeurs typiques du marché (à vérifier) : à confirmer avec le responsable technique avant utilisation dans le projet.',
    'Les spécifications des équipements sont modifiables dans le projet et accompagnent cette feuille.',
    'Le programme vérifie ce qui a été placé ; il ne choisit pas la position des équipements.',
  ],
  it: [
    'Valori tipici di mercato (verificare): confermare con il responsabile tecnico prima dell’uso nel progetto.',
    'Le specifiche delle apparecchiature sono modificabili nel progetto e accompagnano questo foglio.',
    'Il programma verifica ciò che è stato collocato; non sceglie la posizione delle apparecchiature.',
  ],
  pl: [
    'Typowe wartości rynkowe (do sprawdzenia): przed użyciem w projekcie potwierdź z osobą odpowiedzialną technicznie.',
    'Specyfikacje urządzeń można edytować w projekcie i towarzyszą one temu arkuszowi.',
    'Program sprawdza to, co zostało umieszczone; nie wybiera położenia urządzeń.',
  ],
};

const LINGUA = (lang: Lang): Lang => (lang in PADRAO ? lang : 'pt');

export function rotuloEquipamentoPreventivo(eq: EquipamentoEspecificacao, lang: Lang = 'pt'): string {
  return NOMES[eq][LINGUA(lang)];
}

export function rotuloCampoEspecificacao(campo: CampoEspecificacao, lang: Lang = 'pt'): string {
  return CAMPOS[campo][LINGUA(lang)];
}

export function tituloQuadroEspecificacao(eq: EquipamentoEspecificacao, lang: Lang = 'pt'): string {
  const l = LINGUA(lang);
  return `${TITULO_QUADRO[l]} — ${NOMES[eq][l]}`;
}

export function tituloNotasGeraisPreventivo(lang: Lang = 'pt'): string {
  return TITULO_NOTAS[LINGUA(lang)];
}

export function rotuloColunaNotasPreventivo(lang: Lang = 'pt'): string {
  return COLUNA_NOTA[LINGUA(lang)];
}

/** Valor padrão de um campo do quadro, já marcado como valor típico (conferir) no idioma pedido. */
export function valorPadraoEspecificacao(eq: EquipamentoEspecificacao, campo: CampoEspecificacao, lang: Lang = 'pt'): string {
  const l = LINGUA(lang);
  const base = PADRAO[l][eq][campo];
  return base === '—' ? base : `${base} ${MARCAR[l]}`;
}

/** Valores do quadro de um equipamento: a edição do projeto, campo a campo, ou o padrão no idioma. */
export function especificacaoDoEquipamento(p: Pick<Project, 'preventivoEspecificacoes'>, eq: EquipamentoEspecificacao, lang: Lang = 'pt'): Record<CampoEspecificacao, string> {
  const ed = p.preventivoEspecificacoes?.[eq];
  const out = {} as Record<CampoEspecificacao, string>;
  for (const campo of CAMPOS_ESPECIFICACAO) {
    const v = ed?.[campo];
    out[campo] = typeof v === 'string' ? v : valorPadraoEspecificacao(eq, campo, lang);
  }
  return out;
}

/** Textos padrão das notas gerais (um texto próprio por idioma). */
export function notasGeraisPadraoPreventivo(lang: Lang = 'pt'): string[] {
  return [...NOTAS_PADRAO[LINGUA(lang)]];
}

/** Notas gerais em uso: as editadas no projeto quando existem (inclusive vazias), senão os padrões do idioma. */
export function notasGeraisPreventivo(p: Pick<Project, 'preventivoNotasGerais'>, lang: Lang = 'pt'): string[] {
  return Array.isArray(p.preventivoNotasGerais) ? [...p.preventivoNotasGerais] : notasGeraisPadraoPreventivo(lang);
}

/**
 * Equipamentos do preventivo usados no projeto, na ordem fixa (central, sirene, acionador, detector, cabo, luminária).
 * Central, sirene, acionador, detector e luminária saem das famílias de componente usadas; cabo, de circuitos de alarme ou
 * emergência existentes. Função pura e tolerante a projeto mínimo.
 */
export function equipamentosUsadosNoProjeto(p: Partial<Project>): EquipamentoEspecificacao[] {
  const usados = new Set<EquipamentoEspecificacao>();
  for (const e of Object.values(p.elements ?? {})) {
    if (!e || e.kind !== 'component') continue;
    const f = e.familyId;
    if (f === 'fam_inc_central_alarme') usados.add('central');
    else if (f === 'fam_inc_avisador_sonoro') usados.add('sirene');
    else if (f === 'fam_inc_acionador_manual') usados.add('acionador');
    else if (f === 'fam_inc_detector_fumaca' || f === 'fam_inc_detector_temperatura') usados.add('detector');
    if (f === 'fam_inc_bloco_emergencia' || f.startsWith('fam_luminaria') || f.startsWith('fam_luz_')) usados.add('luminaria');
    else {
      const fam = p.componentFamilies?.[f];
      if (fam && (fam.luz !== undefined || fam.categoria === 'luminaria' || fam.categoria === 'iluminacao')) usados.add('luminaria');
    }
  }
  for (const c of Object.values(p.circuitosEletricos ?? {})) {
    if (c && (c.tipo === 'alarme' || c.tipo === 'emergencia')) {
      usados.add('cabo');
      break;
    }
  }
  return EQUIPAMENTOS_ESPECIFICACAO.filter((eq) => usados.has(eq));
}
