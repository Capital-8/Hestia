import { createEmptyProject, makeBeam, makeColumn, type ArmaduraDef } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { cmDe, ESTILO_DESENHO_DETALHAMENTO, ORDEM_CAMADAS } from './estilo.ts';
import { detalharViga } from './viga.ts';
import { projetoDeTeste, VIGAS_TESTE } from './projetoTeste.helper.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const projeto = projetoDeTeste();
// Os textos numéricos seguem o idioma (vírgula decimal, exceto em inglês); os testes de formato usam inglês (ponto).
const EN = { lang: 'en' as const };
const det = (id: string, o: object = EN) => detalharViga(projeto, id, o);
const des = (id: string, d: string): DesenhoDetalhe => det(id).desenhos.find((x) => x.id === d)!;
const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);

describe('detalharViga: conjunto de desenhos', () => {
  it('toda viga tem elevação, cortes A e B, ganchos e simbologia, com título e escala', () => {
    for (const v of VIGAS_TESTE) {
      const d = det(v.id);
      const ids = d.desenhos.map((x) => x.id);
      expect(ids).toContain('elevacao');
      expect(ids).toContain('corte-A');
      expect(ids).toContain('ganchos');
      expect(ids).toContain('simbologia');
      expect(d.marca).toBe(v.marca);
      const el = d.desenhos.find((x) => x.id === 'elevacao')!;
      expect(el.titulo).toBe(v.marca);
      expect(el.textoEscala).toBe('SCALE 1:50');
      expect(textos(el)).toContain('SCALE 1:50');
      expect(des(v.id, 'corte-A').textoEscala).toBe('SCALE 1:25');
      expect(textos(des(v.id, 'corte-A'))).toContain('SECTION A-A');
    }
  });

  it('barra dobrada (com pernas) ganha o desenho desdobrado; a reta não', () => {
    const ids = det('v1').desenhos.map((x) => x.id);
    expect(ids).toContain('forma-N2');
    expect(ids).toContain('forma-N3');
    // Um detalhe de dobramento para cada posição distinta, inclusive a barra reta.
    expect(ids).toContain('forma-N1');
  });

  it('id que não é viga ou viga sem armadura não gera desenho', () => {
    expect(detalharViga(projeto, 'c_v1_a').desenhos).toHaveLength(0);
    expect(detalharViga(projeto, 'nao-existe').avisos).toContain('nao-e-viga');
  });
});

