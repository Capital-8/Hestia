/** Textos da medição, nos idiomas da interface. Ficam aqui para saírem do pacote junto com ela. */
import { useI18n, type Lang } from '../../editor/i18n.ts';
import type { Etapa } from './medidor.ts';

export interface TextosMedicao {
  secao: string;
  opcao: string;
  dica: string;
  iniciar: string;
  parar: string;
  copiar: string;
  salvar: string;
  copiado: string;
  falhou: string;
  rodando: string;
  interrompido: string;
  semPrevia: string;
  semDados: string;
  painelQps: string;
  painelAtraso: string;
  painelPior: string;
  titulo: string;
  girar: string;
  andar: string;
  amostras: string;
  total: string;
  mediana: string;
  piorCaso: string;
  p95: string;
  totalExatas: string;
  qps: string;
  resolucao: string;
  qualidade: string;
  economia: string;
  escala: string;
  nota: string;
  etapa: Record<Etapa, string>;
}

const PT: TextosMedicao = {
  secao: 'Medição de atraso (teste)',
  opcao: 'Medir e mostrar o atraso na prévia',
  dica: 'Só existe no app de teste. O roteiro dura 20 s: orbita o que está na vista e depois anda para a frente e volta. Não mexa durante o roteiro.',
  iniciar: 'Iniciar roteiro',
  parar: 'Parar roteiro',
  copiar: 'Copiar resultado',
  salvar: 'Salvar em arquivo',
  copiado: 'Copiado.',
  falhou: 'Não foi possível.',
  rodando: 'Roteiro em andamento…',
  interrompido: 'Roteiro interrompido: houve interação ou a janela perdeu o foco.',
  semPrevia: 'A prévia precisa estar aberta e desenhando.',
  semDados: 'O roteiro terminou sem amostras.',
  painelQps: 'qps',
  painelAtraso: 'atraso',
  painelPior: 'pior',
  titulo: 'Atraso entre o comando e a imagem',
  girar: 'Girar a câmera',
  andar: 'Andar',
  amostras: 'amostras',
  total: 'total',
  mediana: 'mediana',
  piorCaso: 'pior',
  p95: '95 % abaixo de',
  totalExatas: 'total nos quadros com etapas',
  qps: 'quadros por segundo',
  resolucao: 'resolução da prévia',
  qualidade: 'qualidade',
  economia: 'nível de economia',
  escala: 'escala interna',
  nota: 'Fim da medida: o quadro do navegador seguinte ao desenho (não inclui o monitor). As medianas das etapas não somam a do total. Etapas só existem quando o quadro na tela é o da própria revisão; revisões cobertas por um quadro posterior entram só no total.',
  etapa: {
    envio: 'espera até o envio',
    transporte: 'fila e transporte, ida e volta (inclui esperar o quadro anterior)',
    espera: 'espera no motor',
    desenho: 'desenho na placa e leitura de volta',
    publica: 'codificação no motor',
    exibicao: 'desenho e exibição na interface',
  },
};

const EN: TextosMedicao = {
  secao: 'Latency measurement (test)',
  opcao: 'Measure and show latency on the preview',
  dica: 'Test app only. The 20 s script turns the camera, then walks. Do not touch anything while it runs.',
  iniciar: 'Start script',
  parar: 'Stop script',
  copiar: 'Copy result',
  salvar: 'Save to file',
  copiado: 'Copied.',
  falhou: 'Could not do it.',
  rodando: 'Script running…',
  interrompido: 'Script stopped: you interacted or the window lost focus.',
  semPrevia: 'The preview must be open and drawing.',
  semDados: 'The script ended without samples.',
  painelQps: 'fps',
  painelAtraso: 'latency',
  painelPior: 'worst',
  titulo: 'Latency from command to image',
  girar: 'Turning the camera',
  andar: 'Walking',
  amostras: 'samples',
  total: 'total',
  mediana: 'median',
  piorCaso: 'worst',
  p95: '95 % below',
  totalExatas: 'total on frames with stages',
  qps: 'frames per second',
  resolucao: 'preview resolution',
  qualidade: 'quality',
  economia: 'saving level',
  escala: 'internal scale',
  nota: 'Measured up to the browser frame after drawing (monitor not included). Stage medians do not add up to the total. Stages exist only when the frame shown is the revision’s own; revisions covered by a later frame count only in the total.',
  etapa: {
    envio: 'wait until sending',
    transporte: 'queue and transport, both ways (includes waiting for the previous frame)',
    espera: 'wait in the engine',
    desenho: 'GPU drawing and readback',
    publica: 'encoding in the engine',
    exibicao: 'drawing and display in the interface',
  },
};

