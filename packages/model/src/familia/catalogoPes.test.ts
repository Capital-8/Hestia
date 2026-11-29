import { describe, expect, it } from 'vitest';
import { CATALOGO_PADRAO, exportarCatalogo, importarCatalogo, validarCatalogo, type Catalogo, type FerragemCatalogo } from './catalogo.ts';

/* Pés de armário, rodízios, nivelador (ficha M-C2a) e ferragens de móveis com forma (E10). Valores ILUSTRATIVOS
   escritos à mão: não derivar do código. */

const IDS_ANTIGOS = ['dobradica', 'corredica', 'puxador', 'pino', 'cavilha', 'pe', 'minifix'];
const IDS_NOVOS = ['pe_armario_100', 'pe_armario_regulavel_100_150', 'pe_armario_regulavel_150_200', 'pe_roldana_75', 'pe_roldana_100_freio', 'pe_nivelador_metal'];
/** Ferragens de móveis (E10), na ordem de `FERRAGENS_MOVEIS`. */
const IDS_FERRAGENS = [
  'pux_barra_160', 'pux_barra_320', 'pux_cava_perfil', 'pux_botao_30', 'pux_embutido_120', 'pux_nenhum',
  'dob_reta', 'dob_curva', 'dob_supercurva', 'dob_reta_amort', 'dob_curva_amort', 'dob_supercurva_amort',
  'cor_telescopica_450', 'cor_telescopica_amort_450', 'cor_oculta_450', 'cor_oculta_amort_450',
];

const porId = (id: string): FerragemCatalogo | undefined => CATALOGO_PADRAO.ferragens.find((f) => f.id === id);
const novo = (): Catalogo => structuredClone(CATALOGO_PADRAO);
const soFerragem = (ferragem: Record<string, unknown>): Catalogo => ({
  chapas: [],
  fitas: [],
  ferragens: [ferragem as unknown as FerragemCatalogo],
});

describe('catálogo padrão: pés, nivelador e ferragens de móveis', () => {
  it('tem exatamente os 6 pés e as 16 ferragens novos, além dos 7 antigos', () => {
    const novos = CATALOGO_PADRAO.ferragens.map((f) => f.id).filter((id) => !IDS_ANTIGOS.includes(id));
    expect(novos).toEqual([...IDS_NOVOS, ...IDS_FERRAGENS]);
    expect(CATALOGO_PADRAO.ferragens).toHaveLength(29);
  });

  it('cada item novo tem valores literais e está marcado como ilustrativo', () => {
    expect(porId('pe_armario_100')).toEqual({ id: 'pe_armario_100', nome: 'Pé regulável para armário 100 mm', unidade: 'un', custo: 6, alturaMin: 100, alturaMax: 100, cargaKg: 40, ilustrativo: true });
    expect(porId('pe_armario_regulavel_100_150')).toEqual({ id: 'pe_armario_regulavel_100_150', nome: 'Pé regulável para armário 100–150 mm', unidade: 'un', custo: 9, alturaMin: 100, alturaMax: 150, cargaKg: 50, ilustrativo: true });
    expect(porId('pe_armario_regulavel_150_200')).toEqual({ id: 'pe_armario_regulavel_150_200', nome: 'Pé regulável para armário 150–200 mm', unidade: 'un', custo: 9, alturaMin: 150, alturaMax: 200, cargaKg: 50, ilustrativo: true });
    expect(porId('pe_roldana_75')).toEqual({ id: 'pe_roldana_75', nome: 'Pé com roldana (rodízio) de 75 mm', unidade: 'un', custo: 18, alturaMin: 75, alturaMax: 75, cargaKg: 35, ilustrativo: true });
    expect(porId('pe_roldana_100_freio')).toEqual({ id: 'pe_roldana_100_freio', nome: 'Pé com roldana (rodízio) de 100 mm com freio', unidade: 'un', custo: 28, alturaMin: 100, alturaMax: 100, cargaKg: 60, ilustrativo: true });
    expect(porId('pe_nivelador_metal')).toEqual({ id: 'pe_nivelador_metal', nome: 'Pé nivelador de metal', unidade: 'un', custo: 12, alturaMin: 20, alturaMax: 40, cargaKg: 80, ilustrativo: true });
  });

  it('o "Pé regulável" antigo não mudou', () => {
    expect(porId('pe')).toEqual({ id: 'pe', nome: 'Pé regulável', unidade: 'un', custo: 4 });
  });

  it('validarCatalogo do padrão continua sem nenhum problema (linha de base: 0)', () => {
    expect(validarCatalogo(CATALOGO_PADRAO)).toEqual([]);
  });

  it('a restauração do padrão (cópia do padrão) traz os itens novos', () => {
    const restaurado = structuredClone(CATALOGO_PADRAO);
    expect(restaurado.ferragens.map((f) => f.id)).toEqual(expect.arrayContaining(IDS_NOVOS));
  });
});

