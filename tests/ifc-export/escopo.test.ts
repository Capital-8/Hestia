/**
 * O IFC se declara ReferenceView: nenhuma entidade fora dessa vista pode sair em projeto algum, e o dado que ela levava
 * sai pela equivalente permitida (camadas, dispositivo na caixa, lote, linhas e cores). Os nomes em `escopo-fora.json`
 * são os da regra de escopo.
 */
import { ifcGuid } from '../../packages/io/src/ifc/ifcGuid.ts';
import { readFileSync } from 'node:fs';
import { definirGerenciadorDaCortina, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo, definirGerenciadorDoTerreno } from '@hestia/engine';
import { GerenciadorKernelV2 } from '@hestia/geom';
import { importIfc } from '@hestia/io';
import { isComponent, isCurtainType, isWall, migrateProject, type Project } from '@hestia/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { projectIfc } from '../../apps/web/src/editor/ifcExport.ts';
import { projetoSobradoMep } from '../../scripts/ifc-quality/fixture-sobrado.ts';
import { projetoTodosOsElementos } from '../../scripts/ifc-quality/fixture-todos.ts';
import FORA from './escopo-fora.json' with { type: 'json' };

const TS = new Date('2026-01-01T12:00:00Z');

function modelo(nome: string): Project {
  return migrateProject(JSON.parse(readFileSync(new URL(`../../modelos/${nome}.hestia.json`, import.meta.url), 'utf8')));
}

interface Ent {
  tipo: string;
  args: string;
}

