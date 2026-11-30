import type { ModoInteracao3DFamilia } from '@hestia/render';
import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import {
  alvoPadraoDaCamada,
  camadaDaFerramenta,
  camadaDoModo,
  CAMADAS,
  CHAVE_NIVEL,
  contextoDoPainel,
  FERRAMENTAS,
  ferramentasDaCamada,
  guardarNivel,
  INFO_CAMADA,
  lerNivelGuardado,
  modoAoTrocarDeCamada,
  modoVisivelNoNivel,
  secoesDoPainel,
  secoesSoDoAvancado,
  selecionarEstaAtivo,
  type SelecaoDoPainel,
} from './camadas.ts';

const TODOS_OS_MODOS: ModoInteracao3DFamilia[] = [
  'selecionar', 'prateleira', 'divisoria', 'frente', 'fachada_dividir', 'fachada_porta', 'fachada_gaveta', 'porta', 'gavetas', 'gaveta_interna', 'cabideiro',
  'ripado', 'sapateira', 'tampo', 'tamponamento', 'recorte', 'material_conta_gotas', 'fita_borda',
];
const nada: SelecaoDoPainel = { sel: null, aninhadosSel: [], parteSel: null, vaoSel: null };

describe('ferramentas por camada', () => {
  it('são cinco camadas, na ordem Caixa, Interior, Fachada, Acabamento, Montagem', () => {
    expect(CAMADAS).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
  });

  it('cada ferramenta existe uma só vez e pertence a uma só camada', () => {
    const ids = FERRAMENTAS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of FERRAMENTAS) expect(camadaDaFerramenta(f.id)).toBe(f.camada);
    expect(camadaDaFerramenta('nao_existe')).toBeNull();
  });

  it('todo modo 3D (menos Selecionar) abre exatamente uma ferramenta de uma camada', () => {
    for (const modo of TODOS_OS_MODOS.filter((m) => m !== 'selecionar')) {
      const donas = FERRAMENTAS.filter((f) => f.modo3d === modo);
      expect(donas, modo).toHaveLength(1);
      expect(camadaDoModo(modo), modo).toBe(donas[0]!.camada);
    }
    expect(camadaDoModo('selecionar')).toBeNull();
  });

  it('Caixa tem tampo e recorte; Interior tem prateleira, divisória, gavetas, gaveta interna, cabideiro, ripado e sapateira', () => {
    expect(ferramentasDaCamada('caixa', 'basico').map((f) => f.modo3d)).toEqual(['selecionar', 'tampo', 'recorte']);
    expect(ferramentasDaCamada('interior', 'basico').map((f) => f.modo3d)).toEqual(['selecionar', 'prateleira', 'divisoria', 'gavetas', 'gaveta_interna', 'cabideiro', 'ripado', 'sapateira']);
  });

  it('as ferramentas de porta ficam só na Fachada: um caminho por camada (Desenhar porta, Desenhar gaveta, Dividir frente)', () => {
    expect(camadaDoModo('fachada_porta')).toBe('fachada');
    expect(camadaDoModo('fachada_gaveta')).toBe('fachada');
    expect(camadaDoModo('fachada_dividir')).toBe('fachada');
    expect(camadaDoModo('porta')).toBe('fachada');
    expect(camadaDoModo('frente')).toBe('fachada');
    for (const c of CAMADAS.filter((x) => x !== 'fachada')) {
      expect(ferramentasDaCamada(c, 'avancado').some((f) => f.modo3d === 'porta' || f.modo3d === 'fachada_porta'), c).toBe(false);
    }
    expect(ferramentasDaCamada('fachada', 'basico').map((f) => f.modo3d)).toEqual(['selecionar', 'fachada_porta', 'fachada_gaveta', 'fachada_dividir']);
  });

  it('no Básico os modos antigos da fachada somem; no Avançado voltam', () => {
    expect(ferramentasDaCamada('fachada', 'avancado').map((f) => f.modo3d)).toEqual(['selecionar', 'fachada_porta', 'fachada_gaveta', 'fachada_dividir', 'porta', 'frente']);
    expect(modoVisivelNoNivel('porta', 'basico')).toBe(false);
    expect(modoVisivelNoNivel('frente', 'basico')).toBe(false);
    expect(modoVisivelNoNivel('porta', 'avancado')).toBe(true);
    expect(modoVisivelNoNivel('selecionar', 'basico')).toBe(true);
    expect(modoVisivelNoNivel('prateleira', 'basico')).toBe(true);
  });

  it('Acabamento reúne laterais de acabamento, material, fita, catálogo e luz; Montagem, os módulos, a lista e a entrega', () => {
    expect(ferramentasDaCamada('acabamento', 'basico').map((f) => f.id)).toEqual([
      'selecionar_acabamento', 'tamponamento', 'material', 'fita_borda', 'catalogo', 'luz',
    ]);
    expect(ferramentasDaCamada('montagem', 'basico').map((f) => f.id)).toEqual(['selecionar_montagem', 'aninhar', 'lista', 'salvar_modelo', 'arquivo', 'carregar']);
  });

  it('Parâmetros, Tipos e Encaixe continuam acessíveis, só no Avançado e na Montagem', () => {
    const tecnicos = FERRAMENTAS.filter((f) => f.abre === 'parametros' || f.abre === 'tipos' || f.abre === 'encaixe');
    expect(tecnicos).toHaveLength(3);
    for (const f of tecnicos) {
      expect(f.camada).toBe('montagem');
      expect(f.avancado).toBe(true);
    }
    expect(ferramentasDaCamada('montagem', 'basico').some((f) => f.abre === 'parametros')).toBe(false);
    expect(ferramentasDaCamada('montagem', 'avancado').some((f) => f.abre === 'parametros')).toBe(true);
  });

  it('só há um "salvar como meu modelo" e um "carregar no projeto", ambos na Montagem', () => {
    expect(FERRAMENTAS.filter((f) => f.acao === 'salvar_modelo').map((f) => f.camada)).toEqual(['montagem']);
    expect(FERRAMENTAS.filter((f) => f.acao === 'carregar').map((f) => f.camada)).toEqual(['montagem']);
  });

  it('toda camada tem o botão Selecionar, e ele vale para qualquer alvo', () => {
    for (const c of CAMADAS) {
      const sel = ferramentasDaCamada(c, 'basico').filter((f) => f.modo3d === 'selecionar');
      expect(sel, c).toHaveLength(1);
      expect(selecionarEstaAtivo(sel[0]!, 'selecionar')).toBe(true);
      expect(selecionarEstaAtivo(sel[0]!, 'prateleira')).toBe(false);
    }
  });

  it('as camadas abrem o Selecionar no alvo certo: Interior no espaço, Fachada na frente, o resto na peça', () => {
    expect(alvoPadraoDaCamada('interior')).toBe('espaco');
    expect(alvoPadraoDaCamada('fachada')).toBe('fachada');
    expect(alvoPadraoDaCamada('caixa')).toBe('peca');
    expect(alvoPadraoDaCamada('acabamento')).toBe('peca');
    expect(alvoPadraoDaCamada('montagem')).toBe('peca');
    for (const c of CAMADAS) {
      const sel = FERRAMENTAS.find((f) => f.camada === c && f.modo3d === 'selecionar')!;
      expect(sel.alvoSelecao).toBe(alvoPadraoDaCamada(c));
    }
  });

  it('trocar de camada mantém uma ferramenta dela e devolve as de fora a Selecionar', () => {
    expect(modoAoTrocarDeCamada('prateleira', 'interior')).toBe('prateleira');
    expect(modoAoTrocarDeCamada('prateleira', 'fachada')).toBe('selecionar');
    expect(modoAoTrocarDeCamada('fachada_porta', 'fachada')).toBe('fachada_porta');
    expect(modoAoTrocarDeCamada('selecionar', 'caixa')).toBe('selecionar');
  });

  it('toda ferramenta e camada tem rótulo e dica no dicionário (pt e en), sem cair na chave', () => {
    for (const lang of ['pt', 'en'] as const) {
      for (const f of FERRAMENTAS) {
        expect(t(lang, f.chave), `${lang}/${f.id}`).not.toBe(String(f.chave));
        expect(t(lang, f.dicaChave), `${lang}/${f.id}/dica`).not.toBe(String(f.dicaChave));
      }
      for (const c of CAMADAS) {
        expect(t(lang, INFO_CAMADA[c].chave), `${lang}/${c}`).not.toBe(String(INFO_CAMADA[c].chave));
        expect(t(lang, INFO_CAMADA[c].dicaChave), `${lang}/${c}/dica`).not.toBe(String(INFO_CAMADA[c].dicaChave));
      }
    }
  });

  it('toda ferramenta tem ícone (nada de botão só de texto)', () => {
    for (const f of FERRAMENTAS) expect(f.icone.length, f.id).toBeGreaterThan(0);
    for (const c of CAMADAS) expect(INFO_CAMADA[c].icone.length, c).toBeGreaterThan(0);
  });
});

