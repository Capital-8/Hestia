import type { Lang } from '../i18n.ts';

/** Textos da aba "Conferir na folha" (só dela), nos sete idiomas. Ordem: pt, en, es, de, fr, it, pl. */
const T = {
  sheet: ['Folha', 'Sheet', 'Lámina', 'Blatt', 'Feuille', 'Tavola', 'Arkusz'],
  check: ['Conferir agora', 'Check now', 'Verificar ahora', 'Jetzt prüfen', 'Vérifier', 'Verifica ora', 'Sprawdź teraz'],
  checking: ['Conferindo {n} de {total}…', 'Checking {n} of {total}…', 'Verificando {n} de {total}…', 'Prüfe {n} von {total}…', 'Vérification {n} sur {total}…', 'Verifica {n} di {total}…', 'Sprawdzanie {n} z {total}…'],
  ruler: ['Imprimir a régua de espessuras', 'Print the line weight ruler', 'Imprimir la regla de grosores', 'Strichstärken-Lineal drucken', 'Imprimer la règle des épaisseurs', 'Stampa il righello degli spessori', 'Drukuj wzornik grubości'],
  rulerTitle: ['Régua de espessuras', 'Line weight ruler', 'Regla de grosores', 'Strichstärken-Lineal', 'Règle des épaisseurs', 'Righello degli spessori', 'Wzornik grubości'],
  save: ['Salvar relatório', 'Save report', 'Guardar informe', 'Bericht speichern', 'Enregistrer le rapport', 'Salva rapporto', 'Zapisz raport'],
  heading: ['O que foi gravado nos arquivos, lido de volta', 'What was written to the files, read back', 'Lo que se grabó en los archivos, leído de vuelta', 'Was in den Dateien steht, zurückgelesen', 'Ce qui a été écrit dans les fichiers, relu', 'Cosa è stato scritto nei file, riletto', 'Co zapisano w plikach, odczytane z powrotem'],
  intro: [
    'O programa gera o PDF e o DXF desta folha, abre os dois e mede a espessura gravada em cada linha.',
    'The program creates the PDF and the DXF of this sheet, opens both and measures the width written for each line.',
    'El programa genera el PDF y el DXF de esta lámina, abre ambos y mide el grosor grabado en cada línea.',
    'Das Programm erzeugt PDF und DXF dieses Blatts, öffnet beide und misst die gespeicherte Stärke jeder Linie.',
    'Le programme crée le PDF et le DXF de cette feuille, les ouvre et mesure l’épaisseur écrite pour chaque ligne.',
    'Il programma genera il PDF e il DXF di questa tavola, li apre e misura lo spessore scritto in ogni linea.',
    'Program tworzy PDF i DXF tego arkusza, otwiera oba i mierzy grubość zapisaną dla każdej linii.',
  ],
  summary: ['{n} linhas conferidas, {d} diferentes.', '{n} lines checked, {d} different.', '{n} líneas verificadas, {d} diferentes.', '{n} Linien geprüft, {d} abweichend.', '{n} lignes vérifiées, {d} différentes.', '{n} linee verificate, {d} diverse.', 'Sprawdzone linie: {n}, różne: {d}.'],
  summaryRounded: ['{n} arredondadas pelo DXF.', '{n} rounded by DXF.', '{n} redondeadas por el DXF.', '{n} vom DXF gerundet.', '{n} arrondies par le DXF.', '{n} arrotondate dal DXF.', 'Zaokrąglone przez DXF: {n}.'],
  empty: ['Nenhuma linha da tabela aparece nesta folha.', 'No table line appears on this sheet.', 'Ninguna línea de la tabla aparece en esta lámina.', 'Auf diesem Blatt erscheint keine Linie der Tabelle.', 'Aucune ligne du tableau n’apparaît sur cette feuille.', 'Nessuna linea della tabella compare in questa tavola.', 'Na tym arkuszu nie ma żadnej linii z tabeli.'],
  preview: ['Prévia e folha de teste', 'Preview and test sheet', 'Vista previa y hoja de prueba', 'Vorschau und Testblatt', 'Aperçu et feuille d’essai', 'Anteprima e foglio di prova', 'Podgląd i arkusz testowy'],
  line: ['Linha', 'Line', 'Línea', 'Linie', 'Ligne', 'Linea', 'Linia'],
  defined: ['Definido', 'Set', 'Definido', 'Festgelegt', 'Défini', 'Definito', 'Ustawione'],
  result: ['Resultado', 'Result', 'Resultado', 'Ergebnis', 'Résultat', 'Risultato', 'Wynik'],
  same: ['✓ igual', '✓ same', '✓ igual', '✓ gleich', '✓ identique', '✓ uguale', '✓ zgodne'],
  different: ['diferente', 'different', 'diferente', 'abweichend', 'différent', 'diverso', 'różne'],
  absent: ['não aparece nesta folha', 'not on this sheet', 'no aparece en esta lámina', 'nicht auf diesem Blatt', 'absent de cette feuille', 'non compare in questa tavola', 'nie występuje na arkuszu'],
  rounded: [
    'DXF só aceita valores de uma lista: use {a} ou {b}',
    'DXF only accepts values from a list: use {a} or {b}',
    'DXF solo admite valores de una lista: use {a} o {b}',
    'DXF erlaubt nur Werte aus einer Liste: {a} oder {b} verwenden',
    'Le DXF n’accepte que des valeurs d’une liste : utilisez {a} ou {b}',
    'Il DXF accetta solo valori di un elenco: usa {a} o {b}',
    'DXF przyjmuje tylko wartości z listy: użyj {a} lub {b}',
  ],
  exception: ['exceção da vista', 'view override', 'excepción de la vista', 'Ansichtsüberschreibung', 'exception de la vue', 'eccezione della vista', 'wyjątek widoku'],
  absentRows: ['Linhas que não aparecem nesta folha ({n})', 'Lines not on this sheet ({n})', 'Líneas que no aparecen en esta lámina ({n})', 'Linien, die nicht auf diesem Blatt sind ({n})', 'Lignes absentes de cette feuille ({n})', 'Linee non presenti in questa tavola ({n})', 'Linie nieobecne na arkuszu ({n})'],
  noSheet: ['O projeto ainda não tem prancha.', 'The project has no sheet yet.', 'El proyecto aún no tiene láminas.', 'Das Projekt hat noch kein Blatt.', 'Le projet n’a pas encore de feuille.', 'Il progetto non ha ancora tavole.', 'Projekt nie ma jeszcze arkusza.'],
  checkPlan: ['Conferir a planta atual', 'Check the current plan', 'Verificar la planta actual', 'Aktuellen Grundriss prüfen', 'Vérifier le plan actuel', 'Verifica la pianta attuale', 'Sprawdź bieżący rzut'],
  noTable: [
    'Este projeto usa a tabela antiga de pesos. Grave um valor nas penas para poder conferir.',
    'This project uses the old weight table. Save a pen value to be able to check.',
    'Este proyecto usa la tabla antigua de pesos. Guarde un valor de pluma para poder verificar.',
    'Dieses Projekt nutzt die alte Stärkentabelle. Zum Prüfen zuerst einen Stiftwert speichern.',
    'Ce projet utilise l’ancienne table des épaisseurs. Enregistrez une valeur de plume pour vérifier.',
    'Questo progetto usa la vecchia tabella dei pesi. Salva un valore di penna per verificare.',
    'Projekt używa starej tabeli grubości. Zapisz wartość pióra, aby sprawdzić.',
  ],
  failed: ['Não foi possível conferir: {erro}', 'Could not check: {erro}', 'No se pudo verificar: {erro}', 'Prüfung nicht möglich: {erro}', 'Vérification impossible : {erro}', 'Impossibile verificare: {erro}', 'Nie można sprawdzić: {erro}'],
  'col.cut': ['contorno cortado', 'cut outline', 'contorno cortado', 'Schnittkontur', 'contour coupé', 'contorno sezionato', 'kontur przekroju'],
  'col.inner': ['linhas de dentro', 'inner lines', 'líneas interiores', 'Innenlinien', 'lignes intérieures', 'linee interne', 'linie wewnętrzne'],
  'col.view': ['em vista', 'in view', 'en vista', 'in Ansicht', 'en vue', 'in vista', 'w widoku'],
  'col.elev': ['em elevação', 'in elevation', 'en alzado', 'in der Ansicht von vorn', 'en élévation', 'in prospetto', 'w elewacji'],
  'col.major': ['curvas mestras', 'major contours', 'curvas maestras', 'Haupthöhenlinien', 'courbes maîtresses', 'curve direttrici', 'warstwice główne'],
  'col.minor': ['curvas intermediárias', 'minor contours', 'curvas intermedias', 'Zwischenhöhenlinien', 'courbes intercalaires', 'curve intermedie', 'warstwice pośrednie'],
  'fn.structure': ['Estrutura', 'Structure', 'Estructura', 'Tragschicht', 'Structure', 'Struttura', 'Konstrukcja'],
  'fn.substrate': ['Substrato', 'Substrate', 'Sustrato', 'Untergrund', 'Support', 'Sottofondo', 'Podłoże'],
  'fn.thermal': ['Isolamento', 'Insulation', 'Aislamiento', 'Dämmung', 'Isolant', 'Isolamento', 'Izolacja'],
  'fn.membrane': ['Membrana', 'Membrane', 'Membrana', 'Bahn', 'Membrane', 'Membrana', 'Membrana'],
  'fn.finish1': ['Acabamento 1', 'Finish 1', 'Acabado 1', 'Belag 1', 'Finition 1', 'Finitura 1', 'Wykończenie 1'],
  'fn.finish2': ['Acabamento 2', 'Finish 2', 'Acabado 2', 'Belag 2', 'Finition 2', 'Finitura 2', 'Wykończenie 2'],
  'row.dim': ['Cotas', 'Dimensions', 'Cotas', 'Bemaßungen', 'Cotes', 'Quote', 'Wymiary'],
  'row.hatch': ['Hachuras', 'Hatches', 'Tramas', 'Schraffuren', 'Hachures', 'Tratteggi', 'Kreskowania'],
  'row.axis': ['Eixos', 'Axes', 'Ejes', 'Achsen', 'Axes', 'Assi', 'Osie'],
  'row.projection': ['Projeção', 'Projection', 'Proyección', 'Projektion', 'Projection', 'Proiezione', 'Rzutowanie'],
  'row.hidden': ['Linhas escondidas', 'Hidden lines', 'Líneas ocultas', 'Verdeckte Linien', 'Lignes cachées', 'Linee nascoste', 'Linie ukryte'],
  'row.cutMark.ends': ['Marca de corte, pontas', 'Section mark, ends', 'Marca de corte, extremos', 'Schnittmarke, Enden', 'Repère de coupe, extrémités', 'Segno di sezione, estremi', 'Znak przekroju, końce'],
  'row.cutMark.mid': ['Marca de corte, meio', 'Section mark, middle', 'Marca de corte, centro', 'Schnittmarke, Mitte', 'Repère de coupe, milieu', 'Segno di sezione, centro', 'Znak przekroju, środek'],
  'row.mep.rede': ['Redes de instalações', 'Service networks', 'Redes de instalaciones', 'Leitungsnetze', 'Réseaux techniques', 'Reti impiantistiche', 'Sieci instalacyjne'],
  'row.det': ['Detalhamento', 'Detailing', 'Despiece', 'Bewehrungsplan', 'Ferraillage', 'Dettaglio', 'Detale'],
  'det.concreto': ['concreto', 'concrete', 'hormigón', 'Beton', 'béton', 'calcestruzzo', 'beton'],
  'det.barra': ['barras', 'bars', 'barras', 'Stäbe', 'barres', 'barre', 'pręty'],
  'det.arranque': ['arranques', 'starter bars', 'esperas', 'Anschlusseisen', 'aciers en attente', 'riprese', 'pręty startowe'],
  'det.estribo': ['estribos', 'stirrups', 'estribos', 'Bügel', 'cadres', 'staffe', 'strzemiona'],
  'det.forma': ['forma', 'formwork', 'encofrado', 'Schalung', 'coffrage', 'cassero', 'szalunek'],
  'det.cota': ['cotas', 'dimensions', 'cotas', 'Maße', 'cotes', 'quote', 'wymiary'],
  'det.tabela': ['tabela', 'table', 'tabla', 'Tabelle', 'tableau', 'tabella', 'tabela'],
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string]>;

const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

export type ChaveConferir = keyof typeof T;

export function texto(lang: Lang, chave: ChaveConferir, vars: Record<string, string | number> = {}): string {
  let s: string = T[chave][Math.max(0, IDIOMAS.indexOf(lang))]!;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}
