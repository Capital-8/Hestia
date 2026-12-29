/* Textos da capacidade física dos trilhos e fileiras do quadro (ficha elet-trilhos-capacidade), nos sete idiomas. */

export const PT_QUADRO_CAPACIDADE = {
  qcap_titulo: 'Capacidade do quadro',
  qcap_resumo: 'Capacidade física (posições DIN): {capacidade} · fileiras: {fileiras} · posições por fileira: {posicoes}',
  qcap_L: 'Largura L (mm)',
  qcap_A: 'Altura A (mm)',
  qcap_trilhos: 'Número de fileiras (trilhos)',
  qcap_posicoes: 'Posições por trilho',
  qcap_geometria_aviso: 'Este quadro não comporta {fileiras} fileiras de {posicoes} posições com {L} × {A} mm; sugestão: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Aplicar sugestão de tamanho',
  qcap_reacomodar: 'Reacomodar automaticamente',
  qcap_dica: 'Edite L, A, fileiras e posições dentro dos limites calculados. Módulos que não couberem ficam sinalizados e não são apagados.',
  qcap_reacomodar_ok: 'Módulos reacomodados nos trilhos atuais.',
  qcap_reacomodar_parcial: '{n} módulo(s) ainda não cabem na geometria atual; aumente o quadro ou reduza a ocupação.',
  qcap_modulo_nao_cabe: 'O trilho tem {livres} posição(ões) livre(s); o módulo de {polos} polos não cabe.',
} as const;

type D = Record<keyof typeof PT_QUADRO_CAPACIDADE, string>;

export const EN_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Panel capacity',
  qcap_resumo: 'Physical capacity (DIN positions): {capacidade} · rows: {fileiras} · positions per row: {posicoes}',
  qcap_L: 'Width L (mm)',
  qcap_A: 'Height A (mm)',
  qcap_trilhos: 'Number of rows (rails)',
  qcap_posicoes: 'Positions per rail',
  qcap_geometria_aviso: 'This panel does not fit {fileiras} rows of {posicoes} positions in {L} × {A} mm; suggestion: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Apply suggested size',
  qcap_reacomodar: 'Rearrange automatically',
  qcap_dica: 'Edit L, A, rows and positions within the calculated limits. Modules that no longer fit are flagged and are not deleted.',
  qcap_reacomodar_ok: 'Modules rearranged on the current rails.',
  qcap_reacomodar_parcial: '{n} module(s) still do not fit the current geometry; enlarge the panel or reduce the occupancy.',
  qcap_modulo_nao_cabe: 'The rail has {livres} free position(s); the {polos}-pole module does not fit.',
};

export const ES_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Capacidad del cuadro',
  qcap_resumo: 'Capacidad física (posiciones DIN): {capacidade} · filas: {fileiras} · posiciones por fila: {posicoes}',
  qcap_L: 'Ancho L (mm)',
  qcap_A: 'Alto A (mm)',
  qcap_trilhos: 'Número de filas (rieles)',
  qcap_posicoes: 'Posiciones por riel',
  qcap_geometria_aviso: 'Este cuadro no admite {fileiras} filas de {posicoes} posiciones en {L} × {A} mm; sugerencia: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Aplicar tamaño sugerido',
  qcap_reacomodar: 'Reacomodar automáticamente',
  qcap_dica: 'Edite L, A, filas y posiciones dentro de los límites calculados. Los módulos que dejan de caber se señalizan y no se borran.',
  qcap_reacomodar_ok: 'Módulos reacomodados en los rieles actuales.',
  qcap_reacomodar_parcial: '{n} módulo(s) aún no caben en la geometría actual; amplíe el cuadro o reduzca la ocupación.',
  qcap_modulo_nao_cabe: 'El riel tiene {livres} posición(es) libre(s); el módulo de {polos} polos no cabe.',
};

export const DE_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Schrankkapazität',
  qcap_resumo: 'Physische Kapazität (DIN-Positionen): {capacidade} · Reihen: {fileiras} · Positionen je Reihe: {posicoes}',
  qcap_L: 'Breite L (mm)',
  qcap_A: 'Höhe A (mm)',
  qcap_trilhos: 'Anzahl Reihen (Schienen)',
  qcap_posicoes: 'Positionen pro Schiene',
  qcap_geometria_aviso: 'Dieser Schrank nimmt {fileiras} Reihen mit {posicoes} Positionen auf {L} × {A} mm nicht auf; Vorschlag: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Vorgeschlagene Größe anwenden',
  qcap_reacomodar: 'Automatisch neu anordnen',
  qcap_dica: 'Bearbeiten Sie L, A, Reihen und Positionen innerhalb der berechneten Grenzen. Nicht mehr passende Module werden markiert und nicht gelöscht.',
  qcap_reacomodar_ok: 'Module auf den aktuellen Schienen neu angeordnet.',
  qcap_reacomodar_parcial: '{n} Modul(e) passen noch nicht in die aktuelle Geometrie; Schrank vergrößern oder Belegung reduzieren.',
  qcap_modulo_nao_cabe: 'Die Schiene hat {livres} freie Position(en); das Modul mit {polos} Polen passt nicht hinein.',
};

