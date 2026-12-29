import { BIBLIOTECA_MEP, ETIQUETAS_MEP_PADRAO, ProjectStore, createEmptyProject, etiquetasMepDe, type Component, type EtiquetasMep, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasLetrasComando, letrasDeComando, zerarEstatisticasLetrasComando } from './planComandos.ts';
import { LIGHT, type LabelOp } from './types.ts';

/*
 * Anotações da planta elétrica ligadas aos dados do modelo: potência considerada do ponto, letra de comando por pavimento
 * e altura instalada fora do padrão da variante. Valores literais.
 */

const TOMADA = 'fam_tomada_2p_t';
const INTERRUPTOR = 'fam_interruptor_simples';
const LUMINARIA = 'fam_luminaria_spot_embutido';
const ESC = 50;
const SO = (k: keyof EtiquetasMep): EtiquetasMep => ({ ...ETIQUETAS_MEP_PADRAO, [k]: true });

function projetoCom(ids: string[], lang: 'pt' | 'en' = 'pt'): Project {
  const p = createEmptyProject(lang);
  const familias: NonNullable<Project['componentFamilies']> = {};
  for (const id of ids) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  return p;
}

let ordem = 0;
function peca(p: Project, id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component {
  const c = {
    id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: ++ordem,
    x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  } as Component;
  p.elements[id] = c;
  return c;
}

function planta(p: Project, etiquetas?: EtiquetasMep, hidden?: ReadonlySet<string>, lang?: 'pt' | 'en') {
  const opc = etiquetas ? { zoom: 100, etiquetas, escala: ESC, ...(lang ? { lang } : {}) } : {};
  return componentsPlanOps(p, p.levels[0]!.id, LIGHT, hidden, false, 'medium', false, opc);
}
const textos = (ls: LabelOp[]): string[] => ls.map((l) => l.text);

describe('anotações da planta elétrica: potência', () => {
  function cena(): Project {
    const p = projetoCom([TOMADA]);
    peca(p, 'l1', TOMADA, 0, 0);
    peca(p, 'l2', TOMADA, 3, 0);
    peca(p, 'l3', TOMADA, 6, 0);
    p.circuitosEletricos = {
      c1: {
        id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f',
        pontos: [
          { componenteId: 'l1', potenciaVA: 100 },
          { componenteId: 'l2', potenciaVA: 150, fator: 0.5 },
          { componenteId: 'l3', potenciaVA: 0 },
        ],
      },
    };
    return p;
  }

  it('ligada: potência considerada do ponto (VA) só onde é maior que zero', () => {
    const ls = planta(cena(), SO('potencia')).labels;
    expect(textos(ls).sort()).toEqual(['100 VA', '75 VA']);
  });

  it('desligada: nenhuma etiqueta de potência', () => {
    expect(planta(cena(), ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
    expect(planta(cena(), SO('circuito')).labels.every((l) => !l.text.endsWith(' VA'))).toBe(true);
  });

  it('ponto oculto não etiqueta e categoria lida do projeto liga', () => {
    const p = cena();
    expect(textos(planta(p, SO('potencia'), new Set(['l1'])).labels).sort()).toEqual(['75 VA']);
    p.settings.etiquetasMep = { potencia: true };
    expect(textos(planta(p, etiquetasMepDe(p.settings)).labels).sort()).toEqual(['100 VA', '75 VA']);
  });
});

describe('anotações da planta elétrica: letra de comando', () => {
  it('ligada: grupo simples recebe a letra em cada luminária e no interruptor; desligada não aparece', () => {
    const p = projetoCom([INTERRUPTOR, LUMINARIA]);
    peca(p, 'i1', INTERRUPTOR, 0, 0);
    peca(p, 'l1', LUMINARIA, 3, 0);
    peca(p, 'l2', LUMINARIA, 5, 0);
    p.comandosEletricos = { c1: { id: 'c1', interruptorId: 'i1', luminariaIds: ['l1', 'l2'], tipo: 'simples' } };
    const ligada = planta(p, SO('letraComando')).labels;
    expect(textos(ligada)).toEqual(['a', 'a', 'a']);
    expect(planta(p, ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
  });

  it('paralelo e intermediário repetem a letra em todos os interruptores e luminárias do grupo', () => {
    const p = projetoCom([INTERRUPTOR, LUMINARIA]);
    peca(p, 'i1', INTERRUPTOR, 0, 0);
    peca(p, 'i2', INTERRUPTOR, 0, 2);
    peca(p, 'i3', INTERRUPTOR, 0, 4);
    peca(p, 'l1', LUMINARIA, 3, 0);
    peca(p, 'l2', LUMINARIA, 3, 2);
    p.comandosEletricos = { c1: { id: 'c1', interruptorId: 'i1', interruptoresExtras: ['i2', 'i3'], luminariaIds: ['l1', 'l2'], tipo: 'intermediario' } };
    expect(textos(planta(p, SO('letraComando')).labels)).toEqual(['a', 'a', 'a', 'a', 'a']);
  });

  it('interruptor de várias teclas mostra todas as letras dos grupos que aciona', () => {
    const p = projetoCom([INTERRUPTOR, LUMINARIA]);
    peca(p, 'i1', INTERRUPTOR, 0, 0);
    peca(p, 'l1', LUMINARIA, 3, 0);
    peca(p, 'l2', LUMINARIA, 3, 2);
    p.comandosEletricos = {
      c1: { id: 'c1', interruptorId: 'i1', luminariaIds: ['l1'], tipo: 'simples' },
      c2: { id: 'c2', interruptorId: 'i1', luminariaIds: ['l2'], tipo: 'simples' },
    };
    const ls = planta(p, SO('letraComando')).labels;
    expect(ls.filter((l) => l.at.x === 0 && l.at.y === 0).map((l) => l.text)).toEqual(['a, b']);
    expect(ls.filter((l) => l.at.x === 3 && l.at.y === 0).map((l) => l.text)).toEqual(['a']);
    expect(ls.filter((l) => l.at.x === 3 && l.at.y === 2).map((l) => l.text)).toEqual(['b']);
  });

  it('ordem é estável: mover uma luminária mantém as letras de todos os grupos', () => {
    const p = projetoCom([INTERRUPTOR, LUMINARIA]);
    peca(p, 'i1', INTERRUPTOR, 0, 0);
    peca(p, 'i2', INTERRUPTOR, 0, 2);
    peca(p, 'l1', LUMINARIA, 3, 0);
    peca(p, 'l2', LUMINARIA, 3, 2);
    p.comandosEletricos = {
      c2: { id: 'c2', interruptorId: 'i2', luminariaIds: ['l2'], tipo: 'simples' },
      c1: { id: 'c1', interruptorId: 'i1', luminariaIds: ['l1'], tipo: 'simples' },
    };
    const antes = Object.fromEntries(letrasDeComando(p, 'lv_0'));
    expect(antes).toEqual({ i1: 'a', l1: 'a', i2: 'b', l2: 'b' });
    const s = new ProjectStore(p);
    s.exec({ type: 'transform', ids: ['l1'], transform: { kind: 'translate', d: { x: 2, y: 1 } } });
    const depois = Object.fromEntries(letrasDeComando(s.project, 'lv_0'));
    expect(depois).toEqual(antes);
    const ls = planta(s.project, SO('letraComando')).labels;
    expect(ls.find((l) => l.at.x === 5 && l.at.y === 1)?.text).toBe('a');
  });
});

describe('anotações da planta elétrica: altura', () => {
  function cena(lang: 'pt' | 'en' = 'pt'): Project {
    const p = projetoCom([TOMADA, INTERRUPTOR], lang);
    peca(p, 'b', TOMADA, 0, 0, { values: { hInst: 300 } });
    peca(p, 'm', TOMADA, 2, 0, { values: { hInst: 1100 } });
    peca(p, 'a', TOMADA, 4, 0, { values: { hInst: 1700 } });
    peca(p, 'fora', TOMADA, 6, 0, { values: { hInst: 1800 } });
    return p;
  }

  it('altura padrão da variante baixa, média ou alta não gera texto', () => {
    const p = projetoCom([TOMADA]);
    peca(p, 'b', TOMADA, 0, 0, { values: { hInst: 300 } });
    peca(p, 'm', TOMADA, 2, 0, { values: { hInst: 1100 } });
    peca(p, 'a', TOMADA, 4, 0, { values: { hInst: 1700 } });
    expect(planta(p, SO('altura')).labels).toEqual([]);
  });

  it('ligada: só o ponto de parede fora do padrão mostra h=1,80 em metros, com o separador do idioma', () => {
    expect(textos(planta(cena('pt'), SO('altura')).labels)).toEqual(['h=1,80']);
    expect(textos(planta(cena('en'), SO('altura'), undefined, 'en').labels)).toEqual(['h=1.80']);
  });

  it('desligada: nenhuma etiqueta de altura; ponto oculto não etiqueta', () => {
    const p = cena();
    expect(planta(p, ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
    expect(planta(p, SO('altura'), new Set(['fora'])).labels).toEqual([]);
  });
});

describe('anotações da planta elétrica: padrão e fluidez', () => {
  it('com tudo desligado a planta é idêntica à de antes, mesmo com circuitos, comandos e tomada fora do padrão', () => {
    const p = projetoCom([TOMADA, INTERRUPTOR, LUMINARIA]);
    peca(p, 'i1', INTERRUPTOR, 0, 0);
    peca(p, 'l1', LUMINARIA, 3, 0);
    peca(p, 't1', TOMADA, 6, 0, { values: { hInst: 1800 } });
    p.comandosEletricos = { c1: { id: 'c1', interruptorId: 'i1', luminariaIds: ['l1'], tipo: 'simples' } };
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } };
    const sem = JSON.stringify(componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, {}));
    const tudoOff = JSON.stringify(componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { etiquetas: ETIQUETAS_MEP_PADRAO, escala: ESC }));
    expect(tudoOff).toBe(sem);

    const p2 = projetoCom([TOMADA, INTERRUPTOR, LUMINARIA]);
    peca(p2, 'i1', INTERRUPTOR, 0, 0);
    peca(p2, 'l1', LUMINARIA, 3, 0);
    peca(p2, 't1', TOMADA, 6, 0, { values: { hInst: 1800 } });
    p2.comandosEletricos = { c1: { id: 'c1', interruptorId: 'i1', luminariaIds: ['l1'], tipo: 'simples' } };
    p2.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } };
    expect(planta(p2, ETIQUETAS_MEP_PADRAO).labels).toEqual([]);
  });

  it('500 pontos: tudo desligado não calcula letras; ligado calcula uma vez e reaproveita ao mover ou inserir outro', () => {
    const p = projetoCom([INTERRUPTOR, LUMINARIA, TOMADA]);
    peca(p, 'i1', INTERRUPTOR, -1, 0);
    const cores = Array.from({ length: 500 }, (_, i) => peca(p, `l${i}`, LUMINARIA, (i % 25) * 0.6, Math.floor(i / 25) * 0.6));
    p.comandosEletricos = { c1: { id: 'c1', interruptorId: 'i1', luminariaIds: cores.map((c) => c.id), tipo: 'simples' } };

    zerarEstatisticasLetrasComando();
    const tOff = performance.now();
    planta(p, ETIQUETAS_MEP_PADRAO);
    const msOff = performance.now() - tOff;
    expect(estatisticasLetrasComando()).toEqual({ calculos: 0, acertos: 0 });

    zerarEstatisticasLetrasComando();
    const tFrio = performance.now();
    const frio = planta(p, SO('letraComando'));
    const msFrio = performance.now() - tFrio;
    expect(estatisticasLetrasComando()).toEqual({ calculos: 1, acertos: 0 });
    expect(frio.labels.filter((l) => l.text === 'a')).toHaveLength(501);

    zerarEstatisticasLetrasComando();
    const tQuente = performance.now();
    planta(p, SO('letraComando'));
    const msQuente = performance.now() - tQuente;
    expect(estatisticasLetrasComando()).toEqual({ calculos: 0, acertos: 1 });

    const s = new ProjectStore(p);
    s.exec({ type: 'transform', ids: ['l0'], transform: { kind: 'translate', d: { x: 0.2, y: 0.1 } } });
    zerarEstatisticasLetrasComando();
    const tMover = performance.now();
    const movido = planta(s.project, SO('letraComando'));
    const msMover = performance.now() - tMover;
    expect(estatisticasLetrasComando()).toEqual({ calculos: 0, acertos: 1 });
    expect(movido.labels.filter((l) => l.text === 'a')).toHaveLength(501);

    const extra = { id: 'extra', kind: 'component', familyId: TOMADA, typeId: null, levelId: 'lv_0', order: 1000, x: 20, y: 20, z: 0, rotation: 0, mirrored: false, mark: 'extra' } as Component;
    s.exec({ type: 'addComponent', component: extra });
    zerarEstatisticasLetrasComando();
    planta(s.project, SO('letraComando'));
    expect(estatisticasLetrasComando()).toEqual({ calculos: 0, acertos: 1 });

    // As demais ferramentas do Modificar sobre um elemento novo também reaproveitam as letras e mantêm os outros.
    const antes = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`l${i}`, s.project.elements[`l${i}`]]));
    for (const cmd of [
      { type: 'transform' as const, ids: ['l1'], transform: { kind: 'rotate' as const, about: { x: 0, y: 0 }, angle: Math.PI / 2 } },
      { type: 'transform' as const, ids: ['l2'], transform: { kind: 'mirror' as const, a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } },
      { type: 'transform' as const, ids: ['l3'], transform: { kind: 'translate' as const, d: { x: 1, y: 0 } }, copy: { idMap: { l3: 'l3_copia' } } },
    ]) {
      s.exec(cmd);
      zerarEstatisticasLetrasComando();
      const r = planta(s.project, SO('letraComando'));
      expect(estatisticasLetrasComando(), cmd.type).toEqual({ calculos: 0, acertos: 1 });
      expect(r.labels.filter((l) => l.text === 'a').length).toBeGreaterThanOrEqual(501);
    }
    for (let i = 10; i < 500; i++) expect(s.project.elements[`l${i}`]).toBe(antes[`l${i}`]);

    console.log(`500 pontos: desligado ${msOff.toFixed(1)} ms, letras frio ${msFrio.toFixed(1)} ms, quente ${msQuente.toFixed(1)} ms, mover ${msMover.toFixed(1)} ms`);
    expect(msOff).toBeLessThan(5000);
    expect(msFrio).toBeLessThan(5000);
    expect(msQuente).toBeLessThan(2000);
    expect(msMover).toBeLessThan(2000);
  }, 60_000);
});
