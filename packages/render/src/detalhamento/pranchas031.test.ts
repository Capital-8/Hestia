import { createEmptyProject, defaultPenTable, makeBeam, makeColumn, makeLevel, type ArmaduraDef, type BeamType, type Element, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { desenhosDaVista, blocosDaPrancha } from './composicaoPrancha.ts';
import { textoTrecho } from './estilo.ts';
import { projetoDeTeste } from './projetoTeste.helper.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { detalharPilar } from './pilar.ts';
import { detalharViga } from './viga.ts';
import { montarContextoViga } from './vigaContexto.ts';

const textos = (d: { lista: { labels: { text: string }[] } }): string[] => d.lista.labels.map((l) => l.text);

function projetoComApoioCentral(): Project {
  const p = createEmptyProject('Viga com apoio central');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  const regras: ArmaduraDef[] = [
    { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2, ganchoInicio: 90, ganchoFim: 90 },
    { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 3, ganchoInicio: 90, ganchoFim: 90 },
    { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
  ];
  p.beamTypes!['bt_c'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_c', armadura: regras } as BeamType;
  const el: Record<string, Element> = {};
  let ordem = 1;
  const add = (e: object): void => {
    const x = e as { id: string };
    el[x.id] = { ...(e as Element), order: ordem++ } as Element;
  };
  for (const [id, x, marca] of [['c0', 0, 'P1'], ['c3', 3, 'P3'], ['c6', 6, 'P4']] as const) {
    add(makeColumn({ id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3, marca }));
  }
  add(makeBeam({ id: 'v1', typeId: 'bt_c', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, zOffset: 3, marca: 'V1', estrutural: true }));
  p.elements = el;
  return p;
}

describe('pranchas 031: legenda da viga', () => {
  it('sem negativa separada, superior e inferior da mesma cor viram uma linha "Longitudinal"', () => {
    const p = projetoDeTeste();
    const e = detalharViga(p, 'v1', { lang: 'pt', perfil: 'cor' }).desenhos.find((d) => d.id === 'elevacao')!;
    const t = textos(e);
    expect(t).toContain('Longitudinal');
    expect(t).not.toContain('Superior / Positiva');
    // A amostra da legenda usa a cor real das barras longitudinais (amarela no perfil colorido), sem trocar a paleta.
    const amostras = e.lista.strokes.filter((s) => s.role === 'barra' && s.pts.length === 2 && Math.abs(s.pts[0]!.y - s.pts[1]!.y) < 1e-9 && Math.abs(s.pts[1]!.x - s.pts[0]!.x) < 0.5);
    expect(amostras.some((s) => s.color === '#e0b800')).toBe(true);
  });

  it('com negativa de cor própria, a legenda separa "Negativa" e "Positiva" com as cores do desenho', () => {
    const p = projetoDeTeste();
    const v1 = p.elements['v1'] as Element;
    p.elements['c_mid'] = makeColumn({ id: 'c_mid', typeId: 'ct_p', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P3' }) as Element;
    p.elements['v1'] = { ...v1, negativasApoio: [{ apoioId: 'c_mid', s: 2, quantidade: 2, bitolaMm: 10, esquerdaM: 0.5, direitaM: 0.5 }] } as Element;
    const e = detalharViga(p, 'v1', { lang: 'pt', perfil: 'cor' }).desenhos.find((d) => d.id === 'elevacao')!;
    const t = textos(e);
    expect(t).toContain('Positiva');
    expect(t).toContain('Negativa');
    expect(t).not.toContain('Longitudinal');
    expect(t).not.toContain('Superior / Positiva');
  });

  it('em monocromático (ou quando a pena do usuário deixa as duas da mesma cor), a legenda diz "Longitudinal"', () => {
    const p = projetoDeTeste();
    const v1 = p.elements['v1'] as Element;
    p.elements['c_mid'] = makeColumn({ id: 'c_mid', typeId: 'ct_p', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P3' }) as Element;
    p.elements['v1'] = { ...v1, negativasApoio: [{ apoioId: 'c_mid', s: 2, quantidade: 2, bitolaMm: 10, esquerdaM: 0.5, direitaM: 0.5 }] } as Element;
    const mono = detalharViga(p, 'v1', { lang: 'pt' }).desenhos.find((d) => d.id === 'elevacao')!;
    expect(textos(mono)).toContain('Longitudinal');
    expect(textos(mono)).not.toContain('Negativa');

    const tabela = defaultPenTable();
    tabela.rows['det.barra'] = { mm: 0.7, color: '#123456' };
    const comPena = { ...p, graphics: { ...(p.graphics ?? {}), penTable: tabela } } as Project;
    const ds = desenhosDaVista(comPena, { elementId: 'v1', desenho: 'elevacao' }, 'pt');
    expect(ds).toHaveLength(1);
    const t = textos(ds[0]!);
    expect(t).toContain('Longitudinal');
    expect(t).not.toContain('Negativa');
    expect(t).not.toContain('Positiva');
  });
});

describe('pranchas 031: folga da medida junto ao eixo', () => {
  it('o texto do trecho não encosta no eixo do apoio intermediário (folga >= 1,5 mm de papel)', () => {
    const p = projetoComApoioCentral();
    const c = montarContextoViga(p, 'v1', { lang: 'pt', perfil: 'cor' })!;
    const e = detalharViga(p, 'v1', { lang: 'pt', perfil: 'cor' }).desenhos.find((d) => d.id === 'elevacao')!;
    const eixos = [...c.apoios, ...c.intermediarios].map((a) => a.s);
    expect(eixos).toContain(3);
    const textosDeTrecho = new Set(c.linhas.flatMap((l) => (l.cotas ? [textoTrecho(l.cotas.reto, 'pt')] : [])));
    const pertoDoEixo = e.lista.labels.filter((l) => textosDeTrecho.has(l.text) && eixos.some((s) => Math.abs(l.at.x - s) < 0.4));
    expect(pertoDoEixo.length).toBeGreaterThan(0);
    // Largura estimada com as constantes do estilo (3,4 mm de corpo, 0,56 de largura por caractere) na escala 1:50.
    const escala = 50;
    const mmParaM = escala / 1000;
    const folgaMin = 1.5 * mmParaM;
    for (const l of pertoDoEixo) {
      const meiaLargura = (l.text.length * 3.4 * 0.56 * mmParaM) / 2;
      for (const s of eixos) {
        expect(Math.abs(l.at.x - s) - meiaLargura, `${l.text} × eixo ${s}`).toBeGreaterThanOrEqual(folgaMin - 1e-9);
      }
    }
  });
});

describe('pranchas 031: bloco estável dos lances do pilar', () => {
  it('o bloco de lances grava o id estável "lances" e suas seções continuam dentro dele', () => {
    const E = projetoEstrutural();
    const d = detalharPilar(E.project, 'p1', { lang: 'en' });
    const bloco = blocosDaPrancha(d).find((b) => b.desenhos.some((x) => x.id === 'lances'));
    expect(bloco).toBeDefined();
    expect(bloco!.desenho).toBe('lances');
    expect(bloco!.desenhos.map((x) => x.id)).toEqual(expect.arrayContaining(['lances', 'secao-lance-1']));
    expect(blocosDaPrancha(d).some((b) => b.desenho.includes('+'))).toBe(false);
  });

  it('a leitura aceita o formato antigo ("lances+secao-lance-1") e resolve as seções atuais', () => {
    const E = projetoEstrutural();
    const ds = desenhosDaVista(E.project, { elementId: 'p1', desenho: 'lances+secao-lance-1' }, 'en');
    expect(ds.map((x) => x.id)).toEqual(expect.arrayContaining(['lances', 'secao-lance-1']));
  });
});
