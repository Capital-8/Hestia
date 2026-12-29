/* eslint-disable max-lines -- tabela única de textos (7 idiomas) das regras construtivas do crítico. */
import type { Lang } from '../../i18n.ts';
import { NIVEL_CONSTRUTIVO, REGRAS_CONSTRUTIVAS_IDS, type RegraConstrutivaId } from '../construtivo/classificar.ts';
import type { ProblemaCritico, Regra } from '../tipos.ts';
import { problema } from './util.ts';

type PorIdioma = Record<Lang, string>;
interface TextoRegra {
  readonly titulo: string;
  readonly mensagem: PorIdioma;
  readonly sugestao: PorIdioma;
}

const TEXTOS: Readonly<Record<RegraConstrutivaId, TextoRegra>> = {
  'constr.piso_pegada': {
    titulo: 'Piso ou laje não cobre a pegada das paredes',
    mensagem: {
      pt: 'O piso/laje do pavimento não cobre toda a pegada das paredes: {evidencia}.',
      en: 'The floor/slab does not cover the full wall footprint: {evidencia}.',
      es: 'El piso/losa no cubre toda la huella de las paredes: {evidencia}.',
      de: 'Boden/Decke bedeckt nicht die gesamte Wandaufstandsfläche: {evidencia}.',
      fr: "Le sol/dalle ne couvre pas toute l'emprise des murs : {evidencia}.",
      it: "Il solaio/pavimento non copre l'intera impronta dei muri: {evidencia}.",
      pl: 'Strop/posadzka nie pokrywa całego obrysu ścian: {evidencia}.',
    },
    sugestao: {
      pt: 'Estender a laje/piso sob as paredes indicadas ou alinhar essas paredes ao contorno existente.',
      en: 'Extend the slab/floor under the listed walls or align those walls with the existing outline.',
      es: 'Ampliar el piso/losa bajo las paredes indicadas o alinear esas paredes con el contorno existente.',
      de: 'Boden/Decke unter den genannten Wänden verlängern oder diese Wände an den vorhandenen Umriss ausrichten.',
      fr: 'Étendre le sol/dalle sous les murs indiqués ou aligner ces murs sur le contour existant.',
      it: 'Estendere il solaio/pavimento sotto i muri indicati o allineare tali muri al contorno esistente.',
      pl: 'Rozszerz strop/posadzkę pod wskazane ściany lub wyrównaj te ściany do istniejącego obrysu.',
    },
  },
  'constr.parede_superior_vao': {
    titulo: 'Parede do pavimento superior sobre vão sem laje',
    mensagem: {
      pt: 'Há parede do pavimento superior sem laje de apoio sob a pegada: {evidencia}.',
      en: 'An upper-floor wall has no supporting slab under its footprint: {evidencia}.',
      es: 'Hay una pared del piso superior sin losa de apoyo bajo su huella: {evidencia}.',
      de: 'Eine Wand des oberen Geschosses hat keine tragende Decke unter ihrer Aufstandsfläche: {evidencia}.',
      fr: "Un mur de l'étage supérieur n'a pas de dalle d'appui sous son emprise : {evidencia}.",
      it: 'Un muro del piano superiore non ha una soletta di appoggio sotto la sua impronta: {evidencia}.',
      pl: 'Ściana górnej kondygnacji nie ma płyty nośnej pod swoim obrysem: {evidencia}.',
    },
    sugestao: {
      pt: 'Prolongar a laje do pavimento superior sob a parede ou mover a parede para dentro do contorno da laje.',
      en: 'Extend the upper-floor slab under the wall or move the wall inside the slab outline.',
      es: 'Ampliar la losa del piso superior bajo la pared o mover la pared dentro del contorno de la losa.',
      de: 'Die Decke des oberen Geschosses unter die Wand verlängern oder die Wand innerhalb des Deckenumrisses verschieben.',
      fr: "Étendre la dalle de l'étage supérieur sous le mur ou déplacer le mur à l'intérieur du contour de la dalle.",
      it: "Estendere la soletta del piano superiore sotto il muro o spostare il muro all'interno del contorno della soletta.",
      pl: 'Rozszerz płytę górnej kondygnacji pod ścianę lub przesuń ścianę do wnętrza obrysu płyty.',
    },
  },
  'constr.parede_apoio': {
    titulo: 'Parede sem apoio na base',
    mensagem: {
      pt: 'A base da parede não está inteiramente apoiada em laje/piso: {evidencia}.',
      en: 'The wall base is not fully supported by a slab/floor: {evidencia}.',
      es: 'La base de la pared no está totalmente apoyada en losa/piso: {evidencia}.',
      de: 'Der Wandfuß liegt nicht vollständig auf Decke/Boden auf: {evidencia}.',
      fr: "La base du mur n'est pas entièrement appuyée sur une dalle/sol : {evidencia}.",
      it: 'La base del muro non è interamente appoggiata su soletta/pavimento: {evidencia}.',
      pl: 'Podstawa ściany nie jest w pełni oparta na stropie/posadzce: {evidencia}.',
    },
    sugestao: {
      pt: 'Apoiar a parede sobre laje/piso ou mover a parede para dentro do contorno apoiado.',
      en: 'Support the wall on a slab/floor or move the wall inside the supported outline.',
      es: 'Apoyar la pared sobre losa/piso o mover la pared dentro del contorno apoyado.',
      de: 'Die Wand auf Decke/Boden abstützen oder die Wand innerhalb des gestützten Umrisses verschieben.',
      fr: 'Appuyer le mur sur une dalle/sol ou déplacer le mur à l’intérieur du contour appuyé.',
      it: 'Appoggiare il muro su soletta/pavimento o spostare il muro all’interno del contorno appoggiato.',
      pl: 'Oprzyj ścianę na stropie/posadzce lub przesuń ścianę do wnętrza podpartego obrysu.',
    },
  },
  'constr.apoio_componentes': {
    titulo: 'Elemento flutuando sem apoio real',
    mensagem: {
      pt: 'Há elemento sem apoio real (brise, escada, componente ou peça): {evidencia}.',
      en: 'An element has no real support (brise, stair, component or piece): {evidencia}.',
      es: 'Hay un elemento sin apoyo real (brise, escalera, componente o pieza): {evidencia}.',
      de: 'Ein Element hat keine reale Abstützung (Sonnenschutz, Treppe, Komponente oder Teil): {evidencia}.',
      fr: "Un élément n'a pas d'appui réel (brise, escalier, composant ou pièce) : {evidencia}.",
      it: 'Un elemento non ha un appoggio reale (brise, scala, componente o pezzo): {evidencia}.',
      pl: 'Element nie ma rzeczywistego podparcia (żaluzja, schody, komponent lub część): {evidencia}.',
    },
    sugestao: {
      pt: 'Levar o elemento para sobre uma laje/piso, encostá-lo na parede ou no forro correspondente.',
      en: 'Move the element onto a slab/floor, or attach it to the matching wall or ceiling.',
      es: 'Llevar el elemento sobre una losa/piso o apoyarlo en la pared o el forro correspondiente.',
      de: 'Das Element auf Decke/Boden setzen oder an die passende Wand bzw. Decke anfügen.',
      fr: 'Placer l’élément sur une dalle/sol ou l’accrocher au mur ou au plafond correspondant.',
      it: 'Portare l’elemento su una soletta/pavimento o fissarlo al muro o al controsoffitto corrispondente.',
      pl: 'Umieść element na stropie/posadzce lub zamocuj go do odpowiedniej ściany albo sufitu.',
    },
  },
  'constr.guarda_corpo': {
    titulo: 'Guarda-corpo solto',
    mensagem: {
      pt: 'O guarda-corpo tem base ou ponta solta, sem apoio em placa, parede ou outro guarda-corpo: {evidencia}.',
      en: 'The guardrail has a loose base or end, without support on a slab, wall or another guardrail: {evidencia}.',
      es: 'La barandilla tiene base o extremo suelto, sin apoyo en losa, pared u otra barandilla: {evidencia}.',
      de: 'Das Geländer hat einen losen Fuß oder ein loses Ende ohne Auflage auf Decke, Wand oder einem anderen Geländer: {evidencia}.',
      fr: "Le garde-corps a une base ou une extrémité libre, sans appui sur une dalle, un mur ou un autre garde-corps : {evidencia}.",
      it: 'Il parapetto ha base o estremità libera, senza appoggio su soletta, muro o altro parapetto: {evidencia}.',
      pl: 'Balustrada ma luźną podstawę lub wolny koniec, bez oparcia na stropie, ścianie lub innej balustradzie: {evidencia}.',
    },
    sugestao: {
      pt: 'Prolongar ou reposicionar o guarda-corpo até a placa na cota e até a parede/outro guarda-corpo nas pontas abertas.',
      en: 'Extend or reposition the guardrail onto the slab at its level and up to the wall or another guardrail at open ends.',
      es: 'Prolongar o repositionar la barandilla hasta la losa en su cota y hasta la pared u otra barandilla en los extremos abiertos.',
      de: 'Das Geländer bis zur Decke in seiner Höhe und an offenen Enden bis zur Wand oder einem anderen Geländer verlängern oder versetzen.',
      fr: 'Prolonger ou repositionner le garde-corps jusqu’à la dalle à sa cote et jusqu’au mur ou à un autre garde-corps aux extrémités ouvertes.',
      it: 'Estendere o riposizionare il parapetto fino alla soletta alla sua quota e fino al muro o a un altro parapetto alle estremità aperte.',
      pl: 'Przedłuż lub przesuń balustradę do stropu na jej poziomie oraz do ściany lub innej balustrady na otwartych końcach.',
    },
  },
  'constr.abertura_colisao': {
    titulo: 'Abertura colidindo',
    mensagem: {
      pt: 'Há abertura colidindo com outra abertura, ponta de parede, parede em T, pilar ou topo de parede: {evidencia}.',
      en: 'An opening collides with another opening, a wall end, a T-wall, a column or the wall top: {evidencia}.',
      es: 'Hay una abertura que colisiona con otra abertura, extremo de pared, pared en T, pilar o tope de pared: {evidencia}.',
      de: 'Eine Öffnung kollidiert mit einer anderen Öffnung, einem Wandende, einer T-Wand, einer Stütze oder der Wandoberkante: {evidencia}.',
      fr: "Une ouverture entre en collision avec une autre ouverture, un bout de mur, un mur en T, un poteau ou le sommet du mur : {evidencia}.",
      it: 'Un’apertura va in collisione con un’altra apertura, un’estremità di muro, un muro a T, un pilastro o la sommità del muro: {evidencia}.',
      pl: 'Otwór koliduje z innym otworem, końcem ściany, ścianą w T, słupem lub górną krawędzią ściany: {evidencia}.',
    },
    sugestao: {
      pt: 'Mover ou redimensionar a abertura para um trecho livre da parede, respeitando as folgas das pontas, paredes e pilares.',
      en: 'Move or resize the opening to a free stretch of the wall, respecting clearances from ends, walls and columns.',
      es: 'Mover o redimensionar la abertura hacia un tramo libre de la pared, respetando las holguras de extremos, paredes y pilares.',
      de: 'Die Öffnung in einen freien Wandabschnitt verschieben oder anpassen und dabei Abstände zu Enden, Wänden und Stützen einhalten.',
      fr: 'Déplacer ou redimensionner l’ouverture vers une portion libre du mur, en respectant les dégagements aux extrémités, murs et poteaux.',
      it: 'Spostare o ridimensionare l’apertura in un tratto libero del muro, rispettando le distanze da estremità, muri e pilastri.',
      pl: 'Przesuń lub zmień wymiary otworu na wolny odcinek ściany, zachowując odstępy od końców, ścian i słupów.',
    },
  },
  'constr.porta_externa': {
    titulo: 'Porta externa abrindo para dentro',
    mensagem: {
      pt: 'Há porta externa de giro abrindo para o interior: {evidencia}.',
      en: 'An exterior hinged door opens inward: {evidencia}.',
      es: 'Hay una puerta exterior batiente que abre hacia el interior: {evidencia}.',
      de: 'Eine äußere Drehtür öffnet nach innen: {evidencia}.',
      fr: "Une porte extérieure battante s'ouvre vers l'intérieur : {evidencia}.",
      it: 'Una porta esterna a battente si apre verso l’interno: {evidencia}.',
      pl: 'Drzwi zewnętrzne skrzydłowe otwierają się do wnętrza: {evidencia}.',
    },
    sugestao: {
      pt: 'Inverter o sentido de abertura da porta externa para que a folha gire para fora.',
      en: 'Reverse the exterior door swing so the leaf opens outward.',
      es: 'Invertir el sentido de apertura de la puerta exterior para que la hoja gire hacia fuera.',
      de: 'Die Öffnungsrichtung der Außentür umkehren, sodass das Blatt nach außen schwenkt.',
      fr: 'Inverser le sens d’ouverture de la porte extérieure pour que le vantail s’ouvre vers l’extérieur.',
      it: 'Invertire il senso di apertura della porta esterna affinché l’anta ruoti verso l’esterno.',
      pl: 'Odwróć kierunek otwierania drzwi zewnętrznych, aby skrzydło otwierało się na zewnątrz.',
    },
  },
  'constr.cobertura': {
    titulo: 'Cobertura não cobre o pavimento superior',
    mensagem: {
      pt: 'A cobertura não cobre toda a pegada do pavimento superior: {evidencia}.',
      en: 'The roof does not cover the full upper-floor footprint: {evidencia}.',
      es: 'La cubierta no cubre toda la huella del piso superior: {evidencia}.',
      de: 'Das Dach bedeckt nicht die gesamte Aufstandsfläche des oberen Geschosses: {evidencia}.',
      fr: "La couverture ne couvre pas toute l'emprise de l'étage supérieur : {evidencia}.",
      it: 'La copertura non copre l’intera impronta del piano superiore: {evidencia}.',
      pl: 'Zadaszenie nie pokrywa całego obrysu górnej kondygnacji: {evidencia}.',
    },
    sugestao: {
      pt: 'Ampliar a laje de cobertura ou o telhado para cobrir todas as paredes do último pavimento.',
      en: 'Extend the roof slab or roof to cover all walls of the top floor.',
      es: 'Ampliar la losa de cubierta o el tejado para cubrir todas las paredes del último piso.',
      de: 'Die Dachdecke oder das Dach erweitern, um alle Wände des obersten Geschosses zu bedecken.',
      fr: 'Agrandir la dalle de toiture ou la toiture pour couvrir tous les murs du dernier étage.',
      it: 'Ampliare la soletta di copertura o il tetto per coprire tutti i muri dell’ultimo piano.',
      pl: 'Powiększ płytę dachową lub dach, aby przykryć wszystkie ściany najwyższej kondygnacji.',
    },
  },
  'constr.escada_ligacao': {
    titulo: 'Escada não liga os pavimentos',
    mensagem: {
      pt: 'A escada não liga corretamente os dois pavimentos: {evidencia}.',
      en: 'The stair does not correctly connect the two floors: {evidencia}.',
      es: 'La escalera no conecta correctamente los dos pisos: {evidencia}.',
      de: 'Die Treppe verbindet die beiden Geschosse nicht korrekt: {evidencia}.',
      fr: "L'escalier ne relie pas correctement les deux niveaux : {evidencia}.",
      it: 'La scala non collega correttamente i due piani: {evidencia}.',
      pl: 'Schody nie łączą prawidłowo obu kondygnacji: {evidencia}.',
    },
    sugestao: {
      pt: 'Posicionar a escada entre os níveis com topo acima da base e um único lance por ligação.',
      en: 'Place the stair between the levels with the top above the base and a single flight per connection.',
      es: 'Situar la escalera entre los niveles con la llegada por encima de la base y un solo tramo por conexión.',
      de: 'Die Treppe zwischen den Geschossen anordnen, mit dem oberen Ende über der Basis und nur einem Lauf je Verbindung.',
      fr: 'Placer l’escalier entre les niveaux avec l’arrivée au-dessus de la base et une seule volée par liaison.',
      it: 'Posizionare la scala tra i livelli con l’arrivo sopra la base e una sola rampa per collegamento.',
      pl: 'Umieść schody między poziomami z górnym końcem powyżej podstawy i jednym biegiem na połączenie.',
    },
  },
  'constr.escada_furo': {
    titulo: 'Laje sem furo sobre a escada',
    mensagem: {
      pt: 'A laje de chegada não tem furo suficiente sobre a escada: {evidencia}.',
      en: 'The landing slab does not have a sufficient opening over the stair: {evidencia}.',
      es: 'La losa de llegada no tiene un hueco suficiente sobre la escalera: {evidencia}.',
      de: 'Die Ankunftsdecke hat keine ausreichende Öffnung über der Treppe: {evidencia}.',
      fr: "La dalle d'arrivée n'a pas une ouverture suffisante au-dessus de l'escalier : {evidencia}.",
      it: 'La soletta di arrivo non ha un’apertura sufficiente sopra la scala: {evidencia}.',
      pl: 'Płyta przylądowa nie ma wystarczającego otworu nad schodami: {evidencia}.',
    },
    sugestao: {
      pt: 'Recortar o furo da laje acompanhando a projeção do lance até a chegada.',
      en: 'Cut the slab opening following the stair projection up to the arrival.',
      es: 'Recortar el hueco de la losa siguiendo la proyección del tramo hasta la llegada.',
      de: 'Die Deckenöffnung entlang der Laufprojektion bis zur Ankunft ausschneiden.',
      fr: 'Découper l’ouverture de la dalle en suivant la projection de la volée jusqu’à l’arrivée.',
      it: 'Ritagliare l’apertura della soletta seguendo la proiezione della rampa fino all’arrivo.',
      pl: 'Wytnij otwór w płycie zgodnie z rzutem biegu aż do miejsca przylądowania.',
    },
  },
  'constr.escada_chegada': {
    titulo: 'Chegada da escada não rente ao furo',
    mensagem: {
      pt: 'O último espelho não fica rente à borda do furo da laje: {evidencia}.',
      en: 'The last riser is not flush with the edge of the slab opening: {evidencia}.',
      es: 'El último peldaño no queda al ras del borde del hueco de la losa: {evidencia}.',
      de: 'Die letzte Stufe liegt nicht bündig zur Kante der Deckenöffnung: {evidencia}.',
      fr: "La dernière marche n'est pas au ras du bord de l'ouverture de la dalle : {evidencia}.",
      it: 'L’ultimo gradino non è a filo con il bordo dell’apertura della soletta: {evidencia}.',
      pl: 'Ostatni stopień nie jest równo z krawędzią otworu w płycie: {evidencia}.',
    },
    sugestao: {
      pt: 'Ajustar o último degrau ou a borda do furo para que a chegada fique alinhada.',
      en: 'Adjust the last tread or the opening edge so the arrival is aligned.',
      es: 'Ajustar la última huella o el borde del hueco para alinear la llegada.',
      de: 'Die letzte Stufe oder die Öffnungskante anpassen, damit die Ankunft bündig ist.',
      fr: 'Ajuster la dernière marche ou le bord de l’ouverture pour aligner l’arrivée.',
      it: 'Regolare l’ultima pedata o il bordo dell’apertura affinché l’arrivo sia allineato.',
      pl: 'Dostosuj ostatni stopień lub krawędź otworu, aby przylądowanie było wyrównane.',
    },
  },
  'constr.guarda_escada': {
    titulo: 'Escada sem guarda-corpo',
    mensagem: {
      pt: 'A escada não tem guarda-corpo no lado aberto: {evidencia}.',
      en: 'The stair has no guardrail on its open side: {evidencia}.',
      es: 'La escalera no tiene barandilla en el lado abierto: {evidencia}.',
      de: 'Die Treppe hat auf der offenen Seite kein Geländer: {evidencia}.',
      fr: "L'escalier n'a pas de garde-corps du côté ouvert : {evidencia}.",
      it: 'La scala non ha un parapetto sul lato aperto: {evidencia}.',
      pl: 'Schody nie mają balustrady po otwartej stronie: {evidencia}.',
    },
    sugestao: {
      pt: 'Criar guarda-corpo hospedado na escada ou na borda do furo do pavimento de topo.',
      en: 'Create a guardrail hosted on the stair or along the edge of the upper-floor opening.',
      es: 'Crear una barandilla alojada en la escalera o en el borde del hueco del piso superior.',
      de: 'Ein Geländer an der Treppe oder entlang der Öffnungskante des oberen Geschosses anlegen.',
      fr: 'Créer un garde-corps hébergé sur l’escalier ou sur le bord de l’ouverture de l’étage supérieur.',
      it: 'Creare un parapetto ospitato sulla scala o sul bordo dell’apertura del piano superiore.',
      pl: 'Utwórz balustradę osadzoną na schodach lub wzdłuż krawędzi otworu górnej kondygnacji.',
    },
  },
  'constr.sacada': {
    titulo: 'Sacada ou varanda sem guarda-corpo ou acesso',
    mensagem: {
      pt: 'A sacada/varanda em balanço não atende guarda-corpo e porta de acesso: {evidencia}.',
      en: 'The cantilevered balcony/veranda lacks a guardrail or access door: {evidencia}.',
      es: 'El balcón/terraza en voladizo no cumple con barandilla y puerta de acceso: {evidencia}.',
      de: 'Der auskragende Balkon/die Veranda hat kein Geländer oder keine Zugangstür: {evidencia}.',
      fr: "Le balcon/la véranda en porte-à-faux n'a pas de garde-corps ou de porte d'accès : {evidencia}.",
      it: 'Il balcone/la veranda a sbalzo non ha parapetto o porta d’accesso: {evidencia}.',
      pl: 'Balkon/weranda wspornikowa nie ma balustrady lub drzwi dostępu: {evidencia}.',
    },
    sugestao: {
      pt: 'Incluir guarda-corpo na borda da laje e porta de acesso a partir de um ambiente do pavimento.',
      en: 'Add a guardrail along the slab edge and an access door from a room on that floor.',
      es: 'Incluir barandilla en el borde de la losa y puerta de acceso desde un ambiente del piso.',
      de: 'Ein Geländer entlang der Deckenkante und eine Zugangstür von einem Raum des Geschosses ergänzen.',
      fr: 'Ajouter un garde-corps sur le bord de la dalle et une porte d’accès depuis une pièce de l’étage.',
      it: 'Aggiungere un parapetto sul bordo della soletta e una porta d’accesso da un ambiente del piano.',
      pl: 'Dodaj balustradę na krawędzi płyty i drzwi dostępu z pomieszczenia na tym poziomie.',
    },
  },
  'constr.verga_alinhamento': {
    titulo: 'Vergas fora do alinhamento',
    mensagem: {
      pt: 'Há verga de porta ou janela fora do alinhamento comum do pavimento: {evidencia}.',
      en: 'A door or window head is outside the common alignment of the floor: {evidencia}.',
      es: 'Hay un dintel de puerta o ventana fuera de la alineación común del piso: {evidencia}.',
      de: 'Ein Tür- oder Fenstersturz liegt außerhalb der gemeinsamen Ausrichtung des Geschosses: {evidencia}.',
      fr: "Un linteau de porte ou de fenêtre est hors de l'alignement commun de l'étage : {evidencia}.",
      it: 'Un architrave di porta o finestra è fuori dall’allineamento comune del piano: {evidencia}.',
      pl: 'Nadproże drzwi lub okna jest poza wspólnym wyrównaniem kondygnacji: {evidencia}.',
    },
    sugestao: {
      pt: 'Ajustar altura ou peitoril da abertura para alinhar o topo das vergas.',
      en: 'Adjust the opening height or sill so the head tops align.',
      es: 'Ajustar la altura o el antepecho de la abertura para alinear la parte superior de los dinteles.',
      de: 'Höhe oder Brüstung der Öffnung anpassen, damit die Sturzoberkanten ausgerichtet sind.',
      fr: 'Ajuster la hauteur ou l’allège de l’ouverture pour aligner le dessus des linteaux.',
      it: 'Regolare l’altezza o la soglia dell’apertura per allineare la sommità degli architravi.',
      pl: 'Dostosuj wysokość lub parapet otworu, aby wyrównać wierzch nadproży.',
    },
  },
  'constr.porta_dobradica': {
    titulo: 'Dobradiça de porta longe da parede adjacente',
    mensagem: {
      pt: 'Há porta de giro com dobradiça longe da parede perpendicular: {evidencia}.',
      en: 'A hinged door has its hinge far from the perpendicular wall: {evidencia}.',
      es: 'Hay una puerta batiente con bisagra lejos de la pared perpendicular: {evidencia}.',
      de: 'Eine Drehtür hat ihr Scharnier weit von der senkrechten Wand entfernt: {evidencia}.',
      fr: "Une porte battante a sa charnière loin du mur perpendiculaire : {evidencia}.",
      it: 'Una porta a battente ha la cerniera lontana dal muro perpendicolare: {evidencia}.',
      pl: 'Drzwi skrzydłowe mają zawias daleko od prostopadłej ściany: {evidencia}.',
    },
    sugestao: {
      pt: 'Inverter a dobradiça ou deslocar a porta para que a folha aberta encoste na parede adjacente.',
      en: 'Reverse the hinge or move the door so the open leaf rests against the adjacent wall.',
      es: 'Invertir la bisagra o desplazar la puerta para que la hoja abierta quede junto a la pared adyacente.',
      de: 'Das Scharnier umkehren oder die Tür verschieben, damit das offene Blatt an der angrenzenden Wand anliegt.',
      fr: 'Inverser la charnière ou déplacer la porte pour que le vantail ouvert s’appuie contre le mur adjacent.',
      it: 'Invertire la cerniera o spostare la porta affinché l’anta aperta si appoggi al muro adiacente.',
      pl: 'Odwróć zawias lub przesuń drzwi, aby otwarte skrzydło opierało się o sąsiednią ścianę.',
    },
  },
  'constr.ambiente_resolve': {
    titulo: 'Ambiente não resolve (circuito aberto)',
    mensagem: {
      pt: 'Há ambiente cujo contorno não fecha: {evidencia}.',
      en: 'A room outline does not close: {evidencia}.',
      es: 'Hay un ambiente cuyo contorno no cierra: {evidencia}.',
      de: 'Ein Raumumriss schließt nicht: {evidencia}.',
      fr: 'Un contour de pièce ne se ferme pas : {evidencia}.',
      it: 'Il contorno di un ambiente non si chiude: {evidencia}.',
      pl: 'Obrys pomieszczenia się nie zamyka: {evidencia}.',
    },
    sugestao: {
      pt: 'Fechar as paredes ao redor do ambiente ou corrigir encontros e sobreposições.',
      en: 'Close the walls around the room or fix joints and overlaps.',
      es: 'Cerrar las paredes alrededor del ambiente o corregir encuentros y solapamientos.',
      de: 'Die Wände um den Raum schließen oder Anschlüsse und Überlappungen korrigieren.',
      fr: 'Fermer les murs autour de la pièce ou corriger les jonctions et les chevauchements.',
      it: 'Chiudere i muri attorno all’ambiente o correggere giunzioni e sovrapposizioni.',
      pl: 'Zamknij ściany wokół pomieszczenia lub popraw połączenia i nakładania.',
    },
  },
  'constr.ambiente_acesso': {
    titulo: 'Ambiente sem porta ou passagem',
    mensagem: {
      pt: 'Há ambiente sem porta, vão ou separação aberta: {evidencia}.',
      en: 'A room has no door, opening or open separator: {evidencia}.',
      es: 'Hay un ambiente sin puerta, hueco o separación abierta: {evidencia}.',
      de: 'Ein Raum hat keine Tür, Öffnung oder offene Trennung: {evidencia}.',
      fr: "Une pièce n'a pas de porte, d'ouverture ou de séparation ouverte : {evidencia}.",
      it: 'Un ambiente non ha porta, apertura o separazione aperta: {evidencia}.',
      pl: 'Pomieszczenie nie ma drzwi, otworu ani otwartego podziału: {evidencia}.',
    },
    sugestao: {
      pt: 'Adicionar porta, vão ou separação aberta ligando o ambiente à circulação ou aos vizinhos.',
      en: 'Add a door, opening or open separator linking the room to circulation or neighbours.',
      es: 'Añadir una puerta, hueco o separación abierta que ligue el ambiente con la circulación o los vecinos.',
      de: 'Eine Tür, Öffnung oder offene Trennung hinzufügen, die den Raum mit Circulation oder Nachbarn verbindet.',
      fr: 'Ajouter une porte, une ouverture ou une séparation ouverte reliant la pièce à la circulation ou aux voisins.',
      it: 'Aggiungere una porta, un’apertura o una separazione aperta che colleghi l’ambiente alla distribuzione o ai vicini.',
      pl: 'Dodaj drzwi, otwór lub otwarty podział łączący pomieszczenie z komunikacją lub sąsiadami.',
    },
  },
  'constr.ambiente_janela': {
    titulo: 'Ambiente de permanência sem janela',
    mensagem: {
      pt: 'Há quarto ou sala sem janela/porta envidraçada externa: {evidencia}.',
      en: 'A bedroom or living room has no exterior window/glazed door: {evidencia}.',
      es: 'Hay un dormitorio o sala sin ventana/puerta acristalada exterior: {evidencia}.',
      de: 'Ein Schlaf- oder Wohnraum hat kein außenliegendes Fenster/keine verglaste Tür: {evidencia}.',
      fr: "Une chambre ou un séjour n'a pas de fenêtre/porte vitrée extérieure : {evidencia}.",
      it: 'Una camera o un soggiorno non ha finestra/porta vetrata esterna: {evidencia}.',
      pl: 'Sypialnia lub pokój dzienny nie ma okna/szklanych drzwi zewnętrznych: {evidencia}.',
    },
    sugestao: {
      pt: 'Abrir janela ou porta envidraçada em parede externa do ambiente ou de ambiente integrado.',
      en: 'Add a window or glazed door on an exterior wall of the room or of an integrated room.',
      es: 'Abrir una ventana o puerta acristalada en una pared exterior del ambiente o de un ambiente integrado.',
      de: 'Ein Fenster oder eine verglaste Tür in einer Außenwand des Raums oder eines integrierten Raums öffnen.',
      fr: 'Ouvrir une fenêtre ou une porte vitrée sur un mur extérieur de la pièce ou d’une pièce intégrée.',
      it: 'Aprire una finestra o una porta vetrata su un muro esterno dell’ambiente o di un ambiente integrato.',
      pl: 'Otwórz okno lub szklane drzwi w ścianie zewnętrznej pomieszczenia albo pomieszczenia zintegrowanego.',
    },
  },
  'constr.pe_direito': {
    titulo: 'Pé-direito fora da faixa coerente',
    mensagem: {
      pt: 'O pé-direito do pavimento está fora da faixa coerente: {evidencia}.',
      en: 'The floor clear height is outside the coherent range: {evidencia}.',
      es: 'La altura libre del piso está fuera del rango coherente: {evidencia}.',
      de: 'Die lichte Raumhöhe des Geschosses liegt außerhalb des stimmigen Bereichs: {evidencia}.',
      fr: 'La hauteur libre de l’étage est hors de la plage cohérente : {evidencia}.',
      it: 'L’altezza libera del piano è fuori dall’intervallo coerente: {evidencia}.',
      pl: 'Wysokość użytkowa kondygnacji jest poza spójnym zakresem: {evidencia}.',
    },
    sugestao: {
      pt: 'Ajustar elevações, espessuras de laje ou alturas de parede para obter pé-direito coerente.',
      en: 'Adjust elevations, slab thicknesses or wall heights to obtain a coherent clear height.',
      es: 'Ajustar elevaciones, espesores de losa o alturas de pared para obtener una altura libre coherente.',
      de: 'Höhen, Deckendicken oder Wandhöhen anpassen, um eine stimmige lichte Höhe zu erhalten.',
      fr: 'Ajuster les altimétries, les épaisseurs de dalle ou les hauteurs de mur pour obtenir une hauteur libre cohérente.',
      it: 'Regolare quote, spessori di soletta o altezze dei muri per ottenere un’altezza libera coerente.',
      pl: 'Dostosuj rzędne, grubości płyt lub wysokości ścian, aby uzyskać spójną wysokość użytkową.',
    },
  },
  'constr.piscina': {
    titulo: 'Piscina ou spa fora do deck ou em conflito',
    mensagem: {
      pt: 'A piscina/spa está fora do deck, sobreposta ou com profundidade incoerente: {evidencia}.',
      en: 'The pool/spa is outside the deck, overlapping elements or has an incoherent depth: {evidencia}.',
      es: 'La piscina/spa está fuera de la plataforma, superpuesta o con profundidad incoherente: {evidencia}.',
      de: 'Pool/Whirlpool liegt außerhalb der Terrasse, überlappt Elemente oder hat eine unstimmige Tiefe: {evidencia}.',
      fr: 'La piscine/le spa est hors du deck, chevauche des éléments ou a une profondeur incohérente : {evidencia}.',
      it: 'La piscina/lo spa è fuori dalla piattaforma, si sovrappone o ha una profondità incoerente: {evidencia}.',
      pl: 'Basen/spa jest poza pokładem, nakłada się na elementy lub ma niespójną głębokość: {evidencia}.',
    },
    sugestao: {
      pt: 'Mover ou redimensionar a piscina/spa para dentro do deck, sem conflito e com internos mais rasos que o fundo.',
      en: 'Move or resize the pool/spa inside the deck, without overlaps and with inner parts shallower than the bottom.',
      es: 'Mover o redimensionar la piscina/spa dentro de la plataforma, sin conflictos y con interiores menos profundos que el fondo.',
      de: 'Pool/Whirlpool innerhalb der Terrasse verschieben oder anpassen, ohne Überlappung und mit flacheren Innenteilen als der Boden.',
      fr: 'Déplacer ou redimensionner la piscine/le spa dans le deck, sans chevauchement et avec des parties internes moins profondes que le fond.',
      it: 'Spostare o ridimensionare la piscina/lo spa all’interno della piattaforma, senza sovrapposizioni e con interni meno profondi del fondo.',
      pl: 'Przesuń lub zmień wymiary basenu/spa wewnątrz pokładu, bez nakładania i z częściami płytszymi niż dno.',
    },
  },
  'constr.topo_parede': {
    titulo: 'Topo de parede sem encontro com laje',
    mensagem: {
      pt: 'O topo da parede não encosta na face de baixo da laje/cobertura: {evidencia}.',
      en: 'The wall top does not meet the underside of the slab/roof: {evidencia}.',
      es: 'La parte superior de la pared no toca la cara inferior de la losa/cubierta: {evidencia}.',
      de: 'Die Wandoberkante berührt nicht die Unterseite der Decke/Daches: {evidencia}.',
      fr: "Le sommet du mur ne touche pas la face inférieure de la dalle/toiture : {evidencia}.",
      it: 'La sommità del muro non tocca la faccia inferiore della soletta/copertura: {evidencia}.',
      pl: 'Wierzch ściany nie styka się z dolną powierzchnią płyty/zadaszenia: {evidencia}.',
    },
    sugestao: {
      pt: 'Prolongar ou encurtar a parede para encostar toda a pegada na face inferior da laje.',
      en: 'Lengthen or shorten the wall so its full footprint meets the slab underside.',
      es: 'Prolongar o acortar la pared para que toda la huella toque la cara inferior de la losa.',
      de: 'Die Wand verlängern oder kürzen, damit die gesamte Aufstandsfläche die Deckenunterseite berührt.',
      fr: 'Allonger ou raccourcir le mur pour que toute l’emprise touche la face inférieure de la dalle.',
      it: 'Allungare o accorciare il muro affinché l’intera impronta tocchi la faccia inferiore della soletta.',
      pl: 'Wydłuż lub skróć ścianę, aby cały jej obrys stykał się z dolną powierzchnią płyty.',
    },
  },
  'constr.modelo_valido': {
    titulo: 'Modelo com erros de validação',
    mensagem: {
      pt: 'A validação do modelo encontrou erros: {evidencia}.',
      en: 'Model validation found errors: {evidencia}.',
      es: 'La validación del modelo encontró errores: {evidencia}.',
      de: 'Die Modellprüfung hat Fehler gefunden: {evidencia}.',
      fr: 'La validation du modèle a trouvé des erreurs : {evidencia}.',
      it: 'La validazione del modello ha trovato errori: {evidencia}.',
      pl: 'Walidacja modelu wykryła błędy: {evidencia}.',
    },
    sugestao: {
      pt: 'Corrigir os elementos indicados pela validação do modelo e reavaliar.',
      en: 'Fix the elements indicated by model validation and re-evaluate.',
      es: 'Corregir los elementos indicados por la validación del modelo y volver a evaluar.',
      de: 'Die von der Modellprüfung genannten Elemente korrigieren und erneut bewerten.',
      fr: 'Corriger les éléments signalés par la validation du modèle et réévaluer.',
      it: 'Correggere gli elementi indicati dalla validazione del modello e rivalutare.',
      pl: 'Popraw elementy wskazane przez walidację modelu i oceń ponownie.',
    },
  },
  'constr.lajes_resolvem': {
    titulo: 'Lajes não resolvem',
    mensagem: {
      pt: 'As lajes não puderam ser resolvidas: {evidencia}.',
      en: 'The slabs could not be resolved: {evidencia}.',
      es: 'No se pudieron resolver las losas: {evidencia}.',
      de: 'Die Decken konnten nicht aufgelöst werden: {evidencia}.',
      fr: 'Les dalles n’ont pas pu être résolues : {evidencia}.',
      it: 'Non è stato possibile risolvere le solette: {evidencia}.',
      pl: 'Nie udało się rozwiązać płyt: {evidencia}.',
    },
    sugestao: {
      pt: 'Revisar contornos e furos das lajes para que resolvam sem erro.',
      en: 'Review slab outlines and openings so they resolve without error.',
      es: 'Revisar contornos y huecos de las losas para que se resuelvan sin error.',
      de: 'Umrisse und Öffnungen der Decken prüfen, damit sie fehlerfrei aufgelöst werden.',
      fr: 'Vérifier les contours et ouvertures des dalles pour qu’ils se résolvent sans erreur.',
      it: 'Rivedere contorni e aperture delle solette affinché si risolvano senza errore.',
      pl: 'Sprawdź obrysy i otwory płyt, aby rozwiązywały się bez błędu.',
    },
  },
  'constr.sem_construcao': {
    titulo: 'Projeto sem construção',
    mensagem: {
      pt: 'O projeto não tem construção para conferir: {evidencia}.',
      en: 'The project has no construction to check: {evidencia}.',
      es: 'El proyecto no tiene construcción que verificar: {evidencia}.',
      de: 'Das Projekt enthält kein Bauwerk zum Prüfen: {evidencia}.',
      fr: "Le projet n'a aucune construction à vérifier : {evidencia}.",
      it: 'Il progetto non ha costruzioni da verificare: {evidencia}.',
      pl: 'Projekt nie zawiera budowli do sprawdzenia: {evidencia}.',
    },
    sugestao: {
      pt: 'Criar as paredes, ambientes e lajes antes de avaliar o projeto.',
      en: 'Create walls, rooms and slabs before reviewing the project.',
      es: 'Crear las paredes, ambientes y losas antes de evaluar el proyecto.',
      de: 'Vor der Prüfung Wände, Räume und Decken anlegen.',
      fr: "Créer les murs, les pièces et les dalles avant d'évaluer le projet.",
      it: 'Creare muri, ambienti e solai prima di valutare il progetto.',
      pl: 'Przed oceną projektu utwórz ściany, pomieszczenia i stropy.',
    },
  },
};

