import type { Lang } from '../../i18n.ts';
import type { Id } from '../../types.ts';
import type { Ambiente, PavimentoAnalisavel, ProblemaCritico, Regra } from '../tipos.ts';
import { analisarFluxo, type ArestaFluxo, type NoFluxo, type ViolacaoFluxo } from '../fluxoMatriz.ts';
import { nomeDe, problema } from './util.ts';

type Texto = Record<Lang, string>;

function escolher(lang: Lang | undefined, t: Texto): string {
  return t[lang ?? 'pt'] ?? t.pt;
}

const ROTULOS_USO: Record<Lang, Record<string, string>> = {
  pt: {
    quarto: 'quarto', sala: 'sala', jantar: 'sala de jantar', cozinha: 'cozinha', banho: 'banheiro', lavabo: 'lavabo',
    servico: 'serviço', despensa: 'despensa', closet: 'closet', escritorio: 'escritório', circulacao: 'circulação',
    escada: 'escada', garagem: 'garagem', varanda: 'varanda', outro: 'outro uso',
  },
  en: {
    quarto: 'bedroom', sala: 'living room', jantar: 'dining room', cozinha: 'kitchen', banho: 'bathroom', lavabo: 'powder room',
    servico: 'service area', despensa: 'pantry', closet: 'closet', escritorio: 'office', circulacao: 'circulation',
    escada: 'stair', garagem: 'garage', varanda: 'veranda', outro: 'other use',
  },
  es: {
    quarto: 'dormitorio', sala: 'salón', jantar: 'comedor', cozinha: 'cocina', banho: 'baño', lavabo: 'aseo',
    servico: 'área de servicio', despensa: 'despensa', closet: 'vestidor', escritorio: 'estudio', circulacao: 'circulación',
    escada: 'escalera', garagem: 'garaje', varanda: 'terraza', outro: 'otro uso',
  },
  de: {
    quarto: 'Schlafraum', sala: 'Wohnzimmer', jantar: 'Esszimmer', cozinha: 'Küche', banho: 'Bad', lavabo: 'WC',
    servico: 'Wirtschaftsbereich', despensa: 'Speisekammer', closet: 'Ankleideraum', escritorio: 'Arbeitszimmer',
    circulacao: 'Erschließung', escada: 'Treppe', garagem: 'Garage', varanda: 'Veranda', outro: 'andere Nutzung',
  },
  fr: {
    quarto: 'chambre', sala: 'séjour', jantar: 'salle à manger', cozinha: 'cuisine', banho: 'salle de bain', lavabo: 'WC',
    servico: 'zone de service', despensa: 'cellier', closet: 'dressing', escritorio: 'bureau', circulacao: 'circulation',
    escada: 'escalier', garagem: 'garage', varanda: 'véranda', outro: 'autre usage',
  },
  it: {
    quarto: 'camera', sala: 'soggiorno', jantar: 'sala da pranzo', cozinha: 'cucina', banho: 'bagno', lavabo: 'WC',
    servico: 'area di servizio', despensa: 'dispensa', closet: 'cabina armadio', escritorio: 'studio', circulacao: 'circolazione',
    escada: 'scala', garagem: 'garage', varanda: 'veranda', outro: 'altro uso',
  },
  pl: {
    quarto: 'sypialnia', sala: 'salon', jantar: 'jadalnia', cozinha: 'kuchnia', banho: 'łazienka', lavabo: 'toaleta',
    servico: 'strefa obsługi', despensa: 'spiżarnia', closet: 'garderoba', escritorio: 'gabinet', circulacao: 'komunikacja',
    escada: 'schody', garagem: 'garaż', varanda: 'weranda', outro: 'inne przeznaczenie',
  },
};

function rotuloUsoLang(lang: Lang, uso: string): string {
  const tab = ROTULOS_USO[lang] ?? ROTULOS_USO.pt;
  return tab[uso] ?? uso;
}