const ler = (texto: string): Map<number, Ent> => new Map([...texto.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)].map((m) => [Number(m[1]), { tipo: m[2]!, args: m[3]! }]));
const refs = (s: string): number[] => [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

const PROJETOS: Array<[string, () => Project]> = [
  ['arquitetura', () => modelo('casa-vitrine')],
  ['estrutural', () => modelo('casa-vitrine-estrutural')],
  ['elétrica', () => modelo('casa-vitrine-eletrica')],
  ['todos os elementos', projetoTodosOsElementos],
  ['instalações do sobrado', projetoSobradoMep],
];

beforeAll(async () => {
  const ger = await GerenciadorKernelV2.dosBytes(readFileSync(new URL('../../packages/geom/assets/geom_wasm.wasm', import.meta.url)));
  for (const definir of [definirGerenciadorDaCortina, definirGerenciadorDoTerreno, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo]) definir(() => ger);
});

describe.each(PROJETOS)('escopo do IFC: %s', (_nome, criar) => {
  let p: Project;
  let ents: Map<number, Ent>;
  beforeAll(() => {
    p = criar();
    ents = ler(projectIfc(p, TS, 'pt'));
  }, 120_000);

  const de = (tipo: string): Array<[number, Ent]> => [...ents].filter(([, e]) => e.tipo === tipo);

  it('não emite entidade fora da vista declarada', () => {
    const proibidas = new Set<string>(FORA);
    const emitidas = [...new Set([...ents.values()].map((e) => e.tipo))].filter((t) => proibidas.has(t));
    expect(emitidas).toEqual([]);
  });

  it('cada camada de parede sai com a sua espessura, na ordem do tipo', () => {
    const espessuras = new Map<number, number[]>();
    for (const [, rel] of de('IFCRELDEFINESBYPROPERTIES')) {
      const [alvo, conjunto] = refs(rel.args).slice(-2) as [number, number];
      if (ents.get(conjunto)?.tipo !== 'IFCELEMENTQUANTITY' || ents.get(alvo)?.tipo !== 'IFCWALL') continue;
      for (const q of refs(ents.get(conjunto)!.args)) {
        if (ents.get(q)?.tipo !== 'IFCPHYSICALCOMPLEXQUANTITY') continue;
        const largura = ents.get(refs(ents.get(q)!.args)[0]!)!;
        espessuras.set(alvo, [...(espessuras.get(alvo) ?? []), Number(largura.args.split(',')[3])]);
      }
    }
    const esperadas = Object.values(p.elements)
      .filter(isWall)
      // Cortina não tem camadas: é feita de painéis e montantes.
      .filter((w) => !isCurtainType(p.wallTypes[w.typeId]!))
      .map((w) => (p.wallTypes[w.typeId]?.layers ?? []).filter((l) => l.thickness > 0).map((l) => Number(l.thickness.toFixed(6))))
      .filter((l) => l.length > 0);
    const chave = (l: number[]): string => l.join('+');
    const vistas = [...espessuras.values()].map(chave);
    for (const tipo of new Set(esperadas.map(chave))) expect(vistas).toContain(tipo);
  });

  it('todo item de superfície de produto com material colorido tem estilo próprio', () => {
    const comEstilo = new Set(de('IFCSTYLEDITEM').map(([, e]) => refs(e.args)[0]!));
    const semEstilo: string[] = [];
    const conferir = (item: number): void => {
      const e = ents.get(item)!;
      if (e.tipo === 'IFCMAPPEDITEM') {
        if (comEstilo.has(item)) return;
        const mapa = ents.get(refs(e.args)[0]!)!;
        for (const sub of refs(ents.get(refs(mapa.args)[1]!)!.args.slice(ents.get(refs(mapa.args)[1]!)!.args.indexOf(',(')))) conferir(sub);
      } else if (['IFCEXTRUDEDAREASOLID', 'IFCTRIANGULATEDFACESET', 'IFCPOLYGONALFACESET'].includes(e.tipo) && !comEstilo.has(item)) semEstilo.push(e.tipo);
    };
    const paredesELajes = [...de('IFCWALL'), ...de('IFCSLAB'), ...de('IFCCOVERING'), ...de('IFCCOLUMN'), ...de('IFCBEAM')];
    for (const [, produto] of paredesELajes) {
      const forma = refs(produto.args).find((r) => ents.get(r)?.tipo === 'IFCPRODUCTDEFINITIONSHAPE');
      if (forma === undefined) continue;
      for (const rep of refs(ents.get(forma)!.args)) {
        const r = ents.get(rep)!;
        if (!r.args.includes("'Body'")) continue;
        for (const item of refs(r.args.slice(r.args.indexOf(',(')))) conferir(item);
      }
    }
    expect(semEstilo).toEqual([]);
  });

  it('dispositivo em caixa sai agregado a ela, sem contenção própria e com a colocação relativa à da caixa', () => {
    const esperados = Object.values(p.elements).filter((e) => isComponent(e) && e.caixaId !== undefined && p.elements[e.caixaId] !== undefined).length;
    const caixas = new Set(Object.values(p.elements).flatMap((e) => (isComponent(e) && e.caixaId !== undefined ? [ifcGuid(`component:${e.caixaId}`)] : [])));
    const relacoes = de('IFCRELAGGREGATES').filter(([, e]) => caixas.has(ents.get(refs(e.args)[0]!)!.args.slice(1, 23)));
    const agregados = relacoes.flatMap(([, e]) => refs(e.args).slice(1));
    expect(agregados).toHaveLength(esperados);
    const contidos = new Set(de('IFCRELCONTAINEDINSPATIALSTRUCTURE').flatMap(([, e]) => refs(e.args).slice(0, -1)));
    expect(agregados.filter((id) => contidos.has(id))).toEqual([]);
    const colocacao = (id: number): number => refs(ents.get(id)!.args).find((r) => ents.get(r)!.tipo === 'IFCLOCALPLACEMENT')!;
    for (const [, e] of relacoes) {
      const [caixa, ...dispositivos] = refs(e.args);
      for (const d of dispositivos) expect(refs(ents.get(colocacao(d))!.args)[0]).toBe(colocacao(caixa!));
    }
  });
});

describe('escopo do IFC: casos próprios', () => {
  it('reimportar um arquivo sem os dados próprios devolve as camadas com espessura e ordem', () => {
    const p = modelo('casa-vitrine');
    // Sem os conjuntos próprios (`Hestia_*`) a importação é a genérica, como a de um arquivo de outro programa.
    const texto = projectIfc(p, TS, 'pt').replace(/'Hestia_/g, "'Outro_");
    const voltou = importIfc(texto).project;
    const assinatura = (projeto: Project): Set<string> =>
      new Set(
        Object.values(projeto.elements)
          .filter(isWall)
          .map((w) => (projeto.wallTypes[w.typeId]?.layers ?? []).filter((l) => l.thickness > 0))
          .filter((l) => l.length > 1)
          .map((l) => l.map((c) => `${projeto.materials[c.materialId]?.name}:${c.thickness.toFixed(3)}`).join('+')),
      );
    const originais = assinatura(p);
    const lidas = assinatura(voltou);
    expect(lidas.size).toBeGreaterThan(0);
    for (const tipo of lidas) expect(originais).toContain(tipo);
  }, 120_000);
});
