import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/* Gerador de mesa de alto padrão: bases, tampos, junções, extensão e avisos construtivos. */

const biblioteca = (id: string): Familia | undefined => familiaDaBiblioteca(id);
const FAM = familiaDaBiblioteca('fam_gerador_mesa')!;

function resolver(tipo: string | undefined, valores: Record<string, Valor> = {}): ReturnType<typeof resolverFamilia> {
  const r = resolverFamilia(FAM, { ...(tipo === undefined ? {} : { tipoId: tipo }), valores, biblioteca });
  expect(r.erros).toEqual([]);
  return r;
}

interface Caixa { min: number[]; max: number[] }

function caixa(r: ReturnType<typeof resolverFamilia>, filtro: (id: string) => boolean, zMax?: number): Caixa {
  const corpos = (r.corpos ?? []).filter((c) => filtro(c.id));
  expect(corpos.length).toBeGreaterThan(0);
  const m = malhaDosCorpos(corpos).solidas;
  const c: Caixa = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  for (let v = 0; v < m.positions.length / 3; v++) {
    const z = m.positions[v * 3 + 2]!;
    if (zMax !== undefined && z > zMax) continue;
    for (let a = 0; a < 3; a++) {
      c.min[a] = Math.min(c.min[a]!, m.positions[v * 3 + a]!);
      c.max[a] = Math.max(c.max[a]!, m.positions[v * 3 + a]!);
    }
  }
  return c;
}

const ids = (r: ReturnType<typeof resolverFamilia>): string[] => (r.corpos ?? []).map((c) => c.id);

describe('mesa: todos os modelos resolvem, com o tampo na altura certa', () => {
  for (const t of FAM.tipos) {
    it(`${t.id}: sem erro, com tampo e base e topo em A`, () => {
      const r = resolver(t.id);
      const lista = r.corpos ?? [];
      expect(lista.length).toBeGreaterThan(4);
      const A = (typeof t.valores.A === 'number' ? t.valores.A : 750) / 1000;
      const tampo = caixa(r, (id) => id.startsWith('tampo') && !id.includes('Bisel') && !id.includes('Guardada'));
      expect(tampo.max[2]!).toBeCloseTo(A, 2);
      const todos = caixa(r, () => true);
      expect(todos.min[2]!).toBeGreaterThanOrEqual(-1e-6);
      for (const v of [...todos.min, ...todos.max]) expect(Number.isFinite(v)).toBe(true);
    });
  }
});

describe('mesa: base com saia, espiga, taco de canto e fixação do tampo', () => {
  const r = resolver('jantar_classica');
  it('a perna cônica afina só nas faces de dentro: a face de fora fica a prumo', () => {
    const pe = (id: string, z: number): Caixa => caixa(r, (x) => x === id, z);
    const embaixo = pe('pernaConica1', 0.001);
    const topo = caixa(r, (x) => x === 'pernaConica1');
    expect(embaixo.min[0]!).toBeCloseTo(topo.min[0]!, 3);
    expect(embaixo.min[1]!).toBeCloseTo(topo.min[1]!, 3);
    expect(embaixo.max[0]! - embaixo.min[0]!).toBeLessThan((topo.max[0]! - topo.min[0]!) * 0.7);
  });
  it('a saia fica recuada da face de fora da perna e as espigas entram nas pernas', () => {
    const perna = caixa(r, (x) => x === 'pernaConica1');
    const saia = caixa(r, (x) => x === 'aventalFCorpo');
    expect(saia.min[1]!).toBeGreaterThan(perna.min[1]! + 0.008);
    const espiga = caixa(r, (x) => x === 'espigaF');
    expect(espiga.min[0]!).toBeLessThan(saia.min[0]! - 0.02);
    expect(espiga.min[0]!).toBeGreaterThan(perna.min[0]!);
  });
  it('tem 4 tacos de canto, grampos em Z com furo oblongo e tampo com travessas de topo', () => {
    const l = ids(r);
    for (const n of ['1', '2', '3', '4']) expect(l).toContain(`tacoCanto${n}`);
    expect(l).toContain('grampoF1F');
    expect(l).toContain('travessaTopoE');
    expect(l).toContain('tabuaMacica');
  });
  it('na vista explodida as pernas se afastam e os rasgos aparecem', () => {
    const e = resolver('explodida_juncoes');
    const fechada = resolver('mesa_jantar');
    const a = caixa(e, (x) => x === 'pernaConica1');
    const b = caixa(fechada, (x) => x === 'pernaConica1');
    expect(a.min[0]!).toBeLessThan(b.min[0]! - 0.05);
    expect(ids(e)).toContain('rasgoF1');
    expect(ids(fechada)).not.toContain('rasgoF1');
  });
});

