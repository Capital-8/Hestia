/**
 * Textos da simulação de travesseiro e colcha do gerador de estofado (0.3.0). Paridade nos sete idiomas pelo tipo do
 * dicionário de `familiasGeradores.ts`.
 */

export const PT_SIMULACAO_GERADORES = {
  fam_est_preset_travesseiro_macio: 'Travesseiro macio',
  fam_est_preset_travesseiro_firme: 'Travesseiro firme',
  fam_est_preset_colcha_lisa: 'Colcha lisa',
  fam_est_preset_colcha_dobrada: 'Colcha dobrada',
  fam_est_simulacao: 'Simulação de tecido',
  fam_est_simulacao_dica: 'Posições relaxadas em poucos passos e congeladas em malha; o resultado não é recalculado depois.',
  fam_est_semente: 'Semente das dobras',
  fam_est_limite_triangulos: 'Limite de triângulos',
  fam_est_queda: 'Queda nas laterais (cm)',
  fam_est_dobra_cabeca: 'Dobra na cabeceira',
  fam_est_altura_colchao: 'Altura do colchão (mm)',
  fam_est_vincos: 'Vincos do travesseiro',
  fam_est_um_vinco: 'Um vinco',
  fam_est_dois_vincos: 'Dois vincos',
};

type DSimulacao = Record<keyof typeof PT_SIMULACAO_GERADORES, string>;

export const EN_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Soft pillow',
  fam_est_preset_travesseiro_firme: 'Firm pillow',
  fam_est_preset_colcha_lisa: 'Smooth bedspread',
  fam_est_preset_colcha_dobrada: 'Folded bedspread',
  fam_est_simulacao: 'Fabric simulation',
  fam_est_simulacao_dica: 'Positions relaxed in a few steps and frozen into a mesh; the result is not recalculated afterwards.',
  fam_est_semente: 'Fold seed',
  fam_est_limite_triangulos: 'Triangle limit',
  fam_est_queda: 'Side drop (cm)',
  fam_est_dobra_cabeca: 'Headboard fold',
  fam_est_altura_colchao: 'Mattress height (mm)',
  fam_est_vincos: 'Pillow creases',
  fam_est_um_vinco: 'One crease',
  fam_est_dois_vincos: 'Two creases',
};

export const ES_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Almohada suave',
  fam_est_preset_travesseiro_firme: 'Almohada firme',
  fam_est_preset_colcha_lisa: 'Colcha lisa',
  fam_est_preset_colcha_dobrada: 'Colcha doblada',
  fam_est_simulacao: 'Simulación de tela',
  fam_est_simulacao_dica: 'Posiciones relajadas en pocos pasos y congeladas en malla; el resultado no se recalcula después.',
  fam_est_semente: 'Semilla de los pliegues',
  fam_est_limite_triangulos: 'Límite de triángulos',
  fam_est_queda: 'Caída lateral (cm)',
  fam_est_dobra_cabeca: 'Doblez en la cabecera',
  fam_est_altura_colchao: 'Altura del colchón (mm)',
  fam_est_vincos: 'Pliegues de la almohada',
  fam_est_um_vinco: 'Un pliegue',
  fam_est_dois_vincos: 'Dos pliegues',
};

export const DE_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Weiches Kopfkissen',
  fam_est_preset_travesseiro_firme: 'Festes Kopfkissen',
  fam_est_preset_colcha_lisa: 'Glatte Tagesdecke',
  fam_est_preset_colcha_dobrada: 'Gefaltete Tagesdecke',
  fam_est_simulacao: 'Stoffsimulation',
  fam_est_simulacao_dica: 'Positionen werden in wenigen Schritten entspannt und als Netz eingefroren; das Ergebnis wird danach nicht neu berechnet.',
  fam_est_semente: 'Faltensaat',
  fam_est_limite_triangulos: 'Dreiecksgrenze',
  fam_est_queda: 'Seitlicher Überhang (cm)',
  fam_est_dobra_cabeca: 'Falte am Kopfteil',
  fam_est_altura_colchao: 'Matratzenhöhe (mm)',
  fam_est_vincos: 'Kissenfalten',
  fam_est_um_vinco: 'Eine Falte',
  fam_est_dois_vincos: 'Zwei Falten',
};

export const FR_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Oreiller moelleux',
  fam_est_preset_travesseiro_firme: 'Oreiller ferme',
  fam_est_preset_colcha_lisa: 'Couvre-lit lisse',
  fam_est_preset_colcha_dobrada: 'Couvre-lit plié',
  fam_est_simulacao: 'Simulation de tissu',
  fam_est_simulacao_dica: 'Positions relaxées en quelques étapes et figées en maillage ; le résultat n’est pas recalculé ensuite.',
  fam_est_semente: 'Graine des plis',
  fam_est_limite_triangulos: 'Limite de triangles',
  fam_est_queda: 'Retombée latérale (cm)',
  fam_est_dobra_cabeca: 'Pli à la tête de lit',
  fam_est_altura_colchao: 'Hauteur du matelas (mm)',
  fam_est_vincos: 'Plis de l’oreiller',
  fam_est_um_vinco: 'Un pli',
  fam_est_dois_vincos: 'Deux plis',
};

export const IT_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Cuscino morbido',
  fam_est_preset_travesseiro_firme: 'Cuscino rigido',
  fam_est_preset_colcha_lisa: 'Copriletto liscio',
  fam_est_preset_colcha_dobrada: 'Copriletto piegato',
  fam_est_simulacao: 'Simulazione del tessuto',
  fam_est_simulacao_dica: 'Posizioni rilassate in pochi passi e congelate in mesh; il risultato non viene ricalcolato dopo.',
  fam_est_semente: 'Seme delle pieghe',
  fam_est_limite_triangulos: 'Limite di triangoli',
  fam_est_queda: 'Caduta laterale (cm)',
  fam_est_dobra_cabeca: 'Piega sulla testiera',
  fam_est_altura_colchao: 'Altezza del materasso (mm)',
  fam_est_vincos: 'Pieghe del cuscino',
  fam_est_um_vinco: 'Una piega',
  fam_est_dois_vincos: 'Due pieghe',
};

export const PL_SIMULACAO_GERADORES: DSimulacao = {
  fam_est_preset_travesseiro_macio: 'Poduszka miękka',
  fam_est_preset_travesseiro_firme: 'Poduszka twarda',
  fam_est_preset_colcha_lisa: 'Narzuta gładka',
  fam_est_preset_colcha_dobrada: 'Narzuta złożona',
  fam_est_simulacao: 'Symulacja tkaniny',
  fam_est_simulacao_dica: 'Pozycje zrelaksowane w kilku krokach i zamrożone w siatkę; wynik nie jest później przeliczany.',
  fam_est_semente: 'Ziarno fałd',
  fam_est_limite_triangulos: 'Limit trójkątów',
  fam_est_queda: 'Zwieszenie boczne (cm)',
  fam_est_dobra_cabeca: 'Zagięcie przy wezgłowiu',
  fam_est_altura_colchao: 'Wysokość materaca (mm)',
  fam_est_vincos: 'Zgięcia poduszki',
  fam_est_um_vinco: 'Jedno zgięcie',
  fam_est_dois_vincos: 'Dwa zgięcia',
};