describe('validarCatalogo: campos opcionais de ferragem', () => {
  it('alturaMin maior que alturaMax: 1 problema', () => {
    const c = novo();
    c.ferragens.find((f) => f.id === 'pe_armario_regulavel_150_200')!.alturaMax = 100;
    expect(validarCatalogo(c)).toHaveLength(1);
  });

  it('cargaKg igual a 0: 1 problema', () => {
    const c = novo();
    c.ferragens.find((f) => f.id === 'pe_nivelador_metal')!.cargaKg = 0;
    expect(validarCatalogo(c)).toHaveLength(1);
  });

  it('alturaMin NaN: 1 problema (sem problema extra de ordem)', () => {
    const c = novo();
    c.ferragens.find((f) => f.id === 'pe_roldana_75')!.alturaMin = Number.NaN;
    expect(validarCatalogo(c)).toHaveLength(1);
  });

  it('ilustrativo que não é booleano: 1 problema', () => {
    expect(validarCatalogo(soFerragem({ id: 'x', nome: 'X', unidade: 'un', ilustrativo: 'sim' }))).toHaveLength(1);
  });

  it('ferragem antiga, sem nenhum campo novo: 0 problemas', () => {
    expect(validarCatalogo(soFerragem({ id: 'pe', nome: 'Pé regulável', unidade: 'un', custo: 4 }))).toEqual([]);
  });
});

describe('importar e exportar com os campos novos', () => {
  it('ida e volta do padrão (pelo JSON) preserva os campos novos', () => {
    const ida = JSON.parse(JSON.stringify(exportarCatalogo(CATALOGO_PADRAO)));
    const volta = importarCatalogo(ida);
    expect(volta.ignorados).toEqual([]);
    for (const id of [...IDS_NOVOS, ...IDS_FERRAGENS]) expect(volta.catalogo.ferragens.find((f) => f.id === id)).toEqual(porId(id));
    expect(volta.catalogo).toEqual(CATALOGO_PADRAO);
  });

  it('importar um arquivo sem os campos novos continua válido', () => {
    const antigo = { formato: 'hestia-catalogo', versao: 1, catalogo: { chapas: [], fitas: [], ferragens: [{ id: 'pe', nome: 'Pé regulável', unidade: 'un', custo: 4 }] } };
    const r = importarCatalogo(antigo);
    expect(r.ignorados).toEqual([]);
    expect(r.catalogo.ferragens).toEqual([{ id: 'pe', nome: 'Pé regulável', unidade: 'un', custo: 4 }]);
  });

  it('um item importado com faixa invertida é ignorado com o id', () => {
    const arquivo = exportarCatalogo(soFerragem({ id: 'pe_ruim', nome: 'Pé ruim', unidade: 'un', alturaMin: 150, alturaMax: 100 }));
    const r = importarCatalogo(JSON.parse(JSON.stringify(arquivo)));
    expect(r.catalogo.ferragens).toEqual([]);
    expect(r.ignorados).toHaveLength(1);
    expect(r.ignorados[0]).toMatchObject({ tipo: 'ferragem', id: 'pe_ruim' });
  });
});