describe('mesa: bases de cavalete, pedestal e metálicas', () => {
  it('cavalete em A tem pés inclinados, travessa longitudinal e cunhas', () => {
    const r = resolver('jantar_cavalete_A');
    const l = ids(r);
    expect(l).toContain('posteA1a');
    expect(l).toContain('travessaLong');
    expect(l).toContain('cunha1');
    const pe = caixa(r, (x) => x === 'posteA1a');
    expect(pe.max[2]! - pe.min[2]!).toBeGreaterThan(0.5);
    expect(pe.max[1]! - pe.min[1]!).toBeGreaterThan(0.05);
  });
  it('cavalete em I não tem pés em A e a cunha pode sair', () => {
    const r = resolver('jantar_cavalete', { cunha: false });
    expect(ids(r)).toContain('posteI1');
    expect(ids(r)).not.toContain('posteA1a');
    expect(ids(r)).not.toContain('cunha1');
  });
  it('pedestal tem coluna, pé e prato de apoio; o duplo tem duas colunas e travessa', () => {
    const p = resolver('pedestal_pedra');
    expect(ids(p)).toEqual(expect.arrayContaining(['colunaCil', 'peDisco', 'pratoApoio', 'chapaFixPed']));
    const d = resolver('pedestal_oval_duplo');
    expect(ids(d)).toEqual(expect.arrayContaining(['colunaDup1', 'colunaDup2', 'travessaDup']));
    const e = resolver('pedestal_pedra', { pePedestal: 'estrela', colunaPedestal: 'torneada' });
    expect(ids(e)).toEqual(expect.arrayContaining(['peEstrela3', 'colunaTorn']));
  });
  it('base em X: as diagonais cruzam de um canto ao outro do quadro e há solda, sapatas e chapa de fixação', () => {
    const r = resolver('jantar_x_vidro');
    const a = caixa(r, (x) => x === 'xDiag1a');
    const b = caixa(r, (x) => x === 'xDiag1b');
    for (const d of [a, b]) {
      expect(d.max[1]! - d.min[1]!).toBeGreaterThan(0.4);
      expect(d.max[2]! - d.min[2]!).toBeGreaterThan(0.4);
    }
    expect(ids(r)).toEqual(expect.arrayContaining(['xSolda1', 'xSapata1f', 'chapaFixa', 'xLong']));
  });
  it('trapézio, esqui e U trazem sapatas, soldas e chapas; chapa dobrada afina a seção', () => {
    for (const t of ['jantar_trapezio_pedra', 'jantar_esqui', 'escritorio_u']) {
      const l = ids(resolver(t));
      expect(l.some((x) => x.includes('Sapata')), t).toBe(true);
      expect(l.some((x) => x.includes('Solda')), t).toBe(true);
      expect(l).toContain('chapaFixa');
    }
    const tubo = caixa(resolver('escritorio_u'), (x) => x === 'uPerna1f');
    const chapa = caixa(resolver('escritorio_chapa'), (x) => x === 'uPerna1f');
    expect(chapa.max[0]! - chapa.min[0]!).toBeLessThan((tubo.max[0]! - tubo.min[0]!) / 3);
  });
  it('as estruturas metálicas ficam sob o tampo e dentro do seu balanço', () => {
    const r = resolver('jantar_x_vidro');
    const base = caixa(r, (x) => x.startsWith('x') || x.startsWith('chapaFix'));
    expect(base.max[2]!).toBeLessThanOrEqual(0.75 - 0.012 + 1e-6);
    expect(base.min[0]!).toBeGreaterThanOrEqual(0.25 - 0.045);
  });
});

