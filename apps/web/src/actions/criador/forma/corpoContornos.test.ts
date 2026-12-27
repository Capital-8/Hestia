/** Provas sintéticas do corpo pelos contornos: forma conhecida recuperada, malha fechada e recortes na superfície. */
import { describe, expect, it } from 'vitest';
import { bancada } from '../apoioTeste.ts';
import { solidosDe } from '../geometria.ts';
import { gerarSuperficie } from './corpoContornos.ts';
import { lerContornos, montar, volume } from './montagem.ts';
import type { Triangulos } from './malha3d.ts';
import type { V2, V3 } from './linear.ts';
import { bordas, casca, faces, preparar, projecaoDe, projecaoDoEixo } from './recorte.ts';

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

type Malha = { posicoes: number[]; indices: number[] };

/** A malha gravada (com vértices repetidos nas quinas) fecha quando se juntam os de mesma posição. */
function soldada(f: Malha): boolean {
  const ids = new Map<string, number>();
  const v = f.indices.map((i) => {
    const k = f.posicoes.slice(i * 3, i * 3 + 3).join();
    return ids.get(k) ?? (ids.set(k, ids.size), ids.size - 1);
  });
  const usos = new Map<string, number>();
  for (let t = 0; t < v.length; t += 3) {
    const f3 = [v[t]!, v[t + 1]!, v[t + 2]!];
    if (new Set(f3).size < 3) continue;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [f3[k]!, f3[(k + 1) % 3]!];
      const e = a < b ? `${a}-${b}` : `${b}-${a}`;
      usos.set(e, (usos.get(e) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...usos.values()].every((n) => n === 0);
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
    // O corpo com vãos é uma casca fechada: nenhuma aresta solta.
    for (const c of r.corpos.filter((x) => x.montada.forma.tipo === 'malha')) expect(soldada(c.montada.forma as Malha), c.id).toBe(true);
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

  /** Distância 2D de um ponto à linha fechada pedida. */
  const ateALinha = (q: V2, l: readonly V2[]): number =>
    Math.min(...l.map((a, i) => {
      const b = l[(i + 1) % l.length]!;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
    }));
  const janela: V2[] = [[-310, 330], [-40, 300], [290, 345], [215, 500], [60, 455], [-190, 505]];
  const curvo = gerarSuperficie(lerContornos(elipsoide));
  // Caixa reta (faces planas) e a mesma com quinas vivas na seção, para o recorte passar de uma face à outra.
  const reta = gerarSuperficie(lerContornos({ topo: [[-1000, 600], [1000, 600]], base: [[-1000, 0], [1000, 0]], meiaLargura: [[-1000, 400], [1000, 400]], secoes: [{ pontos: [[0, 0], [1, 0, 1], [1, 1, 1], [0, 1]] }], centroX: 400 }));
  // Topo com um vale: a superfície dobra para dentro bem no meio do recorte.
  const vale = gerarSuperficie(lerContornos({ topo: [[-1000, 500], [-250, 480], [0, 380, 1], [250, 480], [1000, 500]], base: [[-1000, 0], [1000, 0]], meiaLargura: [[-1000, 400], [1000, 400]], arredondamento: 0.2, centroX: 400 }));
  it.each([
    ['sobre uma dobra para dentro', vale, projecaoDe([0, 0.35, -1]), [[150, -200], [650, -180], [620, 190], [180, 210]] as V2[]],
    ['plano (lado de uma caixa)', reta, projecaoDoEixo('x', 1), janela],
    ['curvo (elipsoide)', curvo, projecaoDoEixo('x', 1), janela],
    ['passando pela quina de cima', reta, projecaoDe([-1, 0, -1]), [[-300, -260], [300, -280], [260, -30], [-280, -50]] as V2[]],
  ])('corta a malha na linha pedida (a menos de 1 mm), fechada e sem retalho: %s', (_n, original, pr, linha) => {
    const m: Triangulos = { p: original.p.map((p): V3 => [...p]), t: original.t.map((f) => [...f]) };
    preparar(m, original, linha, pr);
    const escolhidas = faces(m, original, linha, pr);
    expect(escolhidas.size).toBeGreaterThan(2);
    expect(fechada(m)).toBe(true);
    expect(Math.abs(volume(m) - volume(original)) / volume(original)).toBeLessThan(1e-6);
    const borda = bordas(m, escolhidas);
    for (const [a, b] of borda) {
      for (const k of [0, 0.5]) {
        const p = [0, 1, 2].map((d) => m.p[a]![d]! + (m.p[b]![d]! - m.p[a]![d]!) * k) as V3;
        expect(ateALinha(pr.projetar(p)!, linha) * pr.mmPorUnidade).toBeLessThan(1);
      }
    }
    // Uma região só: a borda é um laço único.
    const proximo = new Map(borda);
    let v = borda[0]![0];
    let passos = 0;
    do {
      v = proximo.get(v)!;
      passos++;
    } while (v !== borda[0]![0] && passos <= borda.length);
    expect(passos).toBe(borda.length);
    // E a casca que sobra com o vão, mais a peça, não têm face solta: cada uma fecha sozinha.
    expect(fechada(casca(m, escolhidas, -0.5, 4))).toBe(true);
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

  it('a resposta diz o que ficou de fora; o erro diz que a peça principal não foi criada', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Concha', largura: 800, altura: 600, profundidade: 2000 });
    const spec = { ...elipsoide, topo: elipsoide.topo.map(([y, z]) => [y! + 1000, z!]), base: elipsoide.base.map(([y, z]) => [y! + 1000, z!]), meiaLargura: elipsoide.meiaLargura.map(([y, x]) => [y! + 1000, x!]) };
    const fora = { id: 'longe', tipo: 'peca', eixo: 'z', pontos: [[3000, 3000], [3200, 3000], [3200, 3200]] };
    const r = await b.chamar<{ atencao: string; naoCriados: { id: string; motivo: string }[] }>('criador.contornos', { ...spec, recortes: [fora] });
    expect(r.naoCriados).toEqual([{ id: 'corpo_longe', motivo: expect.stringContaining('não caiu no corpo') }]);
    expect(r.atencao).toMatch(/NÃO foram criados/);
    await expect(b.chamar('criador.contornos', { ...spec, id: 'outro', recortes: [{ id: 'x', tipo: 'errado' }] })).rejects.toThrow(/nada foi gravado, o corpo "outro" NÃO foi criado/);
    expect(b.familia().corpos!.map((c) => c.id)).not.toContain('outro');
  });

  it('seção côncava dada como contorno inteiro (concha em U) continua côncava', () => {
    const u = [[-450, 0], [450, 0], [450, 400], [380, 420], [330, 150], [-330, 150], [-380, 420], [-450, 400]];
    const caixa = { id: 'c', topo: [[0, 420], [800, 420]], base: [[0, 0], [800, 0]], meiaLargura: [[0, 450], [800, 450]], centroX: 450, secoes: [{ pontos: u.map(([x, z]) => [x! + 450, z!]) }], pontosSecao: 32 };
    const s = gerarSuperficie(lerContornos(caixa as never));
    const meio = s.p.filter((p) => Math.abs(p[1] - 400) < 30 && Math.abs(p[0] - 450) < 1).map((p) => p[2]);
    expect(Math.max(...meio)).toBeGreaterThan(140);
    expect(Math.max(...meio)).toBeLessThan(160);
    const borda = s.p.filter((p) => Math.abs(p[1] - 400) < 30 && Math.abs(p[0] - 450) > 250 && Math.abs(p[0] - 450) < 300).map((p) => p[2]);
    expect(Math.max(...borda)).toBeLessThan(165);
    // A tampa da ponta não atravessa o vão entre os braços.
    const tampa = s.t.map((f) => [0, 1, 2].map((d) => f.reduce((v, i) => v + s.p[i]![d]!, 0) / 3)).filter((c) => c[1]! < 0.5 && Math.abs(c[0]! - 450) < 250);
    expect(Math.max(...tampa.map((c) => c[2]!))).toBeLessThan(165);
    expect(volume(s)).toBeGreaterThan(0);
  });

  it('arco traçado fora do eixo do corpo sai com um pico só, sem vale no meio; vivo segue a borda da face', () => {
    const arco = Array.from({ length: 25 }, (_, i) => [616 - 370 * Math.cos((Math.PI * i) / 24), 340 + 520 * Math.sin((Math.PI * i) / 24)]);
    const spec = { id: 'e', centroX: 490, topo: [[600, 860], [800, 860]], base: [[600, 340], [800, 340]], meiaLargura: [[600, 370], [800, 370]], secoes: [{ pontos: arco, suave: true }], pontosSecao: 40 };
    const s = gerarSuperficie(lerContornos(spec as never));
    const anel = s.p.slice(0, 80).filter((p) => p[2] > 600).sort((a, b) => a[0] - b[0]);
    const eixo = anel.filter((p) => Math.abs(p[0] - 490) < 40).map((p) => p[2]);
    expect(Math.min(...eixo)).toBeGreaterThan(Math.max(...anel.map((p) => p[2])) - 8);
    // Sobe até o meio e desce: nenhum mínimo local.
    const z = anel.map((p) => p[2]);
    const topo = z.indexOf(Math.max(...z));
    for (let i = 1; i <= topo; i++) expect(z[i]!).toBeGreaterThan(z[i - 1]! - 1);
    for (let i = topo + 1; i < z.length; i++) expect(z[i]!).toBeLessThan(z[i - 1]! + 1);
    // Meia seção suave: no eixo o topo sai horizontal, sem bico.
    const meia = { ...spec, centroX: 0, secoes: [{ suave: true, pontos: [[0, 0], [0.9, 0], [1, 0.6], [0.7, 0.95], [0.4, 0.99], [0, 1]] }] };
    const alto = gerarSuperficie(lerContornos(meia as never)).p.slice(0, 80).filter((p) => p[2] > 600).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]));
    expect(alto[0]![2] - alto.find((p) => Math.abs(p[0]) > 20)![2]).toBeLessThan(2);
    const vivo = montar({ ...spec, recortes: [{ id: 'vivo', tipo: 'friso', face: 'frente', diametro: 12 }] } as never).corpos.find((c) => c.id === 'e_vivo')!;
    const caminho = (vivo.montada.forma as unknown as { caminho: { pontos: string[][]; fechado: boolean } }).caminho;
    expect(caminho.fechado).toBe(true);
    for (const p of caminho.pontos) expect(Math.abs(Number(p[1]) - 600)).toBeLessThan(0.01);
    const u = montar({ ...spec, arredondarFrente: 50, recortes: [{ id: 'u', tipo: 'friso', face: 'frente', aberto: true, diametro: 12 }] } as never).corpos.find((c) => c.id === 'e_u')!;
    const aberto = (u.montada.forma as unknown as { caminho: { pontos: string[][]; fechado?: boolean } }).caminho;
    expect(aberto.fechado).toBeUndefined();
    const [ini, fim] = [aberto.pontos[0]!, aberto.pontos[aberto.pontos.length - 1]!];
    expect(Math.max(Number(ini[2]), Number(fim[2]))).toBeLessThan(400);
    expect(Math.abs(Number(ini[0]) - Number(fim[0]))).toBeGreaterThan(200);
    expect(Math.min(...caminho.pontos.map((p) => Number(p[2])))).toBeLessThan(345);
  });
});
