/*
 * Textos das formas curvas no editor de móveis (0.2.9): grupo "Formas" da faixa, materiais de móvel do corpo, edição do
 * caminho na tela e inclinação/cantos arredondados da chapa. Paridade PT/EN/ES/DE/FR/IT/PL pelo tipo `D`.
 */

export const PT_CURVAS = {
  fam_formas: 'Formas',
  fam_formas_dica: 'Cria extrusão, revolução, varredura, transição ou malha diretamente na família',
  fam_corpo_sem_material: '(sem material)',
  fam_corpo_material_personalizado: '(personalizado: {id})',
  fam_corpo_caminho_tela: 'Caminho na tela',
  fam_corpo_caminho_tela_dica: 'Arraste um ponto no quadro para mover o caminho em X e Y; a tabela continua valendo para Z e fórmulas.',
  famf_peca_curvatura: 'Inclinação e contorno curvo',
  famf_peca_inclinacao: 'Inclinação (graus)',
  famf_peca_inclinacao_dica: 'Gira a chapa em torno da primeira medida do plano, na borda de baixo (-90 a 90).',
  famf_peca_canto_raio: 'Raio dos cantos (mm)',
  famf_peca_canto_raio_dica: 'Vazio deixa os cantos retos. Vale para o contorno retangular.',
  famf_peca_raios_vertices: 'Raios nos vértices (mm)',
  famf_peca_raios_vertices_dica: 'Lista separada por ponto e vírgula, um raio por vértice do polígono; 0 deixa o canto vivo.',
};

type D = Record<keyof typeof PT_CURVAS, string>;

export const EN_CURVAS: D = {
  fam_formas: 'Shapes',
  fam_formas_dica: 'Creates an extrusion, revolve, sweep, transition or mesh directly in the family',
  fam_corpo_sem_material: '(no material)',
  fam_corpo_material_personalizado: '(custom: {id})',
  fam_corpo_caminho_tela: 'Path on screen',
  fam_corpo_caminho_tela_dica: 'Drag a point in the frame to move the path in X and Y; the table still handles Z and formulas.',
  famf_peca_curvatura: 'Tilt and curved outline',
  famf_peca_inclinacao: 'Tilt (degrees)',
  famf_peca_inclinacao_dica: 'Turns the panel around the first in-plane axis, at the bottom edge (-90 to 90).',
  famf_peca_canto_raio: 'Corner radius (mm)',
  famf_peca_canto_raio_dica: 'Empty keeps square corners. Applies to the rectangular outline.',
  famf_peca_raios_vertices: 'Vertex radii (mm)',
  famf_peca_raios_vertices_dica: 'Semicolon-separated list, one radius per polygon vertex; 0 keeps the corner sharp.',
};

export const ES_CURVAS: D = {
  fam_formas: 'Formas',
  fam_formas_dica: 'Crea extrusión, revolución, barrido, transición o malla directamente en la familia',
  fam_corpo_sem_material: '(sin material)',
  fam_corpo_material_personalizado: '(personalizado: {id})',
  fam_corpo_caminho_tela: 'Trayectoria en pantalla',
  fam_corpo_caminho_tela_dica: 'Arrastra un punto en el marco para mover la trayectoria en X e Y; la tabla sigue valiendo para Z y fórmulas.',
  famf_peca_curvatura: 'Inclinación y contorno curvo',
  famf_peca_inclinacao: 'Inclinación (grados)',
  famf_peca_inclinacao_dica: 'Gira la chapa alrededor de la primera medida del plano, en el borde inferior (-90 a 90).',
  famf_peca_canto_raio: 'Radio de las esquinas (mm)',
  famf_peca_canto_raio_dica: 'Vacío deja las esquinas rectas. Vale para el contorno rectangular.',
  famf_peca_raios_vertices: 'Radios en los vértices (mm)',
  famf_peca_raios_vertices_dica: 'Lista separada por punto y coma, un radio por vértice del polígono; 0 deja la esquina viva.',
};

