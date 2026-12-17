/*
 * Legenda dos símbolos de incêndio (ficha M99): extintores, hidrantes, chuveiro automático, detecção e alarme e sinalização.
 * Cada linha traz o id da família da biblioteca, o rótulo curto do quantitativo e o símbolo que aparece na prancha. A ordem
 * abaixo é a ordem da legenda e a ordem das linhas do quantitativo de incêndio. Símbolo é texto curto de desenho; sem norma.
 */

export interface ItemLegendaIncendio {
  familiaId: string;
  rotulo: string;
  simbolo: string;
}

/** Linhas da legenda de incêndio, na ordem de desenho (extintores, hidrantes, detecção, alarme e placas). */
export const LEGENDA_INCENDIO: readonly ItemLegendaIncendio[] = [
  { familiaId: 'fam_inc_extintor_pqs', rotulo: 'Extintor de pó químico', simbolo: 'PQS' },
  { familiaId: 'fam_inc_extintor_co2', rotulo: 'Extintor de CO2', simbolo: 'CO2' },
  { familiaId: 'fam_inc_extintor_agua', rotulo: 'Extintor de água', simbolo: 'AP' },
  { familiaId: 'fam_inc_hidrante_abrigo', rotulo: 'Abrigo de hidrante', simbolo: 'H' },
  { familiaId: 'fam_inc_hidrante_mangotinho', rotulo: 'Mangotinho', simbolo: 'M' },
  { familiaId: 'fam_inc_hidrante_recalque', rotulo: 'Registro de recalque', simbolo: 'RR' },
  { familiaId: 'fam_inc_sprinkler_pendente', rotulo: 'Chuveiro automático', simbolo: 'CH' },
  { familiaId: 'fam_inc_detector_fumaca', rotulo: 'Detector de fumaça', simbolo: 'DF' },
  { familiaId: 'fam_inc_detector_temperatura', rotulo: 'Detector de temperatura', simbolo: 'DT' },
  { familiaId: 'fam_inc_acionador_manual', rotulo: 'Acionador manual', simbolo: 'AM' },
  { familiaId: 'fam_inc_avisador_sonoro', rotulo: 'Avisador sonoro', simbolo: 'AV' },
  { familiaId: 'fam_inc_central_alarme', rotulo: 'Central de alarme', simbolo: 'CA' },
  { familiaId: 'fam_inc_bloco_emergencia', rotulo: 'Bloco de emergência', simbolo: 'BE' },
  { familiaId: 'fam_inc_abrigo_gas', rotulo: 'Abrigo de gás', simbolo: 'AG' },
  { familiaId: 'fam_inc_ventilacao_permanente', rotulo: 'Ventilação permanente', simbolo: 'VP' },
  { familiaId: 'fam_inc_suporte_extintor', rotulo: 'Suporte de extintor', simbolo: 'SE' },
  { familiaId: 'fam_inc_placa_saida', rotulo: 'Placa de saída', simbolo: 'SAÍDA' },
  { familiaId: 'fam_inc_placa_extintor', rotulo: 'Placa de extintor', simbolo: 'EXT' },
  { familiaId: 'fam_inc_placa_hidrante', rotulo: 'Placa de hidrante', simbolo: 'HID' },
  { familiaId: 'fam_inc_placa_alarme', rotulo: 'Placa de alarme', simbolo: 'ALM' },
  { familiaId: 'fam_inc_placa_seta', rotulo: 'Placa de seta', simbolo: '→' },
];