describe('contexto do painel de propriedades', () => {
  it('nada selecionado é o móvel inteiro', () => {
    expect(contextoDoPainel(nada)).toBe('movel');
  });

  it('peça, espaço, parte da fachada e módulo aninhado cada um tem o seu contexto', () => {
    expect(contextoDoPainel({ ...nada, sel: 'cx_prat_1' })).toBe('peca');
    expect(contextoDoPainel({ ...nada, vaoSel: 'v3' })).toBe('espaco');
    expect(contextoDoPainel({ ...nada, vaoSel: 'raiz' })).toBe('espaco');
    expect(contextoDoPainel({ ...nada, parteSel: 'porta-1' })).toBe('fachada');
    expect(contextoDoPainel({ ...nada, aninhadosSel: ['a1'] })).toBe('aninhado');
  });

  it('prioridade: aninhado, depois peça, depois parte da fachada, depois espaço', () => {
    const tudo = { sel: 'p', aninhadosSel: ['a'], parteSel: 'f', vaoSel: 'v1' };
    expect(contextoDoPainel(tudo)).toBe('aninhado');
    expect(contextoDoPainel({ ...tudo, aninhadosSel: [] })).toBe('peca');
    expect(contextoDoPainel({ ...tudo, aninhadosSel: [], sel: null })).toBe('fachada');
    expect(contextoDoPainel({ ...tudo, aninhadosSel: [], sel: null, parteSel: null })).toBe('espaco');
  });

  it('clicar numa porta seleciona peça e parte da frente: na camada Fachada vale a parte; nas outras, a peça', () => {
    const porta = { sel: 'cx_frente_porta-1', aninhadosSel: [], parteSel: 'porta-1', vaoSel: null };
    expect(contextoDoPainel(porta, 'fachada')).toBe('fachada');
    for (const c of CAMADAS.filter((x) => x !== 'fachada')) expect(contextoDoPainel(porta, c), c).toBe('peca');
    expect(contextoDoPainel({ ...porta, parteSel: null }, 'fachada')).toBe('peca');
  });

  it('o móvel mostra, em cada camada, só o conteúdo dela', () => {
    expect(secoesDoPainel('movel', 'caixa', 'basico', 'selecionar')).toEqual(['medidas', 'estrutura', 'fundo', 'tampo', 'rodape']);
    expect(secoesDoPainel('movel', 'interior', 'basico', 'selecionar')).toEqual(['interior_dica']);
    expect(secoesDoPainel('movel', 'fachada', 'basico', 'selecionar')).toEqual(['fachada_geral', 'fachada_avisos']);
    expect(secoesDoPainel('movel', 'acabamento', 'basico', 'selecionar')).toEqual(['acab_laterais', 'acab_material', 'acab_fita', 'acab_ferragens']);
    expect(secoesDoPainel('movel', 'montagem', 'basico', 'selecionar')).toEqual(['conferencia', 'modulos']);
  });

  it('a peça selecionada mostra o painel da peça, igual em qualquer camada', () => {
    const base = secoesDoPainel('peca', 'caixa', 'basico', 'selecionar');
    for (const c of CAMADAS) expect(secoesDoPainel('peca', c, 'basico', 'selecionar')).toEqual(base);
    expect(base).toEqual(['peca_voltar', 'peca_controles', 'peca_nome', 'peca_medidas', 'peca_fabricacao', 'peca_acoes']);
  });

  it('o espaço mostra dividir, esvaziar, divisórias e o conteúdo; a fachada mostra a parte; o aninhado, resumo e alinhar', () => {
    expect(secoesDoPainel('espaco', 'interior', 'basico', 'selecionar')).toEqual(['espaco_cabecalho', 'espaco_dividir', 'espaco_esvaziar', 'espaco_divisorias', 'espaco_conteudo']);
    expect(secoesDoPainel('fachada', 'fachada', 'basico', 'selecionar')).toEqual(['fachada_parte', 'fachada_avisos']);
    expect(secoesDoPainel('aninhado', 'montagem', 'basico', 'selecionar')).toEqual(['aninhado_resumo', 'aninhado_alinhar']);
  });

  it('com uma ferramenta ativa, as opções dela vêm primeiro e o resto segue a seleção', () => {
    expect(secoesDoPainel('movel', 'interior', 'basico', 'prateleira')).toEqual(['ferramenta_ativa', 'interior_dica']);
    expect(secoesDoPainel('espaco', 'interior', 'basico', 'gavetas')[0]).toBe('ferramenta_ativa');
    expect(secoesDoPainel('movel', 'fachada', 'basico', 'fachada_porta')[0]).toBe('ferramenta_ativa');
    expect(secoesDoPainel('peca', 'caixa', 'basico', 'selecionar')).not.toContain('ferramenta_ativa');
  });

  it('nenhum contexto repete um bloco', () => {
    for (const ctx of ['movel', 'peca', 'espaco', 'fachada', 'aninhado'] as const) {
      for (const c of CAMADAS) {
        const ids = secoesDoPainel(ctx, c, 'avancado', 'prateleira');
        expect(new Set(ids).size, `${ctx}/${c}`).toBe(ids.length);
      }
    }
  });
});