describe('elevação: estribos, apoios e chamadas', () => {
  it('quantidade de estribos pelo espaçamento: 28 estribos c/15 em 4 m, e as faixas somam o total', () => {
    const t = textos(des('v1', 'elevacao'));
    expect(t).toContain('28 N4 c/15');
    const e = des('v2', 'elevacao');
    const faixas = textos(e).filter((x) => /^\d+ N5 c\//.test(x));
    expect(faixas.length).toBeGreaterThanOrEqual(2);
    expect(faixas.reduce((a, x) => a + Number(x.split(' ')[0]), 0)).toBe(49);
  });

  it('zonas de estribo com espaçamento próprio: cada faixa escreve o seu c/ (10, 15, 10) e a soma fecha', () => {
    const faixas = textos(des('v2', 'elevacao')).filter((x) => /^\d+ N5 c\//.test(x));
    expect(faixas).toEqual(['13 N5 c/10', '24 N5 c/15', '12 N5 c/10']);
    expect(textos(des('v2', 'corte-A'))).toContain('13 N5 ø5.0 c/10 C=142');
  });

  it('as linhas verticais de estribo ficam nas posições reais (uma por estribo, passo igual ao do app)', () => {
    const e = des('v1', 'elevacao');
    const k = 1;
    const verticais = e.lista.strokes.filter((s) => s.role === 'estribo' && s.pts.length === 2 && Math.abs(s.pts[0]!.x - s.pts[1]!.x) < 1e-9);
    expect(verticais).toHaveLength(28);
    const xs = verticais.map((s) => s.pts[0]!.x).sort((a, b) => a - b);
    const passo = (xs[27]! - xs[0]!) / 27;
    expect(passo * k).toBeGreaterThan(0.14);
    expect(passo * k).toBeLessThan(0.15);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(passo, 6);
  });

  it('chamadas no formato qtd N pos ø bitola C=cm e cota do trecho reto sobre a barra', () => {
    const t = textos(des('v1', 'elevacao'));
    expect(t).toContain('2 N2 ø10.0 C=417');
    expect(t).toContain('3 N3 ø12.5 C=422');
    // O trecho reto escrito é o do detalhe de dobramento (com meio arco de cada dobra), não a medida do desenho.
    expect(t).not.toContain('389');
    expect(t).toContain('392');
    // Pernas também: a mesma cota do detalhe (12, com meia curva), e não os 10 de reta medidos no desenho.
    expect(t.filter((x) => x === '12').length).toBeGreaterThanOrEqual(2);
  });

  it('pilares de apoio nomeados, vão livre, seção e nota de cotas', () => {
    const t = textos(des('v1', 'elevacao'));
    expect(t).toContain('P1');
    expect(t).toContain('P2');
    expect(t).toContain('370');
    expect(t).toContain('15 x 40');
    expect(t).toContain('DIMENSIONS IN CM');
  });

  it('eixos de apoio em traço-ponto e marcas de corte com letra', () => {
    const e = des('v1', 'elevacao');
    expect(e.lista.strokes.filter((s) => s.role === 'eixo').length).toBeGreaterThan(20);
    expect(textos(e)).toEqual(expect.arrayContaining(['A', 'B']));
    expect(e.lista.strokes.some((s) => s.role === 'simbolo-corte')).toBe(true);
  });

  it('barras longitudinais mais grossas que o contorno do concreto', () => {
    const e = des('v1', 'elevacao');
    const grosso = (r: string) => Math.max(...e.lista.strokes.filter((s) => s.role === r).map((s) => s.papel!.mm));
    expect(grosso('barra')).toBeGreaterThan(grosso('contorno-concreto'));
  });
});

describe('cortes: preenchimento, barras e legendas', () => {
  it('concreto sólido claro, sem hachura em nenhum desenho', () => {
    for (const v of VIGAS_TESTE) {
      for (const d of det(v.id).desenhos) {
        for (const f of d.lista.fills) expect(f.hatch).toBeUndefined();
      }
    }
    const c = des('v1', 'corte-A');
    expect(c.lista.fills[0]!.color).toBe('#e2e2e2');
  });

  it('barras em círculos cheios (3 inferiores + 4 superiores) e legendas "n ø bitola"', () => {
    const c = des('v1', 'corte-A');
    // 1 concreto + 7 barras (3 inferiores + 2 + 2 superiores) + a ponta de seta do ângulo do gancho (também cheia)
    const cheios = c.lista.fills.filter((f) => f.color === c.lista.fills[1]!.color);
    expect(c.lista.fills.length).toBeGreaterThanOrEqual(1 + 7);
    expect(cheios.length).toBeGreaterThanOrEqual(7);
    expect(textos(c)).toEqual(expect.arrayContaining(['3 N3 ø12.5', '2 N1 ø10.0', '2 N2 ø10.0']));
  });

  it('seção sem cota de cobrimento: só largura e altura, e a chamada do estribo com a quantidade da zona', () => {
    const c = des('v1', 'corte-A');
    const t = textos(c);
    expect(t).toContain('15');
    expect(t).toContain('40');
    expect(t.some((x) => /^28 N4 ø5\.0 c\/15 C=102$/.test(x))).toBe(true);
    expect(t.some((x) => /cob/i.test(x))).toBe(false);
  });

  it('viga em T: contorno da mesa + alma e cota da largura da mesa', () => {
    const c = des('v3', 'corte-A');
    expect(textos(c)).toContain('55');
    const anel = c.lista.strokes.find((s) => s.role === 'contorno-concreto' && s.closed)!;
    expect(anel.pts).toHaveLength(8);
  });
});

describe('forma desdobrada e ganchos', () => {
  it('estribo desdobrado traz a geometria real da barra, cotas reais e o ângulo do gancho', () => {
    const c = des('v1', 'corte-A');
    expect(textos(c)).toEqual(expect.arrayContaining(['10', '35', '135°']));
    const forma = c.lista.strokes.find((s) => s.role === 'estribo-corte' && s.pts.length > 20)!;
    expect(forma.pts.length).toBeGreaterThan(20);
  });

  it('barra dobrada: pernas e trecho reto em cm, ângulo 90° e chamada completa', () => {
    const f = des('v1', 'forma-N2');
    expect(textos(f)).toEqual(expect.arrayContaining(['90°', '2 N2 ø10.0 C=417']));
    // Cada trecho cotado e a soma dos trechos fecha com o comprimento total da posição.
    const soma = textos(f).find((x) => /^C = [\d + ]+ = \d+ cm/.test(x))!;
    const [parcelas, total] = soma.replace(/^C = /, '').split(' = ');
    expect(parcelas!.split(' + ').reduce((a, x) => a + Number(x), 0)).toBe(Number.parseInt(total!, 10));
    expect(Number.parseInt(total!, 10)).toBe(417);
  });

  it('detalhe de ganchos com 90/135/180 graus e tabela só das bitolas usadas', () => {
    const g = des('v1', 'ganchos');
    expect(textos(g)).toEqual(expect.arrayContaining(['90°', '135°', '180°', 'rectangular stirrup', 'also circular stirrup', 'slab only']));
    expect(textos(g)).toContain('12.5');
    expect(textos(g)).not.toContain('16');
  });

  it('simbologia com exemplos reais da viga', () => {
    const s = des('v1', 'simbologia');
    expect(textos(s)).toEqual(expect.arrayContaining(['REINFORCEMENT SYMBOL TABLE', '28 N4 ø5.0 c/15 C=102']));
  });
});

describe('camadas, determinismo, idiomas e cores', () => {
  it('ordem das camadas: contorno do concreto antes dos estribos, barras e cotas', () => {
    const e = des('v2', 'elevacao');
    const rank = (r: string) => ORDEM_CAMADAS.indexOf(r as never);
    const roles = e.lista.strokes.map((s) => rank(s.role!));
    for (let i = 1; i < roles.length; i++) expect(roles[i]!).toBeGreaterThanOrEqual(roles[i - 1]!);
    expect(rank('contorno-concreto')).toBeLessThan(rank('estribo'));
    expect(rank('estribo')).toBeLessThan(rank('barra'));
    expect(rank('barra')).toBeLessThan(rank('cota'));
  });

  it('determinismo: dois cálculos independentes dão o mesmo desenho', () => {
    const outro = projetoDeTeste();
    const a = JSON.stringify(detalharViga(projeto, 'v2', EN).desenhos);
    const b = JSON.stringify(detalharViga(outro, 'v2', EN).desenhos);
    expect(a).toBe(b);
  });

  it('as espessuras e corpos vêm do estilo único (nada literal)', () => {
    const e = des('v1', 'elevacao');
    const permitidos = new Set(Object.values(ESTILO_DESENHO_DETALHAMENTO.linhaMm));
    for (const s of e.lista.strokes) expect(permitidos.has(s.papel!.mm)).toBe(true);
    for (const l of e.lista.labels) expect([ESTILO_DESENHO_DETALHAMENTO.texto.corpoMm, ESTILO_DESENHO_DETALHAMENTO.texto.tituloMm, ESTILO_DESENHO_DETALHAMENTO.texto.subtituloMm, ESTILO_DESENHO_DETALHAMENTO.texto.notaMm]).toContain(l.papel!.fontMm);
  });

  it('textos nos 7 idiomas e perfil colorido', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const d = detalharViga(projeto, 'v1', { lang });
      const c = d.desenhos.find((x) => x.id === 'corte-A')!;
      expect(c.titulo.endsWith(' A-A')).toBe(true);
      expect(c.textoEscala.endsWith('1:25')).toBe(true);
    }
    expect(detalharViga(projeto, 'v1', { lang: 'en' }).desenhos[0]!.textoEscala).toBe('SCALE 1:50');
    expect(textos(detalharViga(projeto, 'v1', { lang: 'pt' }).desenhos[0]!)).toContain('2 N2 ø10,0 C=417');
    const cor = detalharViga(projeto, 'v1', { perfil: 'cor' }).desenhos[0]!;
    expect(cor.lista.fills[0]!.color).not.toBe('#e2e2e2');
    expect(cmDe(0.095)).toBe(10);
  });

  it('desenhos em metros reais: a caixa da elevação cobre o vão (4 m + pilares)', () => {
    const c = des('v1', 'elevacao').caixa;
    expect(c.maxX - c.minX).toBeGreaterThan(4.2);
    expect(c.maxX - c.minX).toBeLessThan(5);
  });
});