const REGRAS_NO_TOPO = new Set<RegraConstrutivaId>([
  'constr.parede_superior_vao',
  'constr.cobertura',
  'constr.escada_ligacao',
  'constr.escada_furo',
  'constr.escada_chegada',
  'constr.topo_parede',
]);

function pavimentoDoAchado(
  planta: Parameters<Regra['verifica']>[0]['planta'],
  regraId: RegraConstrutivaId,
  pavimentoNome: string | undefined,
) {
  if (pavimentoNome) {
    const nome = planta.pavimentos.find((p) => p.nome === pavimentoNome);
    if (nome) return nome;
  }
  if (REGRAS_NO_TOPO.has(regraId) && planta.pavimentos.length > 0) return planta.pavimentos[planta.pavimentos.length - 1]!;
  return planta.pavimentos[0];
}

function regraConstrutiva(regraId: RegraConstrutivaId): Regra {
  const texto = TEXTOS[regraId];
  const nivelPadrao = NIVEL_CONSTRUTIVO[regraId];
  return {
    id: regraId,
    familia: 'construtivo',
    titulo: texto.titulo,
    nivelPadrao,
    aplica: (ctx) => ctx.planta.construtivo !== undefined,
    verifica(ctx): ProblemaCritico[] {
      const lang: Lang = ctx.lang ?? 'pt';
      const out: ProblemaCritico[] = [];
      for (const achado of ctx.planta.construtivo ?? []) {
        if (achado.regraId !== regraId) continue;
        const pav = pavimentoDoAchado(ctx.planta, regraId, achado.pavimentoNome);
        if (!pav) continue;
        const msg = texto.mensagem[lang].replaceAll('{evidencia}', achado.evidencia);
        const sug = texto.sugestao[lang];
        out.push(
          problema({ id: regraId, familia: 'construtivo', nivelPadrao }, pav, {
            nivel: nivelPadrao,
            elementoIds: achado.elementoIds ?? [],
            mensagem: msg,
            sugestao: sug,
          }),
        );
      }
      return out;
    },
  };
}

export const REGRAS_CONSTRUTIVO: Regra[] = REGRAS_CONSTRUTIVAS_IDS.map(regraConstrutiva);
