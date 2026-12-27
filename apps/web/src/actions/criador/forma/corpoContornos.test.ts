/** Provas sintéticas do corpo pelos contornos: forma conhecida recuperada, malha fechada e recortes na superfície. */
import { describe, expect, it } from 'vitest';
import { bancada } from '../apoioTeste.ts';
import { solidosDe } from '../geometria.ts';
import { gerarSuperficie } from './corpoContornos.ts';
import { lerContornos, montar, volume } from './montagem.ts';
import type { Triangulos } from './malha3d.ts';

/** Elipsoide de semieixos 400 × 1000 × 300 descrito só pelos três contornos. */
const ys = Array.from({ length: 21 }, (_, i) => -1000 * Math.cos((Math.PI * i) / 20));
const meio = (a: number, y: number): number => a * Math.sqrt(Math.max(0, 1 - (y / 1000) ** 2));
const elipsoide = {
  id: 'corpo',
  topo: ys.map((y) => [y, 300 + meio(300, y)]),
  base: ys.map((y) => [y, 300 - meio(300, y)]),
  meiaLargura: ys.map((y) => [y, meio(400, y)]),
  arredondamento: 1,
  centroX: 400,
};

/** Toda aresta tem exatamente duas faces, uma em cada sentido. */
function fechada(m: Triangulos): boolean {
  const usos = new Map<string, number>();
  for (const f of m.t) for (let k = 0; k < 3; k++) usos.set(`${f[k]}>${f[(k + 1) % 3]}`, (usos.get(`${f[k]}>${f[(k + 1) % 3]}`) ?? 0) + 1);
  return [...usos].every(([k, n]) => n === 1 && usos.get(k.split('>').reverse().join('>')) === 1);
}

describe('corpo pelos contornos', () => {
  const m = gerarSuperficie(lerContornos(elipsoide));
  it('é fechado, virado para fora, simétrico e reproduz a forma com menos de 1 % de erro', () => {
    expect(fechada(m)).toBe(true);
    const real = (4 / 3) * Math.PI * 400 * 1000 * 300;
    expect(Math.abs(volume(m) - real) / real).toBeLessThan(0.01);
    // Pontos do miolo no elipsoide: raio normalizado perto de 1.
    const erros = m.p.filter((p) => Math.abs(p[1]) < 800).map((p) => Math.abs(Math.hypot((p[0] - 400) / 400, p[1] / 1000, (p[2] - 300) / 300) - 1));
    expect(Math.max(...erros.filter((_, i) => i % 7 === 0))).toBeLessThan(0.02);
    for (const p of m.p) expect(m.p.some((q) => Math.abs(q[0] - (800 - p[0])) < 1e-6 && q[1] === p[1] && Math.abs(q[2] - p[2]) < 1e-6)).toBe(true);
  });

  it('quina do contorno continua quina e o trecho liso não ondula', () => {
    const c = lerContornos({ ...elipsoide, topo: [[0, 100], [400, 110], [500, 120, 1], [900, 500], [1500, 505]], base: [[0, 0], [1500, 0]], meiaLargura: [[0, 300], [1500, 300]] });
    const s = gerarSuperficie(c);
    const alto = s.estacoes.map((y) => Math.max(...s.p.filter((p) => p[1] === y).map((p) => p[2])));
    expect(s.estacoes).toContain(500);
    alto.forEach((z, i) => i && expect(z).toBeGreaterThanOrEqual(alto[i - 1]! - 0.01));
  });

  it('recortes: vidro vira vão com peça na superfície; friso assenta nela; fora do corpo avisa', () => {
    const r = montar({
      ...elipsoide,
      recortes: [
        { id: 'janela', tipo: 'vidro', eixo: 'x', lado: '+', pontos: [[-300, 330], [300, 330], [200, 500], [-200, 500]], espelhar: true },
        { id: 'fresta', tipo: 'friso', eixo: 'z', pontos: [[300, -500], [500, -500], [500, 500], [300, 500]] },
        { id: 'fora', tipo: 'peca', eixo: 'x', pontos: [[2000, 0], [2100, 0], [2100, 100]] },
      ],
    });
    expect(r.corpos.map((c) => c.id).sort()).toEqual(['corpo', 'corpo_fresta', 'corpo_janela', 'corpo_janela_m']);
    expect(r.avisos.join()).toContain('corpo_fora');
    const vidro = r.corpos.find((c) => c.id === 'corpo_janela')!.montada;
    const outro = r.corpos.find((c) => c.id === 'corpo_janela_m')!.montada;
    expect(vidro.origem![0]).toBeGreaterThan(600);
    expect(outro.origem![0]).toBeLessThan(200);
    // O vidro cobre a janela pedida em y e z (com a aba presa na parede).
    const f = vidro.forma as { profundidade: string; altura: string };
    expect(Number(f.profundidade)).toBeGreaterThan(590);
    expect(Number(f.profundidade)).toBeLessThan(700);
    expect(Number(f.altura)).toBeGreaterThan(165);
    expect(Number(f.altura)).toBeLessThan(260);
  });

  it('pela ação: grava no móvel, recorta depois e troca o recorte pelo id', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Concha', largura: 800, altura: 600, profundidade: 2000 });
    const spec = { ...elipsoide, topo: elipsoide.topo.map(([y, z]) => [y! + 1000, z!]), base: elipsoide.base.map(([y, z]) => [y! + 1000, z!]), meiaLargura: elipsoide.meiaLargura.map(([y, x]) => [y! + 1000, x!]) };
    const r = await b.chamar<{ caixa: { tamanho: number[] } }>('criador.contornos', { ...spec, material: 'comp_grafite' });
    r.caixa.tamanho.forEach((v, d) => expect(Math.abs(v - [800, 2000, 600][d]!)).toBeLessThan(8));
    const corte = { corpo: 'corpo', recortes: [{ id: 'tampa', tipo: 'peca', eixo: 'z', pontos: [[300, 700], [500, 700], [500, 1300], [300, 1300]], material: 'comp_carvalho' }] };
    await b.chamar('criador.recorte', corte);
    await b.chamar('criador.recorte', corte);
    expect(b.familia().corpos!.map((c) => c.id)).toEqual(['corpo', 'corpo_tampa']);
    await b.chamar('criador.recorte', { corpo: 'corpo', remover: ['tampa'] });
    expect(b.familia().corpos!.map((c) => c.id)).toEqual(['corpo']);
    expect(solidosDe(b.familia()).erros).toEqual([]);
  });
});