describe('viga mais longa que a barra comercial', () => {
  const vigaLonga = (): DesenhoDetalhe => {
    const p = createEmptyProject();
    const id = Object.keys(p.beamTypes!)[0]!;
    const armadura: ArmaduraDef[] = [
      { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 2 },
      { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
    ];
    p.beamTypes![id] = { ...p.beamTypes![id]!, armadura };
    p.elements.v = { ...makeBeam({ id: 'v', typeId: id, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 16, y: 0 } }), order: 1 };
    for (const [i, x] of [0, 8, 16].entries()) p.elements[`c${i}`] = { ...makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3 }), order: 2 + i };
    return detalharViga(p, 'v')!.desenhos.find((x) => x.id === 'elevacao')!;
  };

  it('a barra sai em duas peças e cada transpasse é cotado (40 diâmetros)', () => {
    const textos = vigaLonga().lista.labels.map((l) => l.text);
    expect(textos.filter((t) => t.startsWith('emenda ')).sort()).toEqual(['emenda 40', 'emenda 50']);
  });
});

describe('forma desdobrada com perna curta', () => {
  it('a cota vertical da perna não fica debaixo do arco do ângulo', () => {
    let conferidas = 0;
    for (const { id } of VIGAS_TESTE) {
      for (const d of detalharViga(projetoDeTeste(), id)?.desenhos ?? []) {
        if (d.tipo !== 'forma') continue;
        const mm = d.escala / 1000;
        for (const l of d.lista.labels.filter((x) => x.rotation === 90)) {
          const f = l.papel?.fontMm ?? 2;
          // Miolo do texto vertical: largura de meio corpo para cada lado do eixo, altura de um caractere por algarismo.
          const x = l.at.x - f * 0.175 * mm;
          const dentro = d.lista.strokes
            .filter((s) => s.role === 'cota' && s.pts.length > 2)
            .flatMap((s) => s.pts)
            .filter((q) => Math.abs(q.x - x) < f * 0.45 * mm && Math.abs(q.y - l.at.y) < l.text.length * f * 0.25 * mm);
          expect(dentro, `${id} ${d.id} "${l.text}"`).toEqual([]);
          conferidas += 1;
        }
      }
    }
    expect(conferidas).toBeGreaterThan(0);
  });
});
