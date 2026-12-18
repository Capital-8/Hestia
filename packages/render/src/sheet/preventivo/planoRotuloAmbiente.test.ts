import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { casaDeTresComodos, comComponentes, componenteDeTeste } from '@hestia/engine';
import { planoEmergenciaPartsOf } from './planoEmergencia.ts';
import { larguraTexto } from './desenho.ts';
import { tp } from './textos.ts';

/*
 * Plano de emergência: o nome do ambiente da planta não fica sob o marcador "você está aqui" (é empurrado para a esquerda dele).
 */
describe('plano de emergência: nome do ambiente fora do marcador "você está aqui"', () => {
  function casa(): { p: Project; vp: SheetViewport } {
    const s = casaDeTresComodos({ portaDivisoriaY: 2, portaLesteX: 7.5, familias: ['fam_inc_extintor_pqs', 'fam_inc_voce_aqui'].map((id) => BIBLIOTECA_MEP.find((f) => f.id === id)!) });
    comComponentes(s, [componenteDeTeste('e1', 'fam_inc_extintor_pqs', 1, 7.4), componenteDeTeste('va', 'fam_inc_voce_aqui', 2.5, 4)]);
    const vp: SheetViewport = { id: 'vp1', view: { kind: 'planoEmergencia', levelId: 'lv_0' }, at: { x: 20, y: 60 }, size: { w: 330, h: 200 }, scale: 50 };
    const sheet: Sheet = { id: 'sh_plano', number: 'P-01', name: 'Plano', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: { project: 'T', client: '', author: '', date: '', revision: '0' }, viewports: [vp] };
    s.exec({ type: 'addSheet', sheet: sheet as never });
    return { p: s.project, vp };
  }

  it('o texto "Sala" não cai sobre o pictograma de "você está aqui" (e o marcador não é movido)', () => {
    const { p, vp } = casa();
    const partes = planoEmergenciaPartsOf(p, vp, 'pt');
    const etiqueta = partes.texts.find((t) => t.text === tp('pt', 'pe_voce'));
    expect(etiqueta).toBeDefined();
    // a etiqueta fica 0,8 mm acima da borda do pictograma: o centro e o meio-lado saem daí (LADO = 4,4 mm, marcador 1,2×)
    const meio = (4.4 * 1.2) / 2;
    const cx = etiqueta!.at.x + larguraTexto(etiqueta!.text, etiqueta!.sizeMm) / 2;
    const cy = etiqueta!.at.y - 0.8 - 4.4 * 0.8;
    const sala = partes.texts.find((t) => t.text === 'Sala');
    expect(sala).toBeDefined();
    const w = larguraTexto('Sala', sala!.sizeMm);
    const x0 = sala!.center ? sala!.at.x - w / 2 : sala!.at.x;
    const x1 = x0 + w;
    const y0 = sala!.at.y;
    const y1 = y0 + sala!.sizeMm;
    const toca = x1 >= cx - meio && x0 <= cx + meio && y1 >= cy - meio && y0 <= cy + meio;
    expect(toca).toBe(false);
  });
});
