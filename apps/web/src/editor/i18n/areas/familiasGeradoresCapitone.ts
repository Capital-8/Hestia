/**
 * Textos do capitonê do gerador de estofado inflado (0.3.0). Paridade nos sete idiomas pelo tipo do dicionário de
 * `familiasGeradores.ts`.
 */

export const PT_CAPITONE_GERADORES = {
  fam_est_capitone: 'Capitonê',
  fam_est_capitone_dica: 'Grade de botões puxados com vincos entre eles',
  fam_est_capitone_face: 'Face do capitonê',
  fam_est_capitone_topo: 'Topo',
  fam_est_capitone_frente: 'Frente',
  fam_est_capitone_padrao: 'Padrão',
  fam_est_capitone_alinhado: 'Alinhado',
  fam_est_capitone_losango: 'Losango',
  fam_est_capitone_linhas: 'Fileiras de botões',
  fam_est_capitone_colunas: 'Colunas de botões',
  fam_est_capitone_margem: 'Margem dos botões (mm)',
  fam_est_capitone_puxao: 'Profundidade do puxão (mm)',
  fam_est_capitone_raio: 'Raio do puxão (mm)',
  fam_est_capitone_botoes: 'Botões',
  fam_est_capitone_botoes_dica: 'Pequena calota em cada botão; desligado mantém só o puxão',
  fam_est_capitone_botao_material: 'Material dos botões',
};

type DCapitone = Record<keyof typeof PT_CAPITONE_GERADORES, string>;

export const EN_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Button tufting',
  fam_est_capitone_dica: 'Grid of pulled buttons with creases between them',
  fam_est_capitone_face: 'Tufting face',
  fam_est_capitone_topo: 'Top',
  fam_est_capitone_frente: 'Front',
  fam_est_capitone_padrao: 'Pattern',
  fam_est_capitone_alinhado: 'Aligned',
  fam_est_capitone_losango: 'Diamond',
  fam_est_capitone_linhas: 'Button rows',
  fam_est_capitone_colunas: 'Button columns',
  fam_est_capitone_margem: 'Button margin (mm)',
  fam_est_capitone_puxao: 'Pull depth (mm)',
  fam_est_capitone_raio: 'Pull radius (mm)',
  fam_est_capitone_botoes: 'Buttons',
  fam_est_capitone_botoes_dica: 'Small cap on each button; off keeps only the pull',
  fam_est_capitone_botao_material: 'Button material',
};

export const ES_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Capitoné',
  fam_est_capitone_dica: 'Cuadrícula de botones tirados con pliegues entre ellos',
  fam_est_capitone_face: 'Cara del capitoné',
  fam_est_capitone_topo: 'Superior',
  fam_est_capitone_frente: 'Frente',
  fam_est_capitone_padrao: 'Patrón',
  fam_est_capitone_alinhado: 'Alineado',
  fam_est_capitone_losango: 'Rombo',
  fam_est_capitone_linhas: 'Filas de botones',
  fam_est_capitone_colunas: 'Columnas de botones',
  fam_est_capitone_margem: 'Margen de los botones (mm)',
  fam_est_capitone_puxao: 'Profundidad del tirón (mm)',
  fam_est_capitone_raio: 'Radio del tirón (mm)',
  fam_est_capitone_botoes: 'Botones',
  fam_est_capitone_botoes_dica: 'Pequeña calota en cada botón; desactivado deja solo el tirón',
  fam_est_capitone_botao_material: 'Material de los botones',
};

