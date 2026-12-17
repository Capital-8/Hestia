import { describe, expect, it } from 'vitest';
import { analisarPartes, categoriaDoItem, partesDaFamilia, reunirItem, separarItem, type ItensAtivos } from './partes.ts';
import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Parametro } from './tipos.ts';
import type { Corpo } from './tiposCorpo.ts';

const cm = (id: string, nome: string, p: Partial<Corpo> & { c?: string; larg?: string; x?: string; z?: string } = {}): Corpo => ({
  id, nome, papel: 'corpo',
  forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: p.larg ?? '50', altura: '50' }, comprimento: p.c ?? '100' },
  quadro: { origem: [p.x ?? '0', '0', p.z ?? '0'] },
  ...(p.material === undefined ? {} : { material: p.material }),
  ...(p.quando === undefined ? {} : { quando: p.quando }),
  ...(p.grupo === undefined ? {} : { grupo: p.grupo }),
});
const num = (id: string, nome: string, padrao: number, extra: Partial<Parametro> = {}): Parametro => ({ id, nome, tipo: 'comprimento', escopo: 'instancia', padrao, min: 10, max: 2000, ...extra });

/** Banco com 4 pés (altura e espessura próprias), um assento e uma travessa que só mexe na largura. */
function banco(): Familia {
  return {
    formato: FAMILIA_FORMATO, versao: FAMILIA_VERSAO, id: 'fam_teste', nome: 'Banco', categoria: 'mobiliario', disciplina: 'mobiliario' as never,
    unidade: 'mm', hospedagem: 'nivel', origem: 'canto', planos: [], pecas: [], aninhados: [], ferragens: [],
    parametros: [
      num('L', 'Largura', 1200), num('A', 'Altura', 450), num('P', 'Profundidade', 350),
      num('hPe', 'Altura dos pés', 400),
      num('ePe', 'Espessura dos pés', 50),
      { id: 'estilo', nome: 'Estilo dos pés', tipo: 'enum', escopo: 'instancia', padrao: 'reto', opcoes: [{ valor: 'reto' }, { valor: 'cone' }] },
      { id: 'matPe', nome: 'Material dos pés', tipo: 'enum', escopo: 'instancia', padrao: 'comp_carvalho', opcoes: [{ valor: 'comp_carvalho' }, { valor: 'comp_grafite' }] },
      { id: 'matAss', nome: 'Material do assento', tipo: 'enum', escopo: 'instancia', padrao: 'comp_carvalho', opcoes: [{ valor: 'comp_carvalho' }, { valor: 'comp_grafite' }] },
      { id: 'aTotal', nome: 'Cálculo', tipo: 'comprimento', escopo: 'instancia', padrao: 0, formula: 'hPe + 50' },
      { id: 'hAss', nome: 'Espessura do assento', tipo: 'comprimento', escopo: 'instancia', padrao: 50 },
    ],
    corpos: [
      cm('pe1', 'Pé esquerdo frontal', { larg: 'ePe', c: 'hPe', material: 'matPe', quando: 'estilo == "reto"', x: '0' }),
      cm('pe2', 'Pé direito frontal', { larg: 'ePe', c: 'hPe', material: 'matPe', quando: 'estilo == "reto"', x: 'L - ePe' }),
      cm('peC1', 'Pé cônico esquerdo', { larg: 'ePe', c: 'hPe', material: 'matPe', quando: 'estilo == "cone"' }),
      cm('assento', 'Assento', { larg: 'L', c: 'hAss', material: 'matAss', z: 'aTotal' }),
      cm('travessa', 'Travessa frontal', { larg: 'L - 100', c: '30', z: '100' }),
    ],
    tipos: [{ id: 'padrao', nome: 'Padrão', valores: {} }], tipoPadrao: 'padrao',
  } as Familia;
}
const ativosDe = (f: Familia, estilo = 'reto'): ItensAtivos => ({
  corpos: (f.corpos ?? []).filter((c) => c.quando === undefined || c.quando.includes(`"${estilo}"`)).map((c) => ({ id: c.id, nome: c.nome })),
  pecas: [],
});