describe('mesa: tampos', () => {
  it('pedra e vidro usam a espessura real e materiais da biblioteca única', () => {
    const p = resolver('pedestal_pedra');
    const tp = (p.corpos ?? []).find((c) => c.id.startsWith('tampoRedCorpo'))!;
    expect(tp.material).toBe('comp_calacatta');
    const caixaP = caixa(p, (x) => x.startsWith('tampoRedCorpo'));
    expect(caixaP.max[2]! - caixaP.min[2]!).toBeCloseTo(0.025, 3);
    const v = resolver('jantar_x_vidro');
    const cv = caixa(v, (x) => x.startsWith('tampoRet'));
    expect(cv.max[2]! - cv.min[2]!).toBeCloseTo(0.012, 3);
    expect((v.corpos ?? []).find((c) => c.id.startsWith('tampoRetCorpo'))!.material).toBe('comp_vidro_incolor');
  });
  it('a borda faca tem faixa de cima e bisel recuado; a engrossada acrescenta um anel sob o tampo', () => {
    const f = resolver('jantar_esqui');
    expect(ids(f)).toEqual(expect.arrayContaining(['tampoRetCorpoFacaTopo', 'tampoRetCorpoFacaBisel']));
    // Na face de baixo o bisel recua da borda (a faixa de cima tem o comprimento todo).
    const bisel = caixa(f, (x) => x === 'tampoRetCorpoFacaBisel', 0.75 - 0.036 + 0.001);
    const topo = caixa(f, (x) => x === 'tampoRetCorpoFacaTopo');
    expect(bisel.max[0]! - bisel.min[0]!).toBeLessThan(topo.max[0]! - topo.min[0]! - 0.02);
    const e = resolver('jantar_trapezio_pedra');
    const anel = caixa(e, (x) => x === 'bordaEngrossadaPed');
    expect(anel.min[2]!).toBeLessThan(0.75 - 0.025);
  });
  it('maciço: tábuas alternadas em outra tonalidade e travessas de topo; lâmina: fita de borda', () => {
    const m = resolver('jantar_classica');
    // Mesmo material e mesma cor em todas as tábuas; só o deslocamento do veio muda, pelo índice.
    const tabuas = (m.corpos ?? []).filter((c) => c.id === 'tabuaMacica');
    expect(tabuas.length).toBeGreaterThanOrEqual(5);
    expect(new Set(tabuas.map((c) => c.material))).toEqual(new Set(['comp_nogueira']));
    expect(tabuas.every((c) => c.variarVeio === 'tabuas')).toBe(true);
    expect(new Set(tabuas.map((c) => c.indice)).size).toBe(tabuas.length);
    const travessa = (m.corpos ?? []).find((c) => c.id === 'travessaTopoE')!;
    expect(travessa.variarVeio).toBe('cruzado');
    expect(travessa.material).toBe('comp_nogueira');
    const l = resolver('escritorio_u');
    expect(ids(l)).toContain('fitaBorda');
  });
});

