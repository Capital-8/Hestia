import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Ferramenta Eletroduto com as famílias reais novas (ficha elet-duto-real): as conexões automáticas dos cantos entram pelas
 * regras do domínio `eletroduto` (curva 90° real) e, com "mostrar conexões" ligado, o conector de caixa aparece no ponto de
 * ligação com a caixa. O comportamento antigo continua coberto pelos testes existentes.
 */

const REAL = 'fam_eletroduto_rigido_pvc_cinza';
const CURVA_REAL = 'fam_eletroduto_curva90_real';
const CONECTOR = 'fam_eletroduto_conector_caixa';
const CAIXA = 'fam_eletrica_caixa_4x4';
type Ctx = ReturnType<typeof makeEnv>;
const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const porFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);

function ambiente() {
  const ctx = makeEnv();
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  return { ctx, msgs, t: tool('eletroduto', ctx.env) };
}

function caixa(ctx: Ctx, id: string, x: number, y: number, rot = 0): Component {
  const f = familiaDaBiblioteca(CAIXA);
  if (!f) throw new Error('caixa ausente');
  if (!ctx.store.project.componentFamilies?.[CAIXA]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  const c = { id, kind: 'component', familyId: CAIXA, typeId: f.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z: 0.5, rotation: (rot * Math.PI) / 180, mirrored: false, values: { L: 100, A: 100, P: 50 }, mark: '' } as unknown as Component;
  ctx.store.exec({ type: 'addComponent', component: c });
  return ctx.store.project.elements[id] as Component;
}

function entrada(ctx: Ctx, c: Component, lig: string): { x: number; y: number; z: number } {
  const l = resolverComponente(ctx.store.project, c).ligacoes?.find((q) => q.id === lig);
  if (!l) throw new Error(`ligação ausente: ${lig}`);
  const [x, y, z] = ligacaoNoMundo(l, c).posicaoMundo;
  return { x, y, z };
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0.5;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
  opcoesEletroduto.familiaId = 'fam_eletrica_tubo_corte';
  opcoesEletroduto.mostrarConexoes = false;
});

describe('Eletroduto real: conexão automática nos cantos e conector na caixa', () => {
  it('traça em L com a família real: dois trechos reais e a curva 90° real entram no canto', () => {
    const { ctx, t } = ambiente();
    opcoesEletroduto.familiaId = REAL;
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 1);
    expect(porFamilia(ctx, REAL)).toHaveLength(2);
    expect(porFamilia(ctx, CURVA_REAL)).toHaveLength(1);
    expect(ctx.store.project.componentFamilies?.[CURVA_REAL]).toBeDefined();
    const problemas = diagnosticarRede(ctx.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida'].includes(d.codigo));
    expect(problemas).toEqual([]);
  });

  it('com "mostrar conexões" desligado não cria conector; ligado, o conector de caixa aparece no ponto de ligação', () => {
    for (const mostrar of [false, true]) {
      const { ctx, t } = ambiente();
      opcoesEletroduto.familiaId = REAL;
      opcoesEletroduto.mostrarConexoes = mostrar;
      const cx = caixa(ctx, 'cx1', 0, 0);
      const p = entrada(ctx, cx, 'd');
      opcoesEletroduto.z = p.z;
      clickAt(t, p.x + 1, p.y);
      clickAt(t, p.x, p.y);
      expect(porFamilia(ctx, REAL)).toHaveLength(1);
      if (mostrar) {
        const conectores = porFamilia(ctx, CONECTOR);
        expect(conectores).toHaveLength(1);
        expect(conectores[0]!.x).toBeCloseTo(p.x, 6);
        expect(conectores[0]!.y).toBeCloseTo(p.y, 6);
        expect(conectores[0]!.z).toBeCloseTo(p.z, 6);
      } else {
        expect(porFamilia(ctx, CONECTOR)).toHaveLength(0);
      }
    }
  });
});