const ES: TextosMedicao = {
  secao: 'Medición de retraso (prueba)',
  opcao: 'Medir y mostrar el retraso en la vista previa',
  dica: 'Solo en la app de prueba. El guion de 20 s gira la cámara y luego camina. No toque nada mientras corre.',
  iniciar: 'Iniciar guion',
  parar: 'Detener guion',
  copiar: 'Copiar resultado',
  salvar: 'Guardar en archivo',
  copiado: 'Copiado.',
  falhou: 'No fue posible.',
  rodando: 'Guion en curso…',
  interrompido: 'Guion detenido: hubo interacción o la ventana perdió el foco.',
  semPrevia: 'La vista previa debe estar abierta y dibujando.',
  semDados: 'El guion terminó sin muestras.',
  painelQps: 'fps',
  painelAtraso: 'retraso',
  painelPior: 'peor',
  titulo: 'Retraso entre la orden y la imagen',
  girar: 'Girar la cámara',
  andar: 'Caminar',
  amostras: 'muestras',
  total: 'total',
  mediana: 'mediana',
  piorCaso: 'peor',
  p95: '95 % por debajo de',
  totalExatas: 'total en cuadros con etapas',
  qps: 'cuadros por segundo',
  resolucao: 'resolución de la vista previa',
  qualidade: 'calidad',
  economia: 'nivel de ahorro',
  escala: 'escala interna',
  nota: 'Se mide hasta el cuadro del navegador tras dibujar (sin el monitor). Las medianas de las etapas no suman el total. Las etapas solo existen cuando el cuadro es el de la propia revisión; las cubiertas por uno posterior cuentan solo en el total.',
  etapa: {
    envio: 'espera hasta el envío',
    transporte: 'cola y transporte, ida y vuelta (incluye esperar el cuadro anterior)',
    espera: 'espera en el motor',
    desenho: 'dibujo en la GPU y lectura',
    publica: 'codificación en el motor',
    exibicao: 'dibujo y presentación en la interfaz',
  },
};

