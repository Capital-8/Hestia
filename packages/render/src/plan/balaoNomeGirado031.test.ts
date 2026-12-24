import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveLevel } from '@hestia/engine';
import { migrateProject, planOf, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildPlanDrawListPapel } from './build.ts';
import { tonsDaDisciplinaNoDesenho } from './disciplinaNoDesenho.ts';
import { rotulosDosAmbientesNoNivel } from './rooms.ts';
import { LIGHT } from './types.ts';

/* Os balões das chamadas desviam do nome de ambiente como ele é desenhado: também quando está girado (modelo do julgamento). */

const CAMINHO = join(homedir(), 'hestia-tools', 'julg-eletrica-031', 'ferr2', 'com-folhas.hestia.json');
const ESCALA = 75;

describe.skipIf(!existsSync(CAMINHO))('balão do preventivo × nome de ambiente girado', () => {
  it.each([['lv_0', 'pv_d908c9695'], ['lv_1', 'pv_4004ba107']])('nenhum balão cai sobre nome de ambiente (%s)', (levelId, planId) => {
    const bruto = JSON.parse(readFileSync(CAMINHO, 'utf8')) as { project?: Project };
    const p = migrateProject(bruto.project ?? bruto) as Project;
    const plano = planOf(p, levelId, planId);
    const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline!, { discipline: plano.discipline!, tones: plano.tones ?? {} });
    const lista = buildPlanDrawListPapel({
      project: p, levelId, planId, resolved: resolveLevel(p, levelId, new Map()), below: null,
      ...(tons.hidden.size > 0 ? { hidden: tons.hidden } : {}),
      ...(tons.halftone.size > 0 ? { halftone: tons.halftone } : {}),
      apresentacoes: tons.apresentacoes,
      viewport: { cx: 10, cy: 20, zoom: 1, width: 4000, height: 4000 },
      theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false, lang: 'pt',
      escalaPapel: ESCALA,
    } as Parameters<typeof buildPlanDrawListPapel>[0]);
    const nomes = [...rotulosDosAmbientesNoNivel(p, levelId, ESCALA, 'pt').values()];
    const baloes = lista.labels.filter((l) => l.center === true && /^\d{1,2}$/.test(l.text));
    expect(baloes.length).toBeGreaterThan(0);
    // Balão de raio 2,5 mm de papel em torno do número.
    const raio = (2.5 * ESCALA) / 1000;
    const sobre = baloes.flatMap((b) => nomes
      .filter((n) => b.at.x + raio > n.caixa.x0 && b.at.x - raio < n.caixa.x1 && b.at.y + raio > n.caixa.y0 && b.at.y - raio < n.caixa.y1)
      .map((n) => `${b.text} × ${n.linhas[0]}`));
    expect(sobre).toEqual([]);
  });
});
