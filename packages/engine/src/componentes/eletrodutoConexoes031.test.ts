import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, isComponent, migrateProject, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { malhaDasPecas } from './malha.ts';
import { posicionarConexao, type ConexaoEncontro } from './posicaoConexao.ts';
import { resolverFamilia } from './resolver.ts';
import { resolverNo, type EntradaNo } from './resolvedorNo.ts';
import { TIPOS_TUBULACAO, type TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Luva de eletroduto sem forma (DN 32): a escolha da conexão usa a família e a medida que o catálogo tem; a soldável
 * (20/25) cede o DN 32 para a roscável (3/4” a 4”). Todas as conexões automáticas de todos os diâmetros precisam de geometria.
 */

const TIPO = TIPOS_TUBULACAO.find((t) => t.id === 'eletroduto_pvc_rigido')!;
const ROSCAVEL = 'fam_eletrica_luva_roscavel';

function vertice(fam: Familia, tipoId: string | undefined, valores: Record<string, number | string | boolean>): number {
  const res = resolverFamilia(fam, { ...(tipoId === undefined ? {} : { tipoId }), valores });
  expect(res.erros, fam.id).toEqual([]);
  const corpos = malhaDosCorpos(res.corpos ?? [], { semCortes: true }).solidas;
  const pecas = malhaDasPecas(res.pecas).solidas;
  return corpos.positions.length / 3 + pecas.positions.length / 3;
}

function confereConexao(conexao: ConexaoEncontro): void {
  const fam = familiaDaBiblioteca(conexao.familiaId);
  expect(fam, conexao.familiaId).toBeTruthy();
  const pos = posicionarConexao(fam!, [0, 0, 0], conexao);
  expect(pos, `${conexao.familiaId} DN ${conexao.diametros.join('/')}`).not.toBeNull();
  const valores = { ...pos!.values, ...(fam!.parametros.some((p) => p.id === 'L') ? { L: 1000 } : {}) };
  expect(vertice(fam!, pos!.typeId, valores), `${conexao.familiaId} ${JSON.stringify(valores)}`).toBeGreaterThan(0);
}

function encontro(tipo: TipoTubulacao, dnA: number, dnB: number, dirB: [number, number, number], dirA: [number, number, number] = [1, 0, 0]): EntradaNo {
  return { tipo, no: { tipo: 'encontro', trechos: [{ direcao: dirA, dn: dnA }, { direcao: dirB, dn: dnB }] } };
}

describe('conexões automáticas do eletroduto em todos os diâmetros', () => {
  it('curva 90°, curva 45°, luva e tê têm geometria não vazia em 20, 25 e 32', () => {
    for (const dn of TIPO.bitolas ?? []) {
      const luva = resolverNo(encontro(TIPO, dn, dn, [-1, 0, 0]));
      expect(luva.status).toBe('ok');
      if (luva.status === 'ok') {
        expect(luva.conexao.tipo).toBe('luva');
        expect(luva.conexao.familiaId).toBe(dn === 32 ? ROSCAVEL : 'fam_eletrica_luva');
        confereConexao(luva.conexao);
      }
      const curva90 = resolverNo(encontro(TIPO, dn, dn, [0, 1, 0]));
      expect(curva90.status).toBe('ok');
      if (curva90.status === 'ok') {
        expect(curva90.conexao.tipo).toBe('curva90');
        confereConexao(curva90.conexao);
      }
      const curva45 = resolverNo(encontro(TIPO, dn, dn, [-Math.SQRT1_2, Math.SQRT1_2, 0]));
      expect(curva45.status).toBe('ok');
      if (curva45.status === 'ok') {
        expect(curva45.conexao.tipo).toBe('curva45');
        confereConexao(curva45.conexao);
      }
      const te = resolverNo({
        tipo: TIPO,
        no: { tipo: 'derivacao', principal: { rumoA: [1, 0, 0], rumoB: [-1, 0, 0], dn }, ramal: { direcao: [0, 1, 0], dn } },
      });
      expect(te.status).toBe('ok');
      if (te.status === 'ok') {
        expect(te.conexao.tipo).toBe('te');
        confereConexao(te.conexao);
      }
    }
  });

  it('reduções 25×20, 32×20 e 32×25 do eletroduto têm geometria não vazia', () => {
    for (const [maior, menor] of [[25, 20], [32, 20], [32, 25]] as const) {
      const r = resolverNo(encontro(TIPO, maior, menor, [-1, 0, 0]));
      expect(r.status).toBe('ok');
      if (r.status === 'ok') {
        expect(r.conexao.tipo).toBe('reducao');
        confereConexao(r.conexao);
      }
    }
  });

  it('todas as famílias elétricas do catálogo (curvas, luvas, redução, tê e caixas) têm vértices em todos os seus tipos', () => {
    for (const fam of BIBLIOTECA_MEP.filter((f) => f.id.startsWith('fam_eletrica_'))) {
      for (const tipo of fam.tipos) {
        expect(vertice(fam, tipo.id, tipo.valores), `${fam.id}/${tipo.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('luva roscável: medidas de 3/4” a 4” com as cotas do catálogo (1” = DN 32, C 46, B 21,5)', () => {
    const fam = familiaDaBiblioteca(ROSCAVEL)!;
    expect(fam.tipos.map((t) => t.valores.DN)).toEqual([25, 32, 40, 50, 60, 85, 110]);
    const res = resolverFamilia(fam, { valores: { DN: 32, L: 1000 } });
    expect(res.erros).toEqual([]);
    expect(res.env.C).toBe(46);
    expect(res.env.B).toBe(21.5);
    expect(vertice(fam, undefined, { DN: 32, L: 1000 })).toBeGreaterThan(0);
  });
});

describe('luva fora do catálogo e arquivo antigo', () => {
  it('sem luva compatível no catálogo: não cria peça, devolve aviso com a peça e as bitolas vendidas', () => {
    const tipo: TipoTubulacao = { ...TIPO, catalogo: { serie: 'série de teste', pecas: { luva: { bitolas: [20, 25] } } } };
    const r = resolverNo(encontro(tipo, 32, 32, [-1, 0, 0]));
    expect(r.status).toBe('sem_solucao');
    if (r.status === 'sem_solucao') {
      expect(r.codigo).toBe('peca_fora_do_catalogo');
      expect(r.motivoPeca).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'luva', dn: 32, bitolas: [20, 25] });
      expect(r.motivo).toContain('luva DN 32');
    }
  });

  it('família de projeto que não tem a medida pedida não vira peça invisível: usa a alternativa ou avisa', () => {
    const luva = familiaDaBiblioteca('fam_eletrica_luva')!;
    const r = resolverNo({ ...encontro(TIPO, 32, 32, [-1, 0, 0]), familias: { [luva.id]: luva } });
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.conexao.familiaId).toBe(ROSCAVEL);

    const roscavel = structuredClone(familiaDaBiblioteca(ROSCAVEL)!);
    roscavel.parametros = roscavel.parametros.map((p) => (p.id === 'DN' ? { ...p, opcoes: (p.opcoes ?? []).filter((o) => o.valor !== 32) } : p));
    roscavel.tipos = roscavel.tipos.filter((t) => t.valores.DN !== 32);
    const sem = resolverNo({ ...encontro(TIPO, 32, 32, [-1, 0, 0]), familias: { [luva.id]: luva, [ROSCAVEL]: roscavel } });
    expect(sem.status).toBe('sem_solucao');
    if (sem.status === 'sem_solucao') {
      expect(sem.codigo).toBe('peca_fora_do_catalogo');
      expect(sem.motivoPeca).toMatchObject({ peca: 'luva', dn: 32 });
    }
  });

  it('projeto salvo com luva soldável DN 32 abre e a peça aparece no aviso da rede (conexao_sem_peca)', () => {
    const p: Project = createEmptyProject('antigo');
    p.componentFamilies = { fam_eletrica_luva: structuredClone(familiaDaBiblioteca('fam_eletrica_luva')!) };
    const c = { id: 'luva32', kind: 'component', familyId: 'fam_eletrica_luva', typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { DN: 32 } } as Component;
    p.elements = { luva32: c };
    const avisos = diagnosticarRede(p).filter((d) => d.codigo === 'conexao_sem_peca' && d.elementId === 'luva32');
    expect(avisos).toEqual([{ codigo: 'conexao_sem_peca', elementId: 'luva32', pecaCatalogo: 'luva', motivoCatalogo: 'bitola_fora_da_serie', valor: 32 }]);
  });
});

describe('modelos da pasta modelos sem componente de zero vértices', () => {
  it('todos os componentes dos modelos têm malha (corpos ou peças) com pelo menos um vértice', () => {
    const dir = fileURLToPath(new URL('../../../../modelos/', import.meta.url));
    for (const arquivo of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
      const p = migrateProject(JSON.parse(readFileSync(join(dir, arquivo), 'utf8')));
      for (const e of Object.values(p.elements)) {
        if (!isComponent(e)) continue;
        const res = resolverComponente(p, e);
        const corpos = malhaDosCorpos(res.corpos ?? [], { semCortes: true }).solidas;
        const pecas = malhaDasPecas(res.pecas).solidas;
        expect(corpos.positions.length + pecas.positions.length, `${arquivo}: ${e.id} (${e.familyId})`).toBeGreaterThan(0);
      }
    }
  }, 180_000);
});
