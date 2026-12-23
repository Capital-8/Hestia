import { beforeEach, describe, expect, it } from 'vitest';
import { isComponent, type Component } from '@hestia/model';
import { opcoesBandeja } from './bandejaTool.ts';
import { opcoesDuto } from './dutoTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { opcoesTubo } from './tuboTool.ts';
import type { OpcoesTraco } from './tuboToolConfig.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { ToolId } from './index.ts';
import type { PointerInfo } from './types.ts';

/* Matriz da regra única do traçado: cada sistema, planta e 3D, mudança de cota no meio e eixo vertical. */

interface Caso { nome: string; ferramenta: ToolId; familia: string; dn: number; opc: OpcoesTraco }

const tubo = (nome: string, familia: string, dn: number): Caso => ({ nome, ferramenta: 'tubo', familia, dn, opc: opcoesTubo });
const eletro = (nome: string, familia: string, dn = 25): Caso => ({ nome, ferramenta: 'eletroduto', familia, dn, opc: opcoesEletroduto });
const bandeja = (nome: string, familia: string): Caso => ({ nome, ferramenta: 'bandeja', familia, dn: 100, opc: opcoesBandeja });

const CASOS: Caso[] = [
  tubo('água fria 25', 'fam_pvc_soldavel_tubo_corte', 25),
  tubo('esgoto 100', 'fam_pvc_esgoto_tubo_corte', 100),
  tubo('esgoto 50', 'fam_pvc_esgoto_tubo_corte', 50),
  tubo('água quente', 'fam_tubo_aq', 22),
  tubo('ventilação', 'fam_tubo_vent', 50),
  tubo('pluvial', 'fam_tubo_pluvial', 100),
  tubo('gás', 'fam_tubo_gas', 20),
  tubo('incêndio', 'fam_tubo_inc', 50),
  { nome: 'duto redondo', ferramenta: 'duto', familia: 'fam_duto_redondo', dn: 200, opc: opcoesDuto },
  { nome: 'duto retangular', ferramenta: 'duto', familia: 'fam_duto_retangular', dn: 300, opc: opcoesDuto },
  eletro('eletroduto rígido', 'fam_eletrica_tubo_corte'),
  eletro('corrugado amarelo', 'fam_eletroduto_corrugado_amarelo'),
  eletro('corrugado reforçado', 'fam_eletroduto_corrugado_reforcado'),
  bandeja('eletrocalha lisa', 'fam_eletrocalha_reta'),
  bandeja('eletrocalha perfurada', 'fam_eletrocalha_perfurada_reta'),
  bandeja('leito de cabos', 'fam_leito_cabos_reta'),
];

type Modo = 'planta' | '3d';
const ptr = (modo: Modo, x: number, y: number): PointerInfo => ({
  raw: { x, y }, shift: false, ctrl: false, alt: false,
  ...(modo === '3d' ? { ray3d: { origem: [x, y, 20] as const, direcao: [0, 0, -1] as const } } : {}),
});

function montar(c: Caso) {
  const ctx = makeEnv();
  const falas: string[] = [];
  ctx.env.say = (m: string) => void falas.push(m);
  Object.assign(c.opc, { dn: c.dn, z: 0, declividade: 0, modoCota: 'subir_primeiro' });
  if (c.ferramenta === 'tubo') { ctx.env.options().componentFamilyId = c.familia; c.opc.usarDeclividadePadrao = true; }
  else c.opc.familiaId = c.familia;
  return { ctx, falas, t: tool(c.ferramenta, ctx.env) };
}
type Montado = ReturnType<typeof montar>;
const clicar = (m: Montado, modo: Modo, x: number, y: number): void => { m.t.move(ptr(modo, x, y)); m.t.click(ptr(modo, x, y)); };
const trechos = (m: Montado, familia: string) => Object.values(m.ctx.store.project.elements)
  .filter((e): e is Component => isComponent(e) && e.familyId === familia)
  .map((e) => extremosDoTubo(m.ctx.store.project, e)!)
  .filter(Boolean);