describe('categoria pelo nome', () => {
  it.each([
    ['Pé palito 1', 'pe'], ['Perna frontal esquerda afunilada', 'pe'], ['Perna traseira esquerda contínua com o montante', 'pe'],
    ['Pé em disco', 'pe'], ['Coluna cilíndrica', 'pe'], ['Braço esquerdo', 'braco'], ['Coxim do braço direito', 'braco'],
    ['Prolongamento da perna (apoio do braço)', 'braco'], ['Almofada de assento 1', 'assento'], ['Assento de madeira', 'assento'],
    ['Encosto 1', 'encosto'], ['Fundo das costas', 'encosto'], ['Travessa superior do encosto', 'encosto'], ['Painel do encosto', 'encosto'],
    ['Almofada de encosto solta 1', 'encosto'], ['Cabeceira estofada', 'cabeceira'], ['Colchão (lados)', 'colchao'], ['Lençol', 'colchao'],
    ['Vivo da borda de baixo', 'colchao'], ['Travesseiro 1', 'travesseiro'], ['Almofada decorativa 1', 'travesseiro'],
    ['Tampo retangular', 'tampo'], ['Tábua colada (veio deslocado) 1', 'tampo'], ['Aba traseira', 'tampo'],
    ['Avental frontal', 'travessa'], ['Saia lateral esquerda', 'travessa'], ['Travessa lateral direita', 'travessa'], ['Grampo Z frontal 1', 'travessa'],
    ['Base da cama', 'estrutura'], ['Base estofada', 'estrutura'],
  ])('%s → %s', (nome, cat) => { expect(categoriaDoItem(nome)).toBe(cat); });

  it('usa o papel quando o nome não diz', () => {
    expect(categoriaDoItem('Peça', 'porta')).toBe('porta');
    expect(categoriaDoItem('Peça', 'lateral')).toBe('caixa');
    expect(categoriaDoItem('Peça')).toBe('outro');
  });
});

describe('partes do móvel', () => {
  it('junta todos os pés numa parte e mantém as demais', () => {
    const f = banco();
    const partes = partesDaFamilia(f, ativosDe(f));
    expect(partes.map((p) => p.id)).toEqual(['pe', 'assento', 'travessa']);
    const pes = partes.find((p) => p.id === 'pe')!;
    expect(pes.itens.map((i) => i.id)).toEqual(['pe1', 'pe2']);
    expect(partes.find((p) => p.id === 'assento')?.itens).toHaveLength(1);
  });

  it('só os itens ativos entram: trocar o estilo troca os pés da parte', () => {
    const f = banco();
    expect(partesDaFamilia(f, ativosDe(f, 'cone')).find((p) => p.id === 'pe')!.itens.map((i) => i.id)).toEqual(['peC1']);
  });
});

describe('parâmetros que afetam cada parte (pelas fórmulas)', () => {
  const f = banco();
  const partes = partesDaFamilia(f, ativosDe(f));
  const analise = analisarPartes(f, partes);
  const ids = (l: Array<{ parametro: Parametro }>): string[] => l.map((x) => x.parametro.id);

  it('o pé mostra modelo, altura, espessura e material, e a largura só como posição geral', () => {
    const a = analise.get('pe')!;
    expect(ids(a.principais).sort()).toEqual(['ePe', 'estilo', 'hPe', 'matPe']);
    expect(ids(a.gerais)).toEqual(['L']);
    expect(a.semParametros).toBe(false);
  });

  it('segue o parâmetro calculado até a origem: o assento depende de hPe pela posição', () => {
    const a = analise.get('assento')!;
    expect(ids(a.principais).sort()).toEqual(['hAss', 'matAss']);
    expect(ids(a.posicao)).toEqual(['hPe']);
  });

  it('não mostra o que não afeta a parte', () => {
    const a = analise.get('pe')!;
    expect(ids([...a.principais, ...a.posicao, ...a.gerais])).not.toContain('matAss');
    expect(ids([...a.principais, ...a.posicao, ...a.gerais])).not.toContain('hAss');
  });

  it('diz que parâmetro também afeta outras partes', () => {
    const hPe = analise.get('pe')!.principais.find((x) => x.parametro.id === 'hPe')!;
    expect(hPe.tambemAfeta).toEqual([]);
    const posicaoAssento = analise.get('assento')!.posicao[0]!;
    expect(posicaoAssento.tambemAfeta).toContain('pe');
  });

  it('parte só com as medidas do móvel mostra L, A e P; sem nenhuma fórmula não tem parâmetros', () => {
    const g = banco();
    g.corpos = [cm('so', 'Cabeceira', { larg: 'L', c: 'A' }), cm('fixo', 'Pé fixo')];
    const p = partesDaFamilia(g, ativosDe(g));
    const a = analisarPartes(g, p);
    expect(ids(a.get('cabeceira')!.principais)).toEqual(['L', 'A']);
    expect(a.get('pe')!.semParametros).toBe(true);
  });
});