function montarGrafo(ctx: Parameters<Regra['verifica']>[0]): { nos: NoFluxo[]; arestas: ArestaFluxo[]; porId: Map<Id, Ambiente> } {
  const porId = new Map<Id, Ambiente>();
  const nos: NoFluxo[] = [];
  for (const pav of ctx.planta.pavimentos) {
    for (const a of pav.ambientes) {
      porId.set(a.id, a);
      nos.push({ id: a.id, uso: a.uso, nome: a.nome, suite: a.suite, comum: a.comum, pavimentoId: a.pavimentoId });
    }
  }
  const arestas: ArestaFluxo[] = [];
  const ligar = (a: string, b: string, via?: string): void => {
    if (a === b || !porId.has(a) || !porId.has(b)) return;
    arestas.push({ a, b, ...(via ? { via } : {}) });
  };
  for (const pav of ctx.planta.pavimentos) {
    for (const c of pav.conexoes) {
      if (c.b === 'exterior') {
        if (c.a !== 'exterior' && porId.has(c.a)) arestas.push({ a: c.a, b: 'exterior', via: c.via });
      } else if (c.a === 'exterior') {
        if (porId.has(c.b)) arestas.push({ a: c.b, b: 'exterior', via: c.via });
      } else ligar(c.a, c.b, c.via);
    }
    for (const e of pav.escadas) {
      if (e.ambienteBaseId && e.ambienteTopoId) ligar(e.ambienteBaseId, e.ambienteTopoId, 'escada');
    }
  }
  // Varanda e garagem no chão são abertas para fora: entrar por elas é entrar pela rua, mesmo sem porta.
  const chao = ctx.planta.pavimentos.find((p) => p.ambientes.length > 0);
  for (const a of chao?.ambientes ?? []) {
    if (a.uso === 'varanda' || a.uso === 'garagem') arestas.push({ a: a.id, b: 'exterior', via: 'aberta' });
  }
  for (const l of ctx.planta.ligacoes) {
    if (l.ambienteDe && l.ambientePara) ligar(l.ambienteDe, l.ambientePara, 'escada');
  }
  return { nos, arestas, porId };
}

function pavimentoDe(ctx: Parameters<Regra['verifica']>[0], a: Ambiente): PavimentoAnalisavel {
  return ctx.planta.pavimentos.find((p) => p.id === a.pavimentoId) ?? ctx.planta.pavimentos[0]!;
}