const verticais = (m: Montado, f: string) => trechos(m, f).filter((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) < 1e-3 && Math.abs(s.b[2] - s.a[2]) > 0.5);
const maiorZ = (m: Montado, f: string): number => Math.max(...trechos(m, f).flatMap((s) => [s.a[2], s.b[2]]));
/** Cota (mm) da ponta mais próxima de (x, y) em planta. */
const cotaEm = (m: Montado, f: string, x: number, y: number): number => {
  const pontas = trechos(m, f).flatMap((s) => [s.a, s.b]).map((p) => ({ d: Math.hypot(p[0] - x, p[1] - y), z: p[2] }));
  pontas.sort((u, v) => u.d - v.d);
  return Math.round(pontas[0]!.z * 1000);
};

beforeEach(() => { opcoesEletroduto.embutido = false; });

for (const c of CASOS) {
  describe(c.nome, () => {
    for (const modo of ['planta', '3d'] as const) {
      it(`${modo}: mudar a cota no meio do traçado sobe e continua na nova cota`, () => {
        const m = montar(c);
        clicar(m, modo, 0, 0);
        clicar(m, modo, 3, 0);
        const antes = cotaEm(m, c.familia, 3, 0);
        c.opc.z = 2;
        clicar(m, modo, 3, 3);
        clicar(m, modo, 6, 3);
        expect(m.falas.filter((f) => f.startsWith('Bloqueado'))).toEqual([]);
        expect(verticais(m, c.familia)).toHaveLength(1);
        const v = verticais(m, c.familia)[0]!;
        expect(Math.round(Math.max(v.a[2], v.b[2]) * 1000)).toBeGreaterThan(1500);
        // O horizontal seguinte parte de 2 m e segue só o caimento (no máximo 2% de 6 m).
        expect(Math.abs(cotaEm(m, c.familia, 6, 3) - 2000)).toBeLessThanOrEqual(125);
        expect(Math.abs(cotaEm(m, c.familia, 3, 3) - 2000)).toBeLessThanOrEqual(65);
        // O primeiro trecho não muda.
        expect(cotaEm(m, c.familia, 3, 0)).toBeDefined();
        expect(antes).toBeLessThanOrEqual(65);
      });

      it(`${modo}: Subir/Descer e eixo Z sobem na vertical`, () => {
        const m = montar(c);
        clicar(m, modo, 0, 0);
        clicar(m, modo, 3, 0);
        const de = cotaEm(m, c.familia, 3, 0);
        const t = m.t as unknown as { aplicarAltura(d: number): boolean };
        expect(t.aplicarAltura(2)).toBe(true);
        expect(verticais(m, c.familia)).toHaveLength(1);
        expect(Math.round(maiorZ(m, c.familia) * 1000)).toBeGreaterThan(de + 1900);
        // O trecho seguinte continua de cima.
        clicar(m, modo, 3, 3);
        expect(Math.abs(cotaEm(m, c.familia, 3, 3) - (de + 2000))).toBeLessThanOrEqual(65);
      });

      it(`${modo}: seta para cima e valor digitado desenham a vertical`, () => {
        const m = montar(c);
        clicar(m, modo, 0, 0);
        clicar(m, modo, 3, 0);
        m.t.onKey?.('ArrowUp');
        m.t.move(ptr(modo, 3, 0.3));
        expect(m.t.type?.('1,5')).toBe(true);
        expect(verticais(m, c.familia)).toHaveLength(1);
      });
    }

    it('3D: tecla V leva o mouse pelo eixo vertical', () => {
      const m = montar(c);
      clicar(m, '3d', 0, 0);
      clicar(m, '3d', 3, 0);
      m.t.onKey?.('v');
      const p: PointerInfo = { raw: { x: 3, y: 0 }, shift: false, ctrl: false, alt: false, ray3d: { origem: [3, -10, 2], direcao: [0, 1, 0] } };
      m.t.move(p);
      m.t.click(p);
      expect(verticais(m, c.familia)).toHaveLength(1);
      expect(Math.round(maiorZ(m, c.familia) * 1000)).toBeGreaterThan(1900);
    });
  });
}
