import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP } from './index.ts';
import { LEGENDA_INCENDIO } from './legendaIncendio.ts';

/*
 * Ficha M99: legenda fixa dos símbolos de incêndio. São 21 famílias, sem id repetido, todas da BIBLIOTECA_MEP, e cada símbolo
 * aparece uma vez só. A tabela de referência é literal.
 */

describe('legenda de incêndio (M99)', () => {
  it('tem 21 itens, ids únicos e todos existentes na BIBLIOTECA_MEP', () => {
    expect(LEGENDA_INCENDIO).toHaveLength(21);
    const ids = LEGENDA_INCENDIO.map((i) => i.familiaId);
    expect(new Set(ids).size).toBe(ids.length);
    const naBiblioteca = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of ids) expect(naBiblioteca.has(id), id).toBe(true);
  });

  it('símbolos únicos', () => {
    const simbolos = LEGENDA_INCENDIO.map((i) => i.simbolo);
    expect(new Set(simbolos).size).toBe(simbolos.length);
  });

  it('tabela literal: extintores, hidrantes, detecção e placas', () => {
    expect(LEGENDA_INCENDIO.map((i) => [i.familiaId, i.rotulo, i.simbolo])).toEqual([
      ['fam_inc_extintor_pqs', 'Extintor de pó químico', 'PQS'],
      ['fam_inc_extintor_co2', 'Extintor de CO2', 'CO2'],
      ['fam_inc_extintor_agua', 'Extintor de água', 'AP'],
      ['fam_inc_hidrante_abrigo', 'Abrigo de hidrante', 'H'],
      ['fam_inc_hidrante_mangotinho', 'Mangotinho', 'M'],
      ['fam_inc_hidrante_recalque', 'Registro de recalque', 'RR'],
      ['fam_inc_sprinkler_pendente', 'Chuveiro automático', 'CH'],
      ['fam_inc_detector_fumaca', 'Detector de fumaça', 'DF'],
      ['fam_inc_detector_temperatura', 'Detector de temperatura', 'DT'],
      ['fam_inc_acionador_manual', 'Acionador manual', 'AM'],
      ['fam_inc_avisador_sonoro', 'Avisador sonoro', 'AV'],
      ['fam_inc_central_alarme', 'Central de alarme', 'CA'],
      ['fam_inc_bloco_emergencia', 'Bloco de emergência', 'BE'],
      ['fam_inc_abrigo_gas', 'Abrigo de gás', 'AG'],
      ['fam_inc_ventilacao_permanente', 'Ventilação permanente', 'VP'],
      ['fam_inc_suporte_extintor', 'Suporte de extintor', 'SE'],
      ['fam_inc_placa_saida', 'Placa de saída', 'SAÍDA'],
      ['fam_inc_placa_extintor', 'Placa de extintor', 'EXT'],
      ['fam_inc_placa_hidrante', 'Placa de hidrante', 'HID'],
      ['fam_inc_placa_alarme', 'Placa de alarme', 'ALM'],
      ['fam_inc_placa_seta', 'Placa de seta', '→'],
    ]);
  });
});