const DE: TextosMedicao = {
  secao: 'Verzögerungsmessung (Test)',
  opcao: 'Verzögerung messen und in der Vorschau zeigen',
  dica: 'Nur in der Test-App. Der 20-s-Ablauf dreht die Kamera und geht dann. Währenddessen nichts berühren.',
  iniciar: 'Ablauf starten',
  parar: 'Ablauf stoppen',
  copiar: 'Ergebnis kopieren',
  salvar: 'In Datei speichern',
  copiado: 'Kopiert.',
  falhou: 'Nicht möglich.',
  rodando: 'Ablauf läuft…',
  interrompido: 'Ablauf abgebrochen: Eingabe oder Fensterfokus verloren.',
  semPrevia: 'Die Vorschau muss offen sein und zeichnen.',
  semDados: 'Der Ablauf endete ohne Messwerte.',
  painelQps: 'BpS',
  painelAtraso: 'Verzögerung',
  painelPior: 'max.',
  titulo: 'Verzögerung vom Befehl zum Bild',
  girar: 'Kamera drehen',
  andar: 'Gehen',
  amostras: 'Messwerte',
  total: 'gesamt',
  mediana: 'Median',
  piorCaso: 'Maximum',
  p95: '95 % unter',
  totalExatas: 'gesamt bei Bildern mit Stufen',
  qps: 'Bilder pro Sekunde',
  resolucao: 'Vorschauauflösung',
  qualidade: 'Qualität',
  economia: 'Sparstufe',
  escala: 'interner Maßstab',
  nota: 'Gemessen bis zum Browserbild nach dem Zeichnen (ohne Monitor). Die Mediane der Stufen ergeben nicht die Summe. Stufen gibt es nur, wenn das Bild zur eigenen Revision gehört; von späteren Bildern abgedeckte zählen nur im Gesamtwert.',
  etapa: {
    envio: 'Warten bis zum Senden',
    transporte: 'Warteschlange und Übertragung, hin und zurück (mit Warten auf das vorige Bild)',
    espera: 'Warten in der Engine',
    desenho: 'GPU-Zeichnen und Zurücklesen',
    publica: 'Kodierung in der Engine',
    exibicao: 'Zeichnen und Anzeige in der Oberfläche',
  },
};

const FR: TextosMedicao = {
  secao: 'Mesure de latence (test)',
  opcao: 'Mesurer et afficher la latence sur l’aperçu',
  dica: 'Application de test uniquement. Le script de 20 s tourne la caméra puis marche. Ne touchez à rien pendant ce temps.',
  iniciar: 'Lancer le script',
  parar: 'Arrêter le script',
  copiar: 'Copier le résultat',
  salvar: 'Enregistrer dans un fichier',
  copiado: 'Copié.',
  falhou: 'Impossible.',
  rodando: 'Script en cours…',
  interrompido: 'Script arrêté : interaction ou fenêtre sans focus.',
  semPrevia: 'L’aperçu doit être ouvert et actif.',
  semDados: 'Le script s’est terminé sans mesures.',
  painelQps: 'ips',
  painelAtraso: 'latence',
  painelPior: 'pire',
  titulo: 'Latence entre la commande et l’image',
  girar: 'Tourner la caméra',
  andar: 'Marcher',
  amostras: 'mesures',
  total: 'total',
  mediana: 'médiane',
  piorCaso: 'pire',
  p95: '95 % sous',
  totalExatas: 'total des images avec étapes',
  qps: 'images par seconde',
  resolucao: 'résolution de l’aperçu',
  qualidade: 'qualité',
  economia: 'niveau d’économie',
  escala: 'échelle interne',
  nota: 'Mesuré jusqu’à l’image du navigateur après le dessin (écran non compris). Les médianes des étapes ne s’additionnent pas. Les étapes n’existent que si l’image est celle de la révision ; les révisions couvertes par une image suivante ne comptent qu’au total.',
  etapa: {
    envio: 'attente avant envoi',
    transporte: 'file et transport, aller-retour (attente de l’image précédente comprise)',
    espera: 'attente dans le moteur',
    desenho: 'dessin GPU et relecture',
    publica: 'encodage dans le moteur',
    exibicao: 'dessin et affichage dans l’interface',
  },
};