describe('mesa extensível', () => {
  it('fechada guarda a folha dobrada; aberta, as metades se afastam e a folha central fecha o vão', () => {
    const fechada = resolver('extensivel_borboleta');
    const aberta = resolver('extensivel_borboleta_aberta');
    expect(ids(fechada)).toContain('folhaGuardada');
    expect(ids(fechada)).not.toContain('tampoFolhaCentral');
    expect(ids(aberta)).toContain('tampoFolhaCentral');
    const total = caixa(aberta, (x) => x.startsWith('tampoMetade') || x.startsWith('tampoFolha'));
    expect(total.max[0]! - total.min[0]!).toBeCloseTo(1.4 + 0.45, 2);
    const totalF = caixa(fechada, (x) => x.startsWith('tampoMetade'));
    expect(totalF.max[0]! - totalF.min[0]!).toBeCloseTo(1.4, 2);
    const av = resolver('extensivel_avulsos');
    const t = caixa(av, (x) => x.startsWith('tampoPrincipal') || x.startsWith('tampoAvulso'));
    expect(t.max[0]! - t.min[0]!).toBeCloseTo(1.6 + 0.6, 2);
    expect(ids(aberta).some((x) => x.startsWith('corredica'))).toBe(true);
  });
});

describe('mesa: avisos e regras automáticas', () => {
  const aviso = (r: ReturnType<typeof resolverFamilia>, id: string): number => Number((r.env as Record<string, unknown>)[id]);
  it('o padrão de jantar não dispara aviso de altura nem de vão; a altura de 800 mm sim', () => {
    const ok = resolver('mesa_jantar');
    expect(aviso(ok, 'avisoAltura')).toBe(0);
    expect(aviso(ok, 'avisoVao')).toBe(0);
    expect(aviso(resolver('mesa_jantar', { A: 800 }), 'avisoAltura')).toBe(1);
    expect(aviso(resolver('mesa_jantar', { A: 700 }), 'avisoAltura')).toBe(1);
  });
  it('saia alta demais fecha o vão livre (menos de 620 mm do piso)', () => {
    expect(aviso(resolver('mesa_jantar', { alturaSaia: 160 }), 'avisoVao')).toBe(1);
  });
  it('lugares: 600 mm por pessoa', () => {
    expect(aviso(resolver('mesa_jantar', { lugares: 8 }), 'avisoLugares')).toBe(1);
    expect(aviso(resolver('mesa6', { lugares: 8 }), 'avisoLugares')).toBe(0);
  });
  it('balanço, vidro fino, pedra fina e extensão fora do retangular', () => {
    expect(aviso(resolver('mesa_jantar', { balanco: 420 }), 'avisoBalanco')).toBe(1);
    expect(aviso(resolver('jantar_x_vidro', { espVidro: 8 }), 'avisoVidro')).toBe(1);
    expect(aviso(resolver('pedestal_pedra', { extensivel: 'borboleta' }), 'avisoExtensao')).toBe(1);
    expect(aviso(resolver('jantar_trapezio_pedra', { bordaEspecial: 'nenhuma', espPedra: 20 }), 'avisoPedra')).toBe(1);
  });
  it('mesas de centro, lateral e bancada usam alturas próprias sem aviso', () => {
    for (const t of ['centro_pedra', 'lateral_redonda', 'bancada_alta', 'escritorio_u']) {
      expect(aviso(resolver(t), 'avisoAltura'), t).toBe(0);
    }
  });
});

describe('mesa: materiais por parte, todos da biblioteca única', () => {
  it('cada parte lê o seu parâmetro de material e os metais novos existem na biblioteca', () => {
    const mats = new Set((resolver('jantar_trapezio_pedra').corpos ?? []).map((c) => c.material));
    expect(mats.has('comp_preto_sg')).toBe(true);
    expect(mats.has('comp_laton')).toBe(true);
    expect(mats.has('comp_grafite')).toBe(true);
    for (const id of ['comp_aco_preto_fosco', 'comp_inox_escovado', 'comp_laton']) {
      const op = FAM.parametros.find((p) => p.id === 'acabMetal')!.opcoes!.map((o) => String(o.valor));
      expect(op.concat(FAM.parametros.find((p) => p.id === 'acabPes')!.opcoes!.map((o) => String(o.valor)))).toContain(id);
    }
  });
});