export const DE_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Knopfsteppung',
  fam_est_capitone_dica: 'Raster aus eingezogenen Knöpfen mit Falten dazwischen',
  fam_est_capitone_face: 'Fläche der Knopfsteppung',
  fam_est_capitone_topo: 'Oberseite',
  fam_est_capitone_frente: 'Vorderseite',
  fam_est_capitone_padrao: 'Muster',
  fam_est_capitone_alinhado: 'Bündig',
  fam_est_capitone_losango: 'Raute',
  fam_est_capitone_linhas: 'Knopfreihen',
  fam_est_capitone_colunas: 'Knopfspalten',
  fam_est_capitone_margem: 'Knopfrand (mm)',
  fam_est_capitone_puxao: 'Einzugstiefe (mm)',
  fam_est_capitone_raio: 'Einzugsradius (mm)',
  fam_est_capitone_botoes: 'Knöpfe',
  fam_est_capitone_botoes_dica: 'Kleine Kappe an jedem Knopf; aus behält nur den Einzug',
  fam_est_capitone_botao_material: 'Knopfmaterial',
};

export const FR_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Capitonnage',
  fam_est_capitone_dica: 'Grille de boutons tirés avec plis entre eux',
  fam_est_capitone_face: 'Face du capitonnage',
  fam_est_capitone_topo: 'Dessus',
  fam_est_capitone_frente: 'Avant',
  fam_est_capitone_padrao: 'Motif',
  fam_est_capitone_alinhado: 'Aligné',
  fam_est_capitone_losango: 'Losange',
  fam_est_capitone_linhas: 'Rangées de boutons',
  fam_est_capitone_colunas: 'Colonnes de boutons',
  fam_est_capitone_margem: 'Marge des boutons (mm)',
  fam_est_capitone_puxao: 'Profondeur du tirage (mm)',
  fam_est_capitone_raio: 'Rayon du tirage (mm)',
  fam_est_capitone_botoes: 'Boutons',
  fam_est_capitone_botoes_dica: 'Petite calotte sur chaque bouton ; désactivé ne garde que le tirage',
  fam_est_capitone_botao_material: 'Matériau des boutons',
};

export const IT_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Capitonné',
  fam_est_capitone_dica: 'Griglia di bottoni tirati con pieghe tra loro',
  fam_est_capitone_face: 'Faccia del capitonné',
  fam_est_capitone_topo: 'Alto',
  fam_est_capitone_frente: 'Fronte',
  fam_est_capitone_padrao: 'Motivo',
  fam_est_capitone_alinhado: 'Allineato',
  fam_est_capitone_losango: 'Rombo',
  fam_est_capitone_linhas: 'File di bottoni',
  fam_est_capitone_colunas: 'Colonne di bottoni',
  fam_est_capitone_margem: 'Margine dei bottoni (mm)',
  fam_est_capitone_puxao: 'Profondità del tiro (mm)',
  fam_est_capitone_raio: 'Raggio del tiro (mm)',
  fam_est_capitone_botoes: 'Bottoni',
  fam_est_capitone_botoes_dica: 'Piccola calotta su ogni bottone; spento mantiene solo il tiro',
  fam_est_capitone_botao_material: 'Materiale dei bottoni',
};

export const PL_CAPITONE_GERADORES: DCapitone = {
  fam_est_capitone: 'Guzikowanie',
  fam_est_capitone_dica: 'Siatka wciągniętych guzików z fałdami między nimi',
  fam_est_capitone_face: 'Płaszczyzna guzikowania',
  fam_est_capitone_topo: 'Góra',
  fam_est_capitone_frente: 'Przód',
  fam_est_capitone_padrao: 'Wzór',
  fam_est_capitone_alinhado: 'Wyrównany',
  fam_est_capitone_losango: 'Romb',
  fam_est_capitone_linhas: 'Rzędy guzików',
  fam_est_capitone_colunas: 'Kolumny guzików',
  fam_est_capitone_margem: 'Margines guzików (mm)',
  fam_est_capitone_puxao: 'Głębokość wciągnięcia (mm)',
  fam_est_capitone_raio: 'Promień wciągnięcia (mm)',
  fam_est_capitone_botoes: 'Guziki',
  fam_est_capitone_botoes_dica: 'Mała czapka na każdym guziku; wyłączone zostawia tylko wciągnięcie',
  fam_est_capitone_botao_material: 'Materiał guzików',
};
