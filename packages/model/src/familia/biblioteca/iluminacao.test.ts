import { describe, expect, it } from 'vitest';
import { luzDaInstancia } from '../../luzParaCena.ts';
import { validarFonteDeLuz, type FonteDeLuz } from '../../fonteDeLuz.ts';
import { tentar } from '../expressao.ts';
import { ordemDeAvaliacao } from '../grafo.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_BASE, IDS_OBRIGATORIOS, ILUMINACAO, familiaDaBiblioteca } from './index.ts';

/*
 * Grupo ILUMINAÇÃO da biblioteca (ficha L3, `LUMINARIA §4`). As oito famílias são autorais: geometria de corpo/difusor
 * com as peças do motor (caixa e contorno poligonal) e bloco `luz` em lúmens/kelvin/graus/mm. Os números do teste são
 * literais de catálogo; a intensidade em cd vem da conversão `LUMINARIA §3` conferida à mão.
 */

const IDS = [
  'fam_luz_spot_embutir',
  'fam_luz_plafon',
  'fam_luz_pendente',
  'fam_luz_arandela',
  'fam_luz_piso',
  'fam_luz_painel_led',
  'fam_luz_fita_led',
  'fam_luz_lustre',
] as const;

/** tipo, fluxo (lm) e kind da cena, na ordem de `ILUMINACAO`. */
const CATALOGO: ReadonlyArray<readonly [string, FonteDeLuz['tipo'], number, 'spot' | 'area' | 'point']> = [
  ['fam_luz_spot_embutir', 'spot', 800, 'spot'],
  ['fam_luz_plafon', 'area', 1800, 'area'],
  ['fam_luz_pendente', 'pontual', 900, 'point'],
  ['fam_luz_arandela', 'spot', 400, 'spot'],
  ['fam_luz_piso', 'spot', 700, 'spot'],
  ['fam_luz_painel_led', 'area', 3200, 'area'],
  ['fam_luz_fita_led', 'area', 600, 'area'],
  ['fam_luz_lustre', 'pontual', 2400, 'point'],
];

/** Componente de teste no nível do piso (x = y = 0, z = 2,5 m). */
const componente = { id: 'c1', x: 0, y: 0, z: 2.5, rotation: 0, mirrored: false, values: {} };

/** Avalia parâmetros (na ordem topológica) e as fórmulas de geometria de cada peça: "monta" sem erro. */
function montar(f: Familia): number {
  const ordem = ordemDeAvaliacao(f);
  expect(ordem.ok, `${f.id}: ciclo de fórmulas`).toBe(true);
  if (!ordem.ok) return 0;

  const env: Record<string, Valor> = {};
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  for (const p of f.parametros) if (p.formula === undefined) env[p.id] = tipo?.valores[p.id] ?? p.padrao;

  const expr = new Map<string, string>();
  for (const p of f.parametros) if (p.formula !== undefined) expr.set(p.id, p.formula);
  for (const plano of f.planos) expr.set(plano.id, plano.posicao);
  for (const id of ordem.ordem) {
    const formula = expr.get(id);
    if (formula === undefined) continue;
    const r = tentar(formula, env);
    expect(r.ok, `${f.id}:${id}`).toBe(true);
    if (r.ok) env[id] = r.valor;
  }

  for (const peca of f.pecas) {
    const campos = [...peca.origem, ...peca.tamanho, peca.espessura, ...(peca.quando === undefined ? [] : [peca.quando]), ...(peca.repetir === undefined ? [] : [peca.repetir])];
    for (const campo of campos) expect(tentar(campo, env).ok, `${f.id}/${peca.id}: ${campo}`).toBe(true);
  }
  return f.pecas.length;
}

describe('catálogo de iluminação', () => {
  it('o grupo tem as oito ids obrigatórias, na ordem do catálogo', () => {
    expect(ILUMINACAO.map((f) => f.id)).toEqual([...IDS]);
    expect(IDS_OBRIGATORIOS.iluminacao).toEqual([...IDS]);
    for (const id of IDS) expect(familiaDaBiblioteca(id), id).toBeDefined();
  });

  it('os ids são únicos em toda a BIBLIOTECA_BASE', () => {
    const ids = BIBLIOTECA_BASE.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('cada família resolve, tem luz válida, malha visível e categoria Iluminação', () => {
    for (const f of ILUMINACAO) {
      expect(validarFamilia(f), f.id).toEqual([]);
      // premissa atualizada: liberado pelo dono 11/12
      expect(f.categoria, f.id).toBe('luminaria');
      expect(validarFonteDeLuz(f.luz), f.id).toEqual([]);
      expect(montar(f), `${f.id}: peças visíveis`).toBeGreaterThanOrEqual(1);
    }
  });

  it('fluxo, tipo e kind de cena são exatamente os do catálogo', () => {
    const kinds: string[] = [];
    for (const [id, tipo, fluxo, kind] of CATALOGO) {
      const f = familiaDaBiblioteca(id)!;
      expect(f.luz?.tipo, id).toBe(tipo);
      expect(f.luz?.fluxoLm, id).toBe(fluxo);
      const luz = luzDaInstancia(componente, f);
      expect(luz, id).not.toBeNull();
      expect(luz!.kind, id).toBe(kind);
      expect(luz!.intensity, id).toBeGreaterThan(0);
      kinds.push(luz!.kind);
    }
    expect(kinds).toEqual(['spot', 'area', 'point', 'spot', 'spot', 'area', 'area', 'point']);
  });

  it('arandela de parede (com luz): hInst padrão de 1900 mm e nome distinto da arandela por lâmpada', () => {
    const f = familiaDaBiblioteca('fam_luz_arandela')!;
    const hInst = f.parametros.find((p) => p.id === 'hInst');
    expect(hInst?.padrao).toBe(1900);
    expect(hInst?.min).toBe(0);
    expect(hInst?.max).toBe(2500);
    expect(f.nome).toBe('Arandela de parede (com luz)');
    expect(familiaDaBiblioteca('fam_luminaria_arandela')!.nome).toBe('Arandela de parede (por lâmpada)');
  });

  it('spot de embutir: 800 lm no cone externo de 45° = 1672,66 cd', () => {
    const luz = luzDaInstancia(componente, familiaDaBiblioteca('fam_luz_spot_embutir')!)!;
    // 2π(1 − cos 22,5°) = 0,478279 sr; 800 / 0,478279 = 1672,66 cd
    expect(luz.outerConeDeg).toBe(45);
    expect(luz.innerConeDeg).toBe(25);
    expect(luz.intensity).toBeCloseTo(1672.66, 1);
  });

  it('pendente: 900 lm pontuais = 71,62 cd', () => {
    const luz = luzDaInstancia(componente, familiaDaBiblioteca('fam_luz_pendente')!)!;
    // 900 / (4π) = 71,6197 cd
    expect(luz.intensity).toBeCloseTo(71.62, 2);
  });

  it('sem ativos de terceiros: nenhuma URL nem arquivo IES nas famílias', () => {
    for (const f of ILUMINACAO) {
      expect(JSON.stringify(f), f.id).not.toMatch(/https?:\/\//);
      expect(f.luz?.ies, f.id).toBeUndefined();
    }
  });
});