export const DE_CURVAS: D = {
  fam_formas: 'Formen',
  fam_formas_dica: 'Erzeugt Extrusion, Rotation, Schleppkörper, Übergang oder Netz direkt in der Familie',
  fam_corpo_sem_material: '(ohne Material)',
  fam_corpo_material_personalizado: '(benutzerdefiniert: {id})',
  fam_corpo_caminho_tela: 'Pfad im Bild',
  fam_corpo_caminho_tela_dica: 'Ziehe einen Punkt im Rahmen, um den Pfad in X und Y zu verschieben; die Tabelle bleibt für Z und Formeln zuständig.',
  famf_peca_curvatura: 'Neigung und gekrümmte Kontur',
  famf_peca_inclinacao: 'Neigung (Grad)',
  famf_peca_inclinacao_dica: 'Dreht die Platte um die erste Planmessung an der Unterkante (-90 bis 90).',
  famf_peca_canto_raio: 'Eckenradius (mm)',
  famf_peca_canto_raio_dica: 'Leer lässt die Ecken rechtwinklig. Gilt für die rechteckige Kontur.',
  famf_peca_raios_vertices: 'Radien an den Eckpunkten (mm)',
  famf_peca_raios_vertices_dica: 'Mit Semikolon getrennte Liste, ein Radius je Polygoneckpunkt; 0 lässt die Ecke scharf.',
};

export const FR_CURVAS: D = {
  fam_formas: 'Formes',
  fam_formas_dica: 'Crée une extrusion, une révolution, un balayage, une transition ou un maillage directement dans la famille',
  fam_corpo_sem_material: '(sans matériau)',
  fam_corpo_material_personalizado: '(personnalisé : {id})',
  fam_corpo_caminho_tela: 'Chemin à l’écran',
  fam_corpo_caminho_tela_dica: 'Faites glisser un point dans le cadre pour déplacer le chemin en X et Y ; le tableau reste utile pour Z et les formules.',
  famf_peca_curvatura: 'Inclinaison et contour courbe',
  famf_peca_inclinacao: 'Inclinaison (degrés)',
  famf_peca_inclinacao_dica: 'Fait tourner le panneau autour de la première mesure du plan, sur le bord inférieur (-90 à 90).',
  famf_peca_canto_raio: 'Rayon des angles (mm)',
  famf_peca_canto_raio_dica: 'Vide laisse les angles droits. Vaut pour le contour rectangulaire.',
  famf_peca_raios_vertices: 'Rayons aux sommets (mm)',
  famf_peca_raios_vertices_dica: 'Liste séparée par des points-virgules, un rayon par sommet du polygone ; 0 laisse l’angle vif.',
};

export const IT_CURVAS: D = {
  fam_formas: 'Forme',
  fam_formas_dica: 'Crea estrusione, rivoluzione, scansione, transizione o mesh direttamente nella famiglia',
  fam_corpo_sem_material: '(senza materiale)',
  fam_corpo_material_personalizado: '(personalizzato: {id})',
  fam_corpo_caminho_tela: 'Percorso sullo schermo',
  fam_corpo_caminho_tela_dica: 'Trascina un punto nel riquadro per spostare il percorso in X e Y; la tabella resta valida per Z e le formule.',
  famf_peca_curvatura: 'Inclinazione e contorno curvo',
  famf_peca_inclinacao: 'Inclinazione (gradi)',
  famf_peca_inclinacao_dica: 'Ruota la lastra attorno alla prima misura del piano, sul bordo inferiore (-90 a 90).',
  famf_peca_canto_raio: 'Raggio degli angoli (mm)',
  famf_peca_canto_raio_dica: 'Vuoto lascia gli angoli retti. Vale per il contorno rettangolare.',
  famf_peca_raios_vertices: 'Raggi nei vertici (mm)',
  famf_peca_raios_vertices_dica: 'Elenco separato da punto e virgola, un raggio per vertice del poligono; 0 lascia l’angolo vivo.',
};

export const PL_CURVAS: D = {
  fam_formas: 'Kształty',
  fam_formas_dica: 'Tworzy wyciągnięcie, obrót, przeciągnięcie, przejście lub siatkę bezpośrednio w rodzinie',
  fam_corpo_sem_material: '(bez materiału)',
  fam_corpo_material_personalizado: '(własny: {id})',
  fam_corpo_caminho_tela: 'Ścieżka na ekranie',
  fam_corpo_caminho_tela_dica: 'Przeciągnij punkt w ramce, aby przesunąć ścieżkę w X i Y; tabela nadal obsługuje Z i formuły.',
  famf_peca_curvatura: 'Nachylenie i kontur krzywy',
  famf_peca_inclinacao: 'Nachylenie (stopnie)',
  famf_peca_inclinacao_dica: 'Obraca płytę wokół pierwszej miary płaszczyzny, na dolnej krawędzi (-90 do 90).',
  famf_peca_canto_raio: 'Promień narożników (mm)',
  famf_peca_canto_raio_dica: 'Puste pozostawia narożniki proste. Dotyczy konturu prostokątnego.',
  famf_peca_raios_vertices: 'Promienie w wierzchołkach (mm)',
  famf_peca_raios_vertices_dica: 'Lista oddzielona średnikami, jeden promień na wierzchołek wielokąta; 0 pozostawia ostry narożnik.',
};