export const PASSAGEM_INDEVIDA: Regra = {
  id: 'circ.passagem_indevida',
  familia: 'circulacao',
  titulo: 'Fluxo e passagem indevidos entre ambientes',
  nivelPadrao: 'importante',
  aplica: (c) => c.planta.pavimentos.some((p) => p.ambientes.length > 0),
  verifica(ctx) {
    const lang = ctx.lang ?? 'pt';
    const g = montarGrafo(ctx);
    const violacoes = analisarFluxo({ ambientes: g.nos, conexoes: g.arestas });
    const ambienteDe = (id: Id): Ambiente | undefined => g.porId.get(id);
    const nome = (id: Id): string => {
      const a = ambienteDe(id);
      return a ? nomeDe(a) : id;
    };
    const nomeLista = (ids: readonly Id[]): string => ids.map(nome).join(', ');
    const out: ProblemaCritico[] = [];

    const problemasPorTipo = (v: ViolacaoFluxo): ProblemaCritico | null => {
      const [principalId, ...outros] = v.ambienteIds;
      const principal = principalId ? ambienteDe(principalId) : undefined;
      if (!principal) return null;
      switch (v.tipo) {
        case 'quartoSoPorPrivado': {
          const passagem = v.passagemIds && v.passagemIds.length > 0 ? v.passagemIds : outros;
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            nivel: 'grave',
            ambienteIds: [principal.id, ...passagem],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} só é acessado passando por ${nomeLista(passagem)}: ambiente íntimo alcançado através de closet ou banho, sem acesso independente.`,
              en: `${nomeDe(principal)} is only reached through ${nomeLista(passagem)}: a private room entered through a closet or bathroom, with no independent access.`,
              es: `${nomeDe(principal)} solo se accede pasando por ${nomeLista(passagem)}: ambiente íntimo al que se llega a través de un vestidor o baño, sin acceso independiente.`,
              de: `${nomeDe(principal)} ist nur über ${nomeLista(passagem)} erreichbar: ein privater Raum, der durch einen Ankleideraum oder ein Bad betreten wird, ohne eigenen Zugang.`,
              fr: `${nomeDe(principal)} n’est accessible qu’en passant par ${nomeLista(passagem)} : une pièce intime atteinte par un dressing ou une salle de bain, sans accès indépendant.`,
              it: `${nomeDe(principal)} è raggiungibile solo passando per ${nomeLista(passagem)}: ambiente intimo raggiunto attraverso una cabina armadio o un bagno, senza accesso indipendente.`,
              pl: `${nomeDe(principal)} jest dostępny tylko przez ${nomeLista(passagem)}: pomieszczenie prywatne dostępne przez garderobę lub łazienkę, bez niezależnego wejścia.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Dar ao quarto acesso direto a partir de corredor, hall ou circulação; closet e banheiro não devem ser passagem.',
              en: 'Give the bedroom direct access from a corridor, hall or circulation; closets and bathrooms must not be passages.',
              es: 'Dar al dormitorio acceso directo desde un pasillo, hall o circulación; el vestidor y el baño no deben ser pasajes.',
              de: 'Dem Schlafraum direkten Zugang von Flur, Diele oder Erschließung geben; Ankleideraum und Bad dürfen keine Durchgänge sein.',
              fr: 'Donner à la chambre un accès direct depuis un couloir, un hall ou une circulation ; le dressing et la salle de bain ne doivent pas être des passages.',
              it: 'Dare alla camera accesso diretto da corridoio, hall o circolazione; cabina armadio e bagno non devono essere passaggi.',
              pl: 'Zapewnić sypialni bezpośredni dostęp z korytarza, holu lub komunikacji; garderoba i łazienka nie mogą być przejściami.',
            }),
          });
        }
        case 'banhoPassagem': {
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, ...outros],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} é passagem para ${nomeLista(outros)}: o banheiro não deve ser caminho entre ambientes.`,
              en: `${nomeDe(principal)} is a passage to ${nomeLista(outros)}: a bathroom must not be a route between rooms.`,
              es: `${nomeDe(principal)} es pasaje hacia ${nomeLista(outros)}: el baño no debe ser un camino entre ambientes.`,
              de: `${nomeDe(principal)} ist Durchgang zu ${nomeLista(outros)}: ein Bad darf kein Weg zwischen Räumen sein.`,
              fr: `${nomeDe(principal)} est un passage vers ${nomeLista(outros)} : une salle de bain ne doit pas être un chemin entre pièces.`,
              it: `${nomeDe(principal)} è un passaggio verso ${nomeLista(outros)}: un bagno non deve essere un percorso tra ambienti.`,
              pl: `${nomeDe(principal)} jest przejściem do ${nomeLista(outros)}: łazienka nie może być drogą między pomieszczeniami.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Retirar a passagem pelo banheiro e abrir acesso próprio para os ambientes que dependem dele, a partir da circulação ou do ambiente que servem.',
              en: 'Remove the route through the bathroom and give the rooms that depend on it their own access from circulation or from the room they serve.',
              es: 'Eliminar el paso por el baño y abrir acceso propio para los ambientes que dependen de él, desde la circulación o desde el ambiente al que sirven.',
              de: 'Den Durchgang durch das Bad entfernen und den abhängigen Räumen einen eigenen Zugang von der Erschließung oder dem versorgten Raum geben.',
              fr: 'Supprimer le passage par la salle de bain et donner aux pièces qui en dépendent leur propre accès depuis la circulation ou depuis la pièce desservie.',
              it: 'Eliminare il passaggio dal bagno e dare agli ambienti che ne dipendono un accesso proprio dalla circolazione o dall’ambiente servito.',
              pl: 'Usunąć przejście przez łazienkę i zapewnić pomieszczeniom od niej zależnym własny dostęp z komunikacji albo z obsługiwanego pomieszczenia.',
            }),
          });
        }
        case 'lavaboPassagem': {
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, ...outros],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} é usado como passagem para ${nomeLista(outros)}: o lavabo não deve ligar dois ambientes.`,
              en: `${nomeDe(principal)} is used as a passage to ${nomeLista(outros)}: a powder room must not connect two rooms.`,
              es: `${nomeDe(principal)} se usa como pasaje hacia ${nomeLista(outros)}: el aseo no debe unir dos ambientes.`,
              de: `${nomeDe(principal)} wird als Durchgang zu ${nomeLista(outros)} genutzt: ein WC darf keine zwei Räume verbinden.`,
              fr: `${nomeDe(principal)} sert de passage vers ${nomeLista(outros)} : un WC ne doit pas relier deux pièces.`,
              it: `${nomeDe(principal)} è usato come passaggio verso ${nomeLista(outros)}: un WC non deve unire due ambienti.`,
              pl: `${nomeDe(principal)} służy jako przejście do ${nomeLista(outros)}: toaleta nie może łączyć dwóch pomieszczeń.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Dar aos ambientes vizinhos acesso próprio pela circulação e deixar o lavabo como ambiente terminal.',
              en: 'Give neighboring rooms their own access from circulation and keep the powder room as a terminal room.',
              es: 'Dar a los ambientes vecinos acceso propio por la circulación y dejar el aseo como ambiente terminal.',
              de: 'Den Nachbarräumen eigenen Zugang über die Erschließung geben und das WC als Endraum belassen.',
              fr: 'Donner aux pièces voisines leur propre accès par la circulation et laisser le WC comme pièce terminale.',
              it: 'Dare agli ambienti vicini accesso proprio dalla circolazione e lasciare il WC come ambiente terminale.',
              pl: 'Zapewnić sąsiednim pomieszczeniom własny dostęp z komunikacji i pozostawić toaletę jako pomieszczenie końcowe.',
            }),
          });
        }
        case 'servicoPassagem': {
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, ...outros],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} é passagem para ${nomeLista(outros)}: a área de serviço não deve ser caminho para outros ambientes.`,
              en: `${nomeDe(principal)} is a passage to ${nomeLista(outros)}: the service area must not be a route to other rooms.`,
              es: `${nomeDe(principal)} es pasaje hacia ${nomeLista(outros)}: el área de servicio no debe ser camino hacia otros ambientes.`,
              de: `${nomeDe(principal)} ist Durchgang zu ${nomeLista(outros)}: der Wirtschaftsbereich darf kein Weg zu anderen Räumen sein.`,
              fr: `${nomeDe(principal)} est un passage vers ${nomeLista(outros)} : la zone de service ne doit pas être un chemin vers d’autres pièces.`,
              it: `${nomeDe(principal)} è un passaggio verso ${nomeLista(outros)}: l’area di servizio non deve essere un percorso verso altri ambienti.`,
              pl: `${nomeDe(principal)} jest przejściem do ${nomeLista(outros)}: strefa obsługi nie może być drogą do innych pomieszczeń.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Retirar a passagem pela área de serviço e dar acesso independente aos ambientes que dependem dela.',
              en: 'Remove the route through the service area and give the rooms that depend on it independent access.',
              es: 'Eliminar el paso por el área de servicio y dar acceso independiente a los ambientes que dependen de ella.',
              de: 'Den Durchgang durch den Wirtschaftsbereich entfernen und den abhängigen Räumen eigenen Zugang geben.',
              fr: 'Supprimer le passage par la zone de service et donner un accès indépendant aux pièces qui en dépendent.',
              it: 'Eliminare il passaggio dall’area di servizio e dare accesso indipendente agli ambienti che ne dipendono.',
              pl: 'Usunąć przejście przez strefę obsługi i zapewnić pomieszczeniom od niej zależnym niezależny dostęp.',
            }),
          });
        }
        case 'servicoSoSocial': {
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, ...outros],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} só se alcança atravessando a zona social (${nomeLista(outros)}) e não tem saída externa: roupa, lixo e serviço cruzam a sala.`,
              en: `${nomeDe(principal)} can only be reached through the social zone (${nomeLista(outros)}) and has no outside exit: laundry, waste and service traffic cross the living area.`,
              es: `${nomeDe(principal)} solo se alcanza atravesando la zona social (${nomeLista(outros)}) y no tiene salida exterior: ropa, residuos y servicio cruzan la sala.`,
              de: `${nomeDe(principal)} ist nur über den Wohnbereich (${nomeLista(outros)}) erreichbar und hat keinen Ausgang nach außen: Wäsche, Abfall und Dienstwege kreuzen das Wohnzimmer.`,
              fr: `${nomeDe(principal)} n’est accessible qu’en traversant la zone sociale (${nomeLista(outros)}) et n’a pas de sortie extérieure : linge, déchets et service traversent le séjour.`,
              it: `${nomeDe(principal)} è raggiungibile solo attraversando la zona sociale (${nomeLista(outros)}) e non ha uscita esterna: biancheria, rifiuti e servizio attraversano il soggiorno.`,
              pl: `${nomeDe(principal)} jest dostępny tylko przez strefę dzienną (${nomeLista(outros)}) i nie ma wyjścia na zewnątrz: pranie, odpady i obsługa przechodzą przez salon.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Ligar a área de serviço à cozinha ou a um corredor de serviço e prever saída para a área externa.',
              en: 'Connect the service area to the kitchen or a service corridor and provide an exit to the outside.',
              es: 'Conectar el área de servicio con la cocina o con un pasillo de servicio y prever salida al exterior.',
              de: 'Den Wirtschaftsbereich mit der Küche oder einem Dienstflur verbinden und einen Ausgang nach außen vorsehen.',
              fr: 'Relier la zone de service à la cuisine ou à un couloir de service et prévoir une sortie extérieure.',
              it: 'Collegare l’area di servizio alla cucina o a un corridoio di servizio e prevedere un’uscita esterna.',
              pl: 'Połączyć strefę obsługi z kuchnią lub korytarzem obsługowym i zapewnić wyjście na zewnątrz.',
            }),
          });
        }
        case 'banhoSuiteCirc': {
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, ...outros],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} é o banheiro da suíte e abre direto para ${nomeLista(outros)}: quem passa na circulação acessa e vê o banheiro da suíte.`,
              en: `${nomeDe(principal)} is the suite bathroom and opens directly onto ${nomeLista(outros)}: people in the circulation can access and see the suite bathroom.`,
              es: `${nomeDe(principal)} es el baño de la suite y abre directamente hacia ${nomeLista(outros)}: quien pasa por la circulación accede y ve el baño de la suite.`,
              de: `${nomeDe(principal)} ist das Suitebad und öffnet direkt zur ${nomeLista(outros)}: Wer die Erschließung passiert, betritt und sieht das Suitebad.`,
              fr: `${nomeDe(principal)} est la salle de bain de la suite et ouvre directement sur ${nomeLista(outros)} : les personnes dans la circulation accèdent et voient la salle de bain de la suite.`,
              it: `${nomeDe(principal)} è il bagno della suite e apre direttamente su ${nomeLista(outros)}: chi passa nella circolazione accede e vede il bagno della suite.`,
              pl: `${nomeDe(principal)} jest łazienką sypialni i otwiera się bezpośrednio na ${nomeLista(outros)}: osoby przechodzące korytarzem mają dostęp i widzą łazienkę.`,
            }),
            sugestao: escolher(lang, {
              pt: 'Fechar a ligação do banheiro com a circulação e dar acesso apenas pelo quarto ou pelo closet da suíte.',
              en: 'Close the bathroom opening to the circulation and give access only from the bedroom or the suite closet.',
              es: 'Cerrar la conexión del baño con la circulación y dar acceso solo desde el dormitorio o el vestidor de la suite.',
              de: 'Die Öffnung des Bades zur Erschließung schließen und Zugang nur vom Schlafraum oder Ankleideraum der Suite geben.',
              fr: 'Fermer l’ouverture de la salle de bain sur la circulation et donner accès uniquement depuis la chambre ou le dressing de la suite.',
              it: 'Chiudere l’apertura del bagno sulla circolazione e dare accesso solo dalla camera o dalla cabina armadio della suite.',
              pl: 'Zamknąć otwarcie łazienki na komunikację i zapewnić dostęp tylko z sypialni lub garderoby.',
            }),
          });
        }
        case 'ligacaoProibida': {
          const primeiroOutro = outros[0];
          const outro = primeiroOutro ? ambienteDe(primeiroOutro) : undefined;
          if (!outro) return null;
          return problema(PASSAGEM_INDEVIDA, pavimentoDe(ctx, principal), {
            ambienteIds: [principal.id, outro.id],
            mensagem: escolher(lang, {
              pt: `${nomeDe(principal)} e ${nomeDe(outro)} não podem ter ligação direta (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              en: `${nomeDe(principal)} and ${nomeDe(outro)} cannot be directly connected (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              es: `${nomeDe(principal)} y ${nomeDe(outro)} no pueden tener conexión directa (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              de: `${nomeDe(principal)} und ${nomeDe(outro)} dürfen nicht direkt verbunden sein (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              fr: `${nomeDe(principal)} et ${nomeDe(outro)} ne peuvent pas être reliés directement (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              it: `${nomeDe(principal)} e ${nomeDe(outro)} non possono essere collegati direttamente (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
              pl: `${nomeDe(principal)} i ${nomeDe(outro)} nie mogą być bezpośrednio połączone (${rotuloUsoLang(lang, principal.uso)} ↔ ${rotuloUsoLang(lang, outro.uso)}).`,
            }),
            sugestao: escolher(lang, {
              pt: 'Separar os ambientes e ligar cada um pelo acesso permitido: quarto pela circulação, closet e banho de suíte pelo quarto, lavabo e serviço como terminais.',
              en: 'Separate the rooms and connect each through the allowed access: bedroom from circulation, suite closet and bathroom from the bedroom, powder room and service as terminals.',
              es: 'Separar los ambientes y conectar cada uno por el acceso permitido: dormitorio por la circulación, vestidor y baño de suite por el dormitorio, aseo y servicio como terminales.',
              de: 'Die Räume trennen und jeden über den zulässigen Zugang anbinden: Schlafraum an die Erschließung, Ankleideraum und Suitebad an den Schlafraum, WC und Wirtschaftsbereich als Endräume.',
              fr: 'Séparer les pièces et relier chacune par l’accès autorisé : chambre depuis la circulation, dressing et salle de bain de suite depuis la chambre, WC et service comme pièces terminales.',
              it: 'Separare gli ambienti e collegare ciascuno con l’accesso consentito: camera dalla circolazione, cabina armadio e bagno della suite dalla camera, WC e servizio come terminali.',
              pl: 'Rozdzielić pomieszczenia i połączyć każde dozwolonym dostępem: sypialnię z komunikacji, garderobę i łazienkę z sypialni, toaletę i strefę obsługi jako pomieszczenia końcowe.',
            }),
          });
        }
        default:
          return null;
      }
    };

    for (const v of violacoes) {
      const p = problemasPorTipo(v);
      if (p) out.push(p);
    }

    return out;
  },
};

export const REGRAS_FLUXO: Regra[] = [PASSAGEM_INDEVIDA];
