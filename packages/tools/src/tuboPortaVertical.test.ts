import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { extremosDoTubo } from './tuboGeometria.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

const ESG = 'fam_pvc_esgoto_tubo_corte';
const ERROS = new Set(['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel']);

function cena(familiaAparelho: string) {
  const ctx = makeEnv();
  const falas: string[] = [];
  ctx.env.say = (m: string) => void falas.push(m);
  ctx.env.options().componentFamilyId = ESG;
  const fam = familiaDaBiblioteca(familiaAparelho)!;
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  ctx.store.exec({ type: 'addComponent', component: { id: 'ap', kind: 'component', familyId: familiaAparelho, typeId: fam.tipoPadrao ?? null, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, values: {}, mark: '' } as unknown as Component });
  const c = ctx.store.project.elements['ap'] as Component;
  const boca = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, c), c).find((l) => l.dominio === 'esgoto')!;
  return { ctx, falas, t: tool('tubo', ctx.env), boca };
}
const tubos = (m: ReturnType<typeof cena>) => Object.values(m.ctx.store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === ESG).map((c) => extremosDoTubo(m.ctx.store.project, c)!);
const erros = (m: ReturnType<typeof cena>) => diagnosticarRede(m.ctx.store.project).filter((d) => ERROS.has(d.codigo));

describe('porta vertical: a saída do vaso (boca para baixo, cota 0)', () => {
  beforeEach(() => Object.assign(opcoesTubo, { dn: 100, z: 0, declividade: 0, modoCota: 'subir_primeiro' }));

  for (const slope of [false, true]) {
    it(`partindo da boca, desce e faz a curva sozinho (${slope ? 'com' : 'sem'} declividade)`, () => {
      opcoesTubo.usarDeclividadePadrao = slope;
      const m = cena('fam_vaso_sanitario');
      expect(m.boca.direcaoMundo[2]).toBeLessThan(-0.9);
      const [x, y] = m.boca.posicaoMundo;
      clickAt(m.t, x, y);
      clickAt(m.t, x + 2, y);
      expect(m.falas.filter((f) => f.startsWith('Bloqueado'))).toEqual([]);
      expect(erros(m)).toEqual([]);
      expect((m.ctx.store.project.elements['ap'] as Component).ligacoes).toBeDefined();
      const desce = tubos(m).filter((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) < 1e-3);
      expect(desce).toHaveLength(1);
    });

    it(`chegando na boca, desce antes e sobe nela (${slope ? 'com' : 'sem'} declividade)`, () => {
      opcoesTubo.usarDeclividadePadrao = slope;
      const m = cena('fam_vaso_sanitario');
      const [x, y] = m.boca.posicaoMundo;
      clickAt(m.t, x + 2, y);
      clickAt(m.t, x, y);
      expect(m.falas.filter((f) => f.startsWith('Bloqueado'))).toEqual([]);
      expect(erros(m)).toEqual([]);
      expect(Object.keys((m.ctx.store.project.elements['ap'] as Component).ligacoes ?? {})).toHaveLength(1);
    });
  }
});

describe('porta vertical com DN diferente: a redução cabe na descida', () => {
  beforeEach(() => Object.assign(opcoesTubo, { z: 0, declividade: 0, usarDeclividadePadrao: true, modoCota: 'subir_primeiro' }));

  for (const dn of [75]) {
    it(`vaso (DN 100) com tubo DN ${dn}: liga sem rede inconsistente`, () => {
      opcoesTubo.dn = dn;
      const m = cena('fam_vaso_sanitario');
      const [x, y] = m.boca.posicaoMundo;
      clickAt(m.t, x, y);
      clickAt(m.t, x + 2, y);
      expect(m.falas.filter((f) => f.includes('inconsistente'))).toEqual([]);
      expect(erros(m)).toEqual([]);
      expect(Object.keys((m.ctx.store.project.elements['ap'] as Component).ligacoes ?? {})).toHaveLength(1);
    });
  }
});

