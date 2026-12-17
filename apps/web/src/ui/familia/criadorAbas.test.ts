import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { PT_CRIADOR } from '../../editor/i18n/areas/familiasCriador.ts';
import { PT_PARTES } from '../../editor/i18n/areas/familiasPartes.ts';
import {
  ABAS_PARTE,
  ABAS_TIPO,
  camadaDaAba,
  camadasDaFamilia,
  contextoDoPainel,
  ferramentasDaCamada,
  INFO_CAMADA,
  mostrarFormas,
  mostrarSistemas,
  secoesDoPainel,
} from './camadas.ts';

describe('abas por tipo no editor de móveis', () => {
  it('marcenaria continua com as cinco camadas, inclusive quando o tipo é de marcenaria', () => {
    expect(camadasDaFamilia('marcenaria')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'armario')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'cozinha')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
  });

  // ALTERADO DE PROPÓSITO (item 2 do criador fácil, autorizado pelo dono): antes cada tipo abria UMA aba genérica (Estofado,
  // Cama, Assento, Mesa); agora cada tipo mostra só as partes que ele tem (Pés, Braços, Encosto, Tampo...).
  it('cada tipo não marcenaria abre as abas das suas partes e mantém Materiais e Produção', () => {
    const fim = ['acabamento', 'montagem'];
    expect(camadasDaFamilia('mobiliario', 'sofa')).toEqual(['parte_assento', 'parte_encosto', 'parte_bracos', 'parte_pes', 'parte_estrutura', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'poltrona')).toEqual(['parte_assento', 'parte_encosto', 'parte_bracos', 'parte_pes', 'parte_estrutura', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'puff')).toEqual(['parte_assento', 'parte_pes', 'parte_estrutura', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'cama')).toEqual(['parte_estrutura', 'parte_cabeceira', 'parte_pes', 'parte_colchao', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'colchao')).toEqual(['parte_colchao', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'travesseiro')).toEqual(['parte_colchao', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'cabeceira')).toEqual(['parte_cabeceira', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'cadeira')).toEqual(['parte_assento', 'parte_encosto', 'parte_pes_travessas', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'banqueta')).toEqual(['parte_assento', 'parte_pes_travessas', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'banco')).toEqual(['parte_assento', 'parte_pes_travessas', ...fim]);
    expect(camadasDaFamilia('mobiliario', 'mesa')).toEqual(['parte_tampo', 'parte_pes', 'parte_travessas', ...fim]);
    // "Em branco" cria uma caixaria vazia: as abas de marcenaria continuam (Caixa/Interior/Fachada).
    expect(camadasDaFamilia('marcenaria', 'branco')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'importado')).toEqual(['formas', 'acabamento', 'montagem']);
  });

  it('só aparecem as abas de partes que o móvel aberto tem (nenhuma aba vazia)', () => {
    const presentes = new Set(['assento', 'pe'] as const);
    expect(camadasDaFamilia('mobiliario', 'sofa', presentes)).toEqual(['parte_assento', 'parte_pes', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'cadeira', new Set(['pe', 'travessa'] as const))).toEqual(['parte_pes_travessas', 'acabamento', 'montagem']);
  });

  it('a aba de cada parte mostra só a parte e tem Selecionar (nada sem efeito)', () => {
    for (const aba of ABAS_PARTE) {
      const c = camadaDaAba(aba);
      expect(secoesDoPainel('movel', c, 'basico', 'selecionar')).toEqual(['parte_movel']);
      expect(ferramentasDaCamada(c, 'basico').map((f) => f.id)).toEqual([`selecionar_${c}`]);
      expect(INFO_CAMADA[c].icone.length).toBeGreaterThan(0);
    }
  });

  it('o clique numa parte abre o painel da parte', () => {
    expect(contextoDoPainel({ sel: null, aninhadosSel: [], parteSel: null, vaoSel: null, parteMovelSel: 'pe' }, 'parte_pes')).toBe('parte');
    expect(secoesDoPainel('parte', 'parte_pes', 'basico', 'selecionar')).toEqual(['parte_movel']);
    expect(contextoDoPainel({ sel: null, aninhadosSel: [], parteSel: null, vaoSel: null, parteMovelSel: null }, 'parte_pes')).toBe('movel');
  });

  it('botões sem efeito somem: formas só na aba de formas ou no Avançado; Sistemas só em MEP ou no Avançado', () => {
    expect(mostrarFormas('parte_pes', 'basico')).toBe(false);
    expect(mostrarFormas('formas', 'basico')).toBe(true);
    expect(mostrarFormas('parte_pes', 'avancado')).toBe(true);
    expect(mostrarSistemas('mobiliario', 'basico')).toBe(false);
    expect(mostrarSistemas('marcenaria', 'basico')).toBe(false);
    expect(mostrarSistemas('tubulacao', 'basico')).toBe(true);
    expect(mostrarSistemas('mobiliario', 'avancado')).toBe(true);
  });

  it('Acabamento de um móvel sem caixaria e com corpos não oferece tamponamento, pincel nem fita de borda', () => {
    const ids = (c: { caixaria: boolean; corposSubstituemPecas: boolean }): string[] => ferramentasDaCamada('acabamento', 'basico', c).map((f) => f.id);
    expect(ids({ caixaria: false, corposSubstituemPecas: true })).not.toEqual(expect.arrayContaining(['tamponamento']));
    expect(ids({ caixaria: false, corposSubstituemPecas: true })).not.toEqual(expect.arrayContaining(['material']));
    expect(ids({ caixaria: false, corposSubstituemPecas: true })).not.toEqual(expect.arrayContaining(['fita_borda']));
    expect(ids({ caixaria: false, corposSubstituemPecas: true })).toEqual(expect.arrayContaining(['catalogo', 'luz']));
    expect(ids({ caixaria: true, corposSubstituemPecas: false })).toEqual(expect.arrayContaining(['tamponamento', 'material', 'fita_borda']));
  });

  it('família antiga sem tipo continua como antes', () => {
    expect(camadasDaFamilia('mobiliario')).toEqual(['acabamento', 'montagem']);
    expect(camadasDaFamilia('decoracao')).toEqual(['acabamento', 'montagem']);
    expect(camadasDaFamilia('marcenaria')).toHaveLength(5);
  });

  it('as abas de tipo têm opções próprias no painel', () => {
    for (const aba of ABAS_TIPO) {
      expect(secoesDoPainel('movel', aba, 'basico', 'selecionar')).toEqual(['tipo_opcoes', 'conferencia', 'modulos']);
      expect(INFO_CAMADA[aba].icone.length).toBeGreaterThan(0);
    }
  });

  it('os rótulos e dicas novos existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const chave of [...Object.keys(PT_CRIADOR), ...Object.keys(PT_PARTES)] as Array<keyof typeof PT_CRIADOR | keyof typeof PT_PARTES>) {
        expect(t(lang, chave), `${lang}/${chave}`).not.toBe(chave);
      }
    }
  });
});