describe('editar só este', () => {
  it('separa o pé: ganha cópias das medidas e do material; os outros pés não mudam', () => {
    const f = banco();
    expect(separarItem(f, 'corpo', 'pe1')).toBeNull();
    const pe1 = f.corpos!.find((c) => c.id === 'pe1')!;
    expect(pe1.grupo).toBe('solo:pe1');
    expect(pe1.material).toBe('matPe__pe1');
    const idsCopias = f.parametros.filter((p) => p.grupo === 'solo:pe1').map((p) => p.id).sort();
    expect(idsCopias).toEqual(['ePe__pe1', 'hPe__pe1', 'matPe__pe1']);
    const pe2 = f.corpos!.find((c) => c.id === 'pe2')!;
    expect(pe2.material).toBe('matPe');
    expect(JSON.stringify(pe2)).not.toContain('__');
    expect(JSON.stringify(pe1)).toContain('hPe__pe1');
    // o seletor de modelo e as medidas gerais continuam compartilhados
    expect(pe1.quando).toBe('estilo == "reto"');
  });

  it('a parte separada aparece sozinha e com os parâmetros próprios', () => {
    const f = banco();
    separarItem(f, 'corpo', 'pe1');
    const partes = partesDaFamilia(f, ativosDe(f));
    expect(partes.map((p) => p.id)).toContain('solo:pe1');
    expect(partes.find((p) => p.id === 'pe')!.itens.map((i) => i.id)).toEqual(['pe2']);
    const a = analisarPartes(f, partes).get('solo:pe1')!;
    expect(a.principais.map((x) => x.parametro.id).sort()).toEqual(['ePe__pe1', 'estilo', 'hPe__pe1', 'matPe__pe1']);
  });

  it('copia também os cálculos que dependem das medidas copiadas', () => {
    const f = banco();
    f.corpos = f.corpos!.map((c) => (c.id === 'assento' ? { ...c, quadro: { origem: ['0', '0', 'aTotal'] } } : c));
    f.corpos!.push(cm('pe9', 'Pé extra', { c: 'aTotal' }));
    expect(separarItem(f, 'corpo', 'pe9')).toBeNull();
    const ids = f.parametros.filter((p) => p.grupo === 'solo:pe9').map((p) => p.id).sort();
    expect(ids).toEqual(['aTotal__pe9', 'hPe__pe9']);
    expect(f.parametros.find((p) => p.id === 'aTotal__pe9')!.formula).toBe('hPe__pe9 + 50');
  });

  it('recusa item inexistente e item já separado', () => {
    const f = banco();
    expect(separarItem(f, 'corpo', 'nao_existe')).toMatch(/não existe/);
    separarItem(f, 'corpo', 'pe1');
    expect(separarItem(f, 'corpo', 'pe1')).toMatch(/já está separado/);
  });

  it('reunir devolve a família exatamente como estava', () => {
    const f = banco();
    const antes = structuredClone(f);
    separarItem(f, 'corpo', 'pe1');
    expect(f).not.toEqual(antes);
    expect(reunirItem(f, 'corpo', 'pe1')).toBeNull();
    expect(f).toEqual(antes);
    expect(reunirItem(f, 'corpo', 'pe1')).toMatch(/não está separado/);
  });
});