export const FR_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Capacité du tableau',
  qcap_resumo: 'Capacité physique (positions DIN) : {capacidade} · rangées : {fileiras} · positions par rangée : {posicoes}',
  qcap_L: 'Largeur L (mm)',
  qcap_A: 'Hauteur A (mm)',
  qcap_trilhos: 'Nombre de rangées (rails)',
  qcap_posicoes: 'Positions par rail',
  qcap_geometria_aviso: 'Ce tableau n’admet pas {fileiras} rangées de {posicoes} positions sur {L} × {A} mm ; suggestion : L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Appliquer la taille suggérée',
  qcap_reacomodar: 'Réorganiser automatiquement',
  qcap_dica: 'Modifiez L, A, rangées et positions dans les limites calculées. Les modules qui ne tiennent plus sont signalés et ne sont pas supprimés.',
  qcap_reacomodar_ok: 'Modules réorganisés sur les rails actuels.',
  qcap_reacomodar_parcial: '{n} module(s) ne tiennent pas encore dans la géométrie actuelle ; agrandissez le tableau ou réduisez l’occupation.',
  qcap_modulo_nao_cabe: 'Le rail a {livres} position(s) libre(s) ; le module de {polos} pôles ne tient pas.',
};

export const IT_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Capacità del quadro',
  qcap_resumo: 'Capacità fisica (posizioni DIN): {capacidade} · file: {fileiras} · posizioni per fila: {posicoes}',
  qcap_L: 'Larghezza L (mm)',
  qcap_A: 'Altezza A (mm)',
  qcap_trilhos: 'Numero di file (guide)',
  qcap_posicoes: 'Posizioni per guida',
  qcap_geometria_aviso: 'Questo quadro non contiene {fileiras} file di {posicoes} posizioni in {L} × {A} mm; suggerimento: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Applica dimensione suggerita',
  qcap_reacomodar: 'Riordina automaticamente',
  qcap_dica: 'Modifica L, A, file e posizioni entro i limiti calcolati. I moduli che non entrano più vengono segnalati e non eliminati.',
  qcap_reacomodar_ok: 'Moduli riordinati sulle guide attuali.',
  qcap_reacomodar_parcial: '{n} modulo/i non entra ancora nella geometria attuale; ingrandisci il quadro o riduci l’occupazione.',
  qcap_modulo_nao_cabe: 'La guida ha {livres} posizione(i) libera/e; il modulo di {polos} poli non entra.',
};

export const PL_QUADRO_CAPACIDADE: D = {
  qcap_titulo: 'Pojemność rozdzielnicy',
  qcap_resumo: 'Pojemność fizyczna (pozycje DIN): {capacidade} · rzędy: {fileiras} · pozycje w rzędzie: {posicoes}',
  qcap_L: 'Szerokość L (mm)',
  qcap_A: 'Wysokość A (mm)',
  qcap_trilhos: 'Liczba rzędów (szyn)',
  qcap_posicoes: 'Pozycje na szynę',
  qcap_geometria_aviso: 'Ta rozdzielnica nie mieści {fileiras} rzędów po {posicoes} pozycji w {L} × {A} mm; sugestia: L >= {Lmin}, A >= {Amin}.',
  qcap_aplicar_sugestao: 'Zastosuj sugerowany rozmiar',
  qcap_reacomodar: 'Ułóż ponownie automatycznie',
  qcap_dica: 'Edytuj L, A, rzędy i pozycje w obliczonych granicach. Moduły, które przestały się mieścić, są oznaczone i nie są usuwane.',
  qcap_reacomodar_ok: 'Moduły ułożone ponownie na bieżących szynach.',
  qcap_reacomodar_parcial: '{n} moduł(ów) nadal nie mieści się w bieżącej geometrii; powiększ rozdzielnicę lub zmniejsz zajętość.',
  qcap_modulo_nao_cabe: 'Szyna ma {livres} wolnych pozycji; moduł o {polos} biegunach się nie mieści.',
};