describe('captura de porta em pixels de tela', () => {
  beforeEach(() => Object.assign(opcoesTubo, { dn: 100, z: 0, declividade: 0, usarDeclividadePadrao: false }));

  it('a 7,5 cm da boca com 130 px/m (menos de 10 px) o tubo liga', () => {
    const m = cena('fam_vaso_sanitario');
    m.ctx.env.metersPerPixel = () => 1 / 130;
    const [x, y] = m.boca.posicaoMundo;
    clickAt(m.t, x + 0.075, y);
    clickAt(m.t, x + 2, y);
    expect(Object.keys((m.ctx.store.project.elements['ap'] as Component).ligacoes ?? {})).toHaveLength(1);
  });

  it('com zoom alto a mesma distância (75 px) não é capturada', () => {
    const m = cena('fam_vaso_sanitario');
    m.ctx.env.metersPerPixel = () => 0.001;
    const [x, y] = m.boca.posicaoMundo;
    clickAt(m.t, x + 0.075, y);
    clickAt(m.t, x + 2, y);
    expect((m.ctx.store.project.elements['ap'] as Component).ligacoes ?? {}).toEqual({});
  });
});

describe('boca horizontal de aparelho (lavatório): toco no eixo da boca, subida ou descida e curva', () => {
  beforeEach(() => Object.assign(opcoesTubo, { z: 0, declividade: 0, usarDeclividadePadrao: false, modoCota: 'subir_primeiro' }));

  for (const [familia, dominio, dn] of [['fam_pvc_soldavel_tubo_corte', 'agua_fria', 20], ['fam_pvc_esgoto_tubo_corte', 'esgoto', 40]] as const) {
    for (const [nome, dx, dy] of [['de lado', 1.2, 0], ['de frente', 0, 1.2], ['de lado e de trás', 1.2, 0.8]] as const) {
      for (const cota of ['da boca', 'do piso'] as const) {
        for (const chegando of [false, true]) {
          it(`${dominio} ${nome}, cota ${cota}, ${chegando ? 'chegando' : 'saindo'}: ligado sem peça aberta nem incompatível`, () => {
            opcoesTubo.dn = dn;
            const m = cena('fam_lavatorio');
            m.ctx.env.options().componentFamilyId = familia;
            const c = m.ctx.store.project.elements['ap'] as Component;
            const boca = ligacoesDoComponenteNoMundo(resolverComponente(m.ctx.store.project, c), c).find((l) => l.dominio === dominio)!;
            const [x, y, z] = boca.posicaoMundo;
            opcoesTubo.z = cota === 'da boca' ? z : 0;
            const t = tool('tubo', m.ctx.env);
            const pontos = [[x, y], [x + dx, y + dy]] as const;
            for (const [px, py] of chegando ? [...pontos].reverse() : pontos) clickAt(t, px, py);
            expect(m.falas.filter((f) => f.startsWith('Bloqueado') || f.includes('inconsistente'))).toEqual([]);
            expect(erros(m)).toEqual([]);
            expect((m.ctx.store.project.elements['ap'] as Component).ligacoes?.[boca.id]).toBeDefined();
          });
        }
      }
    }
  }
});

describe('boca horizontal de aparelho com a declividade padrão do esgoto', () => {
  for (const [nome, dx, dy] of [['de lado', 0.9, 0], ['de frente', 0, 1.2], ['de lado e de trás', 1.2, 0.8]] as const) {
    it(`${nome}: o caimento não vira prumada curta; liga sem bloqueio`, () => {
      Object.assign(opcoesTubo, { dn: 40, z: 0.2, declividade: 0, usarDeclividadePadrao: true, modoCota: 'subir_primeiro' });
      const m = cena('fam_lavatorio');
      const [x, y] = m.boca.posicaoMundo;
      clickAt(m.t, x, y);
      clickAt(m.t, x + dx, y + dy);
      expect(m.falas.filter((f) => f.startsWith('Bloqueado') || f.includes('inconsistente'))).toEqual([]);
      expect(erros(m)).toEqual([]);
      expect(diagnosticarRede(m.ctx.store.project).filter((d) => d.codigo === 'inclinacao_fora_limite')).toEqual([]);
      expect((m.ctx.store.project.elements['ap'] as Component).ligacoes?.[m.boca.id]).toBeDefined();
    });
  }
});

describe('família deixada pela ferramenta Componente', () => {
  it('o Tubo ignora um móvel escolhido antes e traça com um tubo', () => {
    opcoesTubo.z = 0;
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = 'fam_vaso_sanitario';
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    const comps = Object.values(ctx.store.project.elements).filter(isComponent);
    expect(comps).toHaveLength(1);
    expect(comps[0]!.familyId).not.toBe('fam_vaso_sanitario');
  });
});
