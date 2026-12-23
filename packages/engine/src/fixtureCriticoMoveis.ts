import { familiaDaBiblioteca, type Command, type Id, type Project } from '@hestia/model';
import { ambiente, INT, janela, montar, parede, perimetro, porta } from './fixtureCriticoRuim.ts';

/**
 * Apartamento 12 × 8 m com móveis BONS e RUINS para provar as regras de mobiliário:
 *  Quarto A: tudo certo (cama de casal com um criado de cada lado, guarda-roupa fora do arco da porta);
 *  Quarto B: cama de casal encostada na parede, a outra lateral com 0,42 m por causa da cômoda, e a cômoda no arco de giro da porta;
 *  Quarto C: 1,81 m de largura, não cabe cama de casal com circulação (sem móveis);
 *  Sala de estar: mesa de 1,60 m com folga em volta; Sala de jantar: mesa de 2,00 m a 0,15 m da parede.
 */
export const ESPERADO_MOVEIS = ['mob.bloqueia_porta', 'mob.circulacao_livre', 'mob.cama_casal_acesso', 'mob.mobiliabilidade_quarto'] as const;

const T = 'lv_0';

const componente = (id: Id, familyId: Id, x: number, y: number, o: { rotacao?: number; typeId?: Id; valores?: Record<string, number> } = {}): Command => ({
  type: 'addComponent',
  component: { id, kind: 'component', familyId, typeId: o.typeId ?? null, levelId: T, x, y, z: 0, rotation: o.rotacao ?? 0, mirrored: false, mark: '', ...(o.valores ? { values: o.valores } : {}) },
});

export function moveisCritico(): Project {
  const c: Command[] = [];
  for (const f of ['fam_cama', 'fam_comoda', 'fam_criado_mudo', 'fam_guarda_roupa_modulo', 'fam_mesa_jantar']) {
    const fam = familiaDaBiblioteca(f);
    if (fam) c.push({ type: 'upsertFamily', family: fam });
  }
  c.push(...perimetro(T, 'M', 12, 8));
  const par = (id: Id, a: [number, number], b: [number, number]): number => c.push(parede(id, T, a, b, INT));
  par('M-c1', [0, 3.6], [12, 3.6]);
  par('M-c2', [0, 4.8], [12, 4.8]);
  par('M-a', [4, 0], [4, 3.6]);
  par('M-b', [7.2, 0], [7.2, 3.6]);
  par('M-c', [9.1, 0], [9.1, 3.6]);
  par('M-d', [6.6, 4.8], [6.6, 8]);
  // portas na parede c1 (corre de x = 0 a 12: offset = x); A e B abrem para dentro do quarto
  c.push(
    porta('M-pA', 'M-c1', 'ot_p80', 0.55, { flipFacing: true }),
    porta('M-pB', 'M-c1', 'ot_p80', 6.6, { flipFacing: true }),
    porta('M-pC', 'M-c1', 'ot_p80', 8.1),
    porta('M-pBanho', 'M-c1', 'ot_p80', 10.5),
    porta('M-pSala', 'M-c2', 'ot_p90', 2),
    porta('M-pJantar', 'M-c2', 'ot_p90', 11.2),
    porta('M-pRua', 'M-L', 'ot_p90', 3.8),
  );
  // janelas: S corre de x = 12 a 0 (offset = 12 − x); N de 0 a 12
  c.push(
    janela('M-jA', 'M-S', 'ot_j200', 10),
    janela('M-jB', 'M-S', 'ot_j120', 6.4),
    janela('M-jC', 'M-S', 'ot_j120', 3.85),
    janela('M-jBanho', 'M-S', 'ot_jg90', 1.5),
    janela('M-jSala', 'M-N', 'ot_j240', 3.5),
    janela('M-jJantar', 'M-N', 'ot_j200', 9.6),
  );
  c.push(
    ambiente('M-rA', T, 'Quarto A', 2, 1.8),
    ambiente('M-rB', T, 'Quarto B', 5.6, 1.8),
    ambiente('M-rC', T, 'Quarto C', 8.15, 1.8),
    ambiente('M-rBanho', T, 'Banho', 10.5, 1.8),
    ambiente('M-rCorr', T, 'Hall e corredor', 6, 4.2),
    ambiente('M-rSala', T, 'Sala de estar', 3.6, 6.4),
    ambiente('M-rJantar', T, 'Sala de jantar', 9.6, 6.4),
  );
  // móveis
  c.push(
    componente('M-camaA', 'fam_cama', 1.91, 1.6, { typeId: 'casal' }),
    componente('M-criadoA1', 'fam_criado_mudo', 1.4, 3.13),
    componente('M-criadoA2', 'fam_criado_mudo', 3.3, 3.13),
    componente('M-guardaA', 'fam_guarda_roupa_modulo', 1.9, 0.67, { rotacao: Math.PI, valores: { L: 1800, P: 600, A: 2400 } }),
    componente('M-camaB', 'fam_cama', 4.1, 1.6, { typeId: 'casal' }),
    componente('M-comodaB', 'fam_comoda', 5.9, 2.45, { valores: { L: 1000, P: 550 } }),
    componente('M-mesaSala', 'fam_mesa_jantar', 2, 5.9, { typeId: 'mesa160' }),
    componente('M-mesaJantar', 'fam_mesa_jantar', 8, 5, { typeId: 'mesa200' }),
  );
  return montar(c, 'Apartamento com móveis (teste do crítico)');
}