const IT: TextosMedicao = {
  secao: 'Misura del ritardo (test)',
  opcao: 'Misura e mostra il ritardo nell’anteprima',
  dica: 'Solo nell’app di test. Lo script di 20 s ruota la camera e poi cammina. Non toccare nulla mentre è in corso.',
  iniciar: 'Avvia script',
  parar: 'Ferma script',
  copiar: 'Copia risultato',
  salvar: 'Salva su file',
  copiado: 'Copiato.',
  falhou: 'Non è stato possibile.',
  rodando: 'Script in corso…',
  interrompido: 'Script fermato: interazione o finestra senza fuoco.',
  semPrevia: 'L’anteprima deve essere aperta e attiva.',
  semDados: 'Lo script è terminato senza campioni.',
  painelQps: 'fps',
  painelAtraso: 'ritardo',
  painelPior: 'peggiore',
  titulo: 'Ritardo dal comando all’immagine',
  girar: 'Ruotare la camera',
  andar: 'Camminare',
  amostras: 'campioni',
  total: 'totale',
  mediana: 'mediana',
  piorCaso: 'peggiore',
  p95: '95 % sotto',
  totalExatas: 'totale nei fotogrammi con fasi',
  qps: 'fotogrammi al secondo',
  resolucao: 'risoluzione dell’anteprima',
  qualidade: 'qualità',
  economia: 'livello di risparmio',
  escala: 'scala interna',
  nota: 'Misurato fino al fotogramma del browser dopo il disegno (monitor escluso). Le mediane delle fasi non sommano il totale. Le fasi esistono solo se il fotogramma è della revisione stessa; quelle coperte da uno successivo contano solo nel totale.',
  etapa: {
    envio: 'attesa fino all’invio',
    transporte: 'coda e trasporto, andata e ritorno (attesa del fotogramma precedente inclusa)',
    espera: 'attesa nel motore',
    desenho: 'disegno GPU e rilettura',
    publica: 'codifica nel motore',
    exibicao: 'disegno e visualizzazione nell’interfaccia',
  },
};

const PL: TextosMedicao = {
  secao: 'Pomiar opóźnienia (test)',
  opcao: 'Mierz i pokazuj opóźnienie w podglądzie',
  dica: 'Tylko w aplikacji testowej. Skrypt 20 s obraca kamerę, potem chodzi. Nie ruszaj niczego w trakcie.',
  iniciar: 'Uruchom skrypt',
  parar: 'Zatrzymaj skrypt',
  copiar: 'Kopiuj wynik',
  salvar: 'Zapisz do pliku',
  copiado: 'Skopiowano.',
  falhou: 'Nie udało się.',
  rodando: 'Skrypt działa…',
  interrompido: 'Skrypt przerwany: interakcja lub okno bez fokusu.',
  semPrevia: 'Podgląd musi być otwarty i aktywny.',
  semDados: 'Skrypt zakończył się bez próbek.',
  painelQps: 'kl./s',
  painelAtraso: 'opóźnienie',
  painelPior: 'najgorsze',
  titulo: 'Opóźnienie od polecenia do obrazu',
  girar: 'Obracanie kamery',
  andar: 'Chodzenie',
  amostras: 'próbek',
  total: 'razem',
  mediana: 'mediana',
  piorCaso: 'najgorsze',
  p95: '95 % poniżej',
  totalExatas: 'razem dla klatek z etapami',
  qps: 'klatki na sekundę',
  resolucao: 'rozdzielczość podglądu',
  qualidade: 'jakość',
  economia: 'poziom oszczędzania',
  escala: 'skala wewnętrzna',
  nota: 'Mierzone do klatki przeglądarki po narysowaniu (bez monitora). Mediany etapów nie sumują się do całości. Etapy są tylko wtedy, gdy klatka należy do danej rewizji; rewizje przykryte późniejszą klatką liczą się tylko w sumie.',
  etapa: {
    envio: 'oczekiwanie na wysłanie',
    transporte: 'kolejka i transport w obie strony (z czekaniem na poprzednią klatkę)',
    espera: 'oczekiwanie w silniku',
    desenho: 'rysowanie na GPU i odczyt',
    publica: 'kodowanie w silniku',
    exibicao: 'rysowanie i wyświetlanie w interfejsie',
  },
};

export const TEXTOS_MEDICAO: Record<Lang, TextosMedicao> = { pt: PT, en: EN, es: ES, de: DE, fr: FR, it: IT, pl: PL };

export function useTextosMedicao(): TextosMedicao {
  return TEXTOS_MEDICAO[useI18n((s) => s.lang)];
}
