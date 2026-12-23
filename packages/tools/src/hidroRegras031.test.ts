import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { isComponent, type Component } from '@hestia/model';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Ficha hidro-regras (031): nunca deixar tubo solto em silêncio; ramal que termina sobre a luva automática liga;
 * avisos das regras de esgoto (junção contra o fluxo, tê de 90° na horizontal e redução a jusante).
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

describe('E1/A4: tubo solto e ramal sobre luva automática', () => {
  it('ponta livre é avisada com o motivo (nunca Tubo criado em silêncio)', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = ESGOTO;
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    const ultima = msgs.at(-1) ?? '';
    expect(ultima).toContain('Tubo criado.');
    expect(ultima).toContain('Porta pendente (inicial)');
    expect(ultima).toContain('Porta pendente (final)');
    expect(ultima).toContain('esgoto');
  });

  it('ramal que termina em cima da luva automática liga, trocando a luva pela conexão', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.options().componentFamilyId = ESGOTO;
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    t.cancel();
    const luva = comps(ctx).find((c) => c.familyId === 'fam_pvc_esgoto_luva')!;
    expect(luva).toBeDefined();
    expect(comps(ctx).filter((c) => c.familyId === 'fam_pvc_esgoto_tubo_corte')).toHaveLength(2);

    const t2 = tool('tubo', ctx.env);
    clickAt(t2, luva.x, 3);
    clickAt(t2, luva.x, luva.y);
    t2.cancel();
    expect(comps(ctx).some((c) => c.familyId === 'fam_pvc_esgoto_te')).toBe(true);
    expect(comps(ctx).some((c) => c.familyId === 'fam_pvc_esgoto_luva')).toBe(false);
    const erros = diagnosticarRede(ctx.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida'].includes(d.codigo));
    expect(erros).toEqual([]);
  });
});

describe('E3/E4: avisos das regras do esgoto', () => {
  it('ramal a 90° na horizontal do esgoto avisa que não se usa tê de 90°', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.options().componentFamilyId = ESGOTO;
    ctx.env.say = () => {};
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 4, 0);
    t.cancel();
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    const t2 = tool('tubo', ctx.env);
    clickAt(t2, 2, 0.01);
    clickAt(t2, 2, 2);
    expect(msgs.some((m) => /tê de 90°/.test(m) && /45°/.test(m))).toBe(true);
  });

  it('continuar em DN menor depois de DN maior, descendo, avisa que não se reduz o diâmetro a jusante', () => {
    const ptr = (x: number, y: number, z: number): import('./types.ts').PointerInfo => ({
      raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z], direcao: [0, 0, -1] },
    });
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.options().componentFamilyId = ESGOTO;
    opcoesTubo.dn = 100;
    const msgs: string[] = [];
    ctx.env.say = (m: string) => { msgs.push(m); };
    const t = tool('tubo', ctx.env);
    t.click(ptr(0, 0, 5));
    t.click(ptr(2, 0, 5));
    t.cancel();
    opcoesTubo.dn = 50;
    const t2 = tool('tubo', ctx.env);
    t2.click(ptr(2, 0, 5));
    t2.click(ptr(4, 0, 4.8));
    expect(msgs.some((m) => /diâmetro não pode diminuir a jusante/.test(m))).toBe(true);
  });
});
