import { beforeEach, describe, expect, it } from 'vitest';
import { isComponent } from '@hestia/model';
import { opcoesBandeja } from './bandejaTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo, type TuboTool } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/* Voltar por cima do próprio trecho é recusado do mesmo jeito em todos os sistemas (nada de tubo sobreposto). */
const SISTEMAS = [
  ['tubo', 'fam_pvc_soldavel_tubo_corte'],
  ['tubo', 'fam_pvc_esgoto_tubo_corte'],
  ['eletroduto', undefined],
  ['duto', undefined],
  ['bandeja', undefined],
] as const;

describe('trecho que volta sobre si mesmo', () => {
  beforeEach(() => {
    Object.assign(opcoesTubo, { dn: 50, z: 0, declividade: 0, usarDeclividadePadrao: false });
    opcoesEletroduto.z = 0;
    opcoesBandeja.z = 0;
  });

  for (const [nome, familia] of SISTEMAS) {
    it(`${nome} ${familia ?? ''}: descer pela prumada recém-feita e voltar na planta são bloqueados`, () => {
      const ctx = makeEnv();
      const falas: string[] = [];
      ctx.env.say = (m: string) => void falas.push(m);
      if (familia) ctx.env.options().componentFamilyId = familia;
      const t = tool(nome, ctx.env) as unknown as TuboTool;
      const n = () => Object.values(ctx.store.project.elements).filter(isComponent).length;
      clickAt(t as never, 0, 0);
      clickAt(t as never, 2, 0);
      let antes = n();
      clickAt(t as never, 1, 0);
      expect(n()).toBe(antes);
      expect(falas.at(-1)).toContain('voltaria por dentro');
      expect(t.aplicarAltura(0.8)).toBe(true);
      antes = n();
      expect(t.aplicarAltura(-0.4)).toBe(false);
      expect(n()).toBe(antes);
      expect(falas.at(-1)).toContain('voltaria por dentro');
    });
  }
});
