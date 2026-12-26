import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isComponent, migrateProject, type Project } from '@hestia/model';
import { conferirEletrica, ehConduto, type Falha, type MotivoDeFalha } from './conferirEletrica.ts';

/* Aceite da elétrica da casa-vitrine: nenhum trecho solto no ar, em vão, desligado ou em curva fechada demais. */

const ler = (nome: string): Project => migrateProject(JSON.parse(readFileSync(new URL(`../../../modelos/${nome}.hestia.json`, import.meta.url), 'utf8')));
const casa = ler('casa-vitrine-eletrica');
const estrutural = ler('casa-vitrine-estrutural');

const contar = (falhas: readonly Falha[]): Partial<Record<MotivoDeFalha, number>> => {
  const out: Partial<Record<MotivoDeFalha, number>> = {};
  for (const f of falhas) out[f.motivo] = (out[f.motivo] ?? 0) + 1;
  return out;
};

describe('aceite da elétrica da casa-vitrine', () => {
  const falhas = conferirEletrica(casa, estrutural);
  const n = contar(falhas);

  it('não tem trecho no ar, em vão, em revestimento, desligado, sem fio, apertado nem acima da ocupação', () => {
    const proibidos: MotivoDeFalha[] = ['no_ar', 'em_vao', 'em_revestimento', 'sem_caminho', 'ponta_solta', 'pontas_afastadas', 'sem_fio', 'ocupacao', 'curvatura'];
    expect(falhas.filter((f) => proibidos.includes(f.motivo))).toEqual([]);
  });

  it('falha quando um trecho é posto fora de propósito', () => {
    const c = Object.values(casa.elements).filter(isComponent).find((e) => ehConduto(e) && e.levelId === 'lv_0' && e.z > 2.9)!;
    const fora = { ...casa, elements: { ...casa.elements, [c.id]: { ...c, z: c.z - 1.2 } } };
    const novas = conferirEletrica(fora, estrutural).filter((f) => f.id === c.id).map((f) => f.motivo);
    expect(novas).toContain('pontas_afastadas');
    expect(novas.some((m) => m === 'no_ar' || m === 'em_vao')).toBe(true);
  });
});
