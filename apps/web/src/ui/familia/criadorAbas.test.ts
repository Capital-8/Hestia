import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { PT_CRIADOR } from '../../editor/i18n/areas/familiasCriador.ts';
import {
  ABAS_TIPO,
  camadasDaFamilia,
  INFO_CAMADA,
  secoesDoPainel,
} from './camadas.ts';

describe('abas por tipo no editor de móveis', () => {
  it('marcenaria continua com as cinco camadas, inclusive quando o tipo é de marcenaria', () => {
    expect(camadasDaFamilia('marcenaria')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'armario')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'cozinha')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
  });

  it('cada tipo não marcenaria abre a sua aba e mantém Materiais e Produção', () => {
    expect(camadasDaFamilia('mobiliario', 'sofa')).toEqual(['estofado', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'poltrona')).toEqual(['estofado', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'cama')).toEqual(['cama', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'colchao')).toEqual(['cama', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'cadeira')).toEqual(['assento', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'banco')).toEqual(['assento', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'mesa')).toEqual(['mesa', 'acabamento', 'montagem']);
    // "Em branco" cria uma caixaria vazia: as abas de marcenaria continuam (Caixa/Interior/Fachada).
    expect(camadasDaFamilia('marcenaria', 'branco')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
    expect(camadasDaFamilia('mobiliario', 'importado')).toEqual(['formas', 'acabamento', 'montagem']);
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
      for (const chave of Object.keys(PT_CRIADOR) as Array<keyof typeof PT_CRIADOR>) {
        expect(t(lang, chave), `${lang}/${chave}`).not.toBe(chave);
      }
    }
  });
});