describe('Básico e Avançado no painel', () => {
  it('o Básico é sempre um subconjunto do Avançado, na mesma ordem', () => {
    for (const ctx of ['movel', 'peca', 'espaco', 'fachada', 'aninhado'] as const) {
      for (const c of CAMADAS) {
        const basico = secoesDoPainel(ctx, c, 'basico', 'selecionar');
        const avancado = secoesDoPainel(ctx, c, 'avancado', 'selecionar');
        expect(avancado.filter((id) => basico.includes(id)), `${ctx}/${c}`).toEqual(basico);
      }
    }
  });

  it('a peça esconde usinagens, arranjo, vínculo, identidade e fórmulas no Básico, e o Avançado as reabre', () => {
    expect(secoesSoDoAvancado('peca', 'caixa')).toEqual(['peca_usinagens', 'peca_arranjo', 'peca_vinculo', 'peca_identidade', 'peca_formulas']);
  });

  it('o móvel esconde, no Básico, os cortes e o registro da fachada, a prévia e o "Fechar" duplicado', () => {
    expect(secoesSoDoAvancado('movel', 'fachada')).toEqual(['fachada_cortes', 'fachada_registro']);
    expect(secoesSoDoAvancado('movel', 'montagem')).toEqual(['previa']);
    expect(secoesSoDoAvancado('movel', 'acabamento')).toEqual(['acab_fechar']);
    expect(secoesSoDoAvancado('movel', 'caixa')).toEqual([]);
  });

  it('as portas por espaço (modo antigo) ficam no Avançado do painel do espaço', () => {
    expect(secoesSoDoAvancado('espaco', 'interior')).toEqual(['espaco_portas']);
  });
});

describe('nível guardado no navegador', () => {
  it('lê avancado; o resto, inclusive sem armazenamento ou com falha, é o Básico', () => {
    expect(lerNivelGuardado({ getItem: () => 'avancado' })).toBe('avancado');
    expect(lerNivelGuardado({ getItem: () => 'basico' })).toBe('basico');
    expect(lerNivelGuardado({ getItem: () => 'qualquer' })).toBe('basico');
    expect(lerNivelGuardado({ getItem: () => null })).toBe('basico');
    expect(lerNivelGuardado(null)).toBe('basico');
    expect(lerNivelGuardado({ getItem: () => { throw new Error('bloqueado'); } })).toBe('basico');
  });

  it('guarda sob a chave do editor e não estoura se o navegador recusa', () => {
    const gravado: Record<string, string> = {};
    expect(guardarNivel({ setItem: (k, v) => { gravado[k] = v; } }, 'avancado')).toBe(true);
    expect(gravado[CHAVE_NIVEL]).toBe('avancado');
    expect(guardarNivel(null, 'basico')).toBe(false);
    expect(guardarNivel({ setItem: () => { throw new Error('cheio'); } }, 'basico')).toBe(false);
  });
});
