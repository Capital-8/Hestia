import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isBeam, migrateProject, type Beam, type Project } from '@hestia/model';
import { marcasDeExibicao } from './marcas.ts';
import { detalharViga } from './viga.ts';
import { montarContextoViga } from './vigaContexto.ts';

const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto.project ?? bruto) as Project;
const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const vigas = Object.values(vitrine.elements).filter((e): e is Beam => !!e && isBeam(e));

describe('nome do apoio na elevação da viga', () => {
  it('fica junto do próprio pilar, nunca na ponta livre nem ao lado de outro apoio', () => {
    const marcas = marcasDeExibicao(vitrine);
    const problemas: string[] = [];
    let conferidos = 0;
    for (const viga of vigas) {
      const c = montarContextoViga(vitrine, viga.id, PT);
      const elevacao = detalharViga(vitrine, viga.id, PT)?.desenhos.find((d) => d.id === 'elevacao');
      if (!c || !elevacao) continue;
      const apoios = [...c.apoios, ...c.intermediarios];
      const marcos = [0, c.q.L, ...apoios.map((a) => a.s)];
      for (const a of apoios) {
        const rotulos = elevacao.lista.labels.filter((l) => l.text === a.nome);
        if (!a.nome) continue;
        conferidos++;
        const ok = rotulos.some((l) => marcos.every((s) => Math.abs(s - a.s) < 0.02 || Math.abs(l.at.x - a.s) < Math.abs(l.at.x - s)));
        if (!ok) problemas.push(`${marcas.get(viga.id) ?? viga.id}: ${a.nome} em ${rotulos.map((l) => l.at.x.toFixed(2)).join(',') || 'nenhum'} (apoio em ${a.s.toFixed(2)}, L ${c.q.L.toFixed(2)})`);
      }
    }
    expect(conferidos).toBeGreaterThan(50);
    expect(problemas).toEqual([]);
  });
});
