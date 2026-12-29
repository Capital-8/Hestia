import { describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '../../i18n.ts';
import { classificarChecagem, classificarConstrutivo, NIVEL_CONSTRUTIVO, REGRAS_CONSTRUTIVAS_IDS, type RegraConstrutivaId } from '../construtivo/classificar.ts';
import { amb, planta } from '../fabrica.ts';
import { FAMILIAS, type ContextoRegra, type Regra } from '../tipos.ts';
import { PERFIL_PADRAO } from '../perfis.ts';
import { REGRAS_CONSTRUTIVO } from './construtivo.ts';

const base = () => planta([{ id: 'p0', nome: 'Térreo', ambientes: [amb('s', 'sala', [0, 0, 5, 4], 'p0', { janela: 3 })] }]);

const ctxDe = (_r: Regra, construtivo: ContextoRegra['planta']['construtivo'], lang: Lang): ContextoRegra => {
  const p = base();
  p.construtivo = construtivo;
  return { planta: p, perfil: PERFIL_PADRAO, lang };
};

const GRAVES: readonly RegraConstrutivaId[] = [
  'constr.piso_pegada',
  'constr.parede_superior_vao',
  'constr.parede_apoio',
  'constr.apoio_componentes',
  'constr.guarda_corpo',
  'constr.abertura_colisao',
  'constr.porta_externa',
  'constr.sem_construcao',
];

describe('regras construtivas do crítico', () => {
  it('registra uma regra por id, na família construtivo, com ids únicos', () => {
    expect(FAMILIAS).toContain('construtivo');
    expect(REGRAS_CONSTRUTIVO.map((r) => r.id)).toEqual([...REGRAS_CONSTRUTIVAS_IDS]);
    expect(new Set(REGRAS_CONSTRUTIVO.map((r) => r.id)).size).toBe(REGRAS_CONSTRUTIVO.length);
    for (const r of REGRAS_CONSTRUTIVO) {
      expect(r.familia).toBe('construtivo');
      expect(r.id).toMatch(/^constr\.[a-z_]+$/);
      expect(r.nivelPadrao).toBe(NIVEL_CONSTRUTIVO[r.id as RegraConstrutivaId]);
    }
  });

  it('situações estruturais e projeto vazio são graves; o resto é aviso (observação)', () => {
    for (const id of GRAVES) expect(NIVEL_CONSTRUTIVO[id]).toBe('grave');
    for (const id of REGRAS_CONSTRUTIVAS_IDS) if (!GRAVES.includes(id)) expect(NIVEL_CONSTRUTIVO[id]).toBe('observacao');
  });

  for (const regra of REGRAS_CONSTRUTIVO) {
    describe(regra.id, () => {
      it('caso positivo: gera o achado com mensagem e sugestão no nível certo', () => {
        const nivel = regra.nivelPadrao === 'grave' ? 'grave' : 'observacao';
        const ctx = ctxDe(regra, [{ regraId: regra.id, nivel, evidencia: 'medida literal 1,23 m', elementoIds: ['e-1'] }], 'pt');
        expect(regra.aplica(ctx)).toBe(true);
        const achados = regra.verifica(ctx);
        expect(achados).toHaveLength(1);
        expect(achados[0]).toMatchObject({
          regraId: regra.id,
          familia: 'construtivo',
          nivel: regra.nivelPadrao,
          elementoIds: ['e-1'],
        });
        expect(achados[0]!.mensagem).toContain('medida literal 1,23 m');
        expect(achados[0]!.sugestao.length).toBeGreaterThan(10);
        expect(`${achados[0]!.mensagem} ${achados[0]!.sugestao}`).not.toMatch(/\b(norma|lei|artigo)\b/i);
      });

      it('caso negativo: sem achado da regra não gera problema', () => {
        expect(regra.aplica(ctxDe(regra, undefined, 'pt'))).toBe(false);
        const ctxVazio = ctxDe(regra, [], 'pt');
        expect(regra.aplica(ctxVazio)).toBe(true);
        expect(regra.verifica(ctxVazio)).toEqual([]);
        const outroId = REGRAS_CONSTRUTIVAS_IDS.find((id) => id !== regra.id)!;
        const ctxOutro = ctxDe(regra, [{ regraId: outroId, nivel: NIVEL_CONSTRUTIVO[outroId], evidencia: 'outro' }], 'pt');
        expect(regra.verifica(ctxOutro)).toEqual([]);
      });

      it('mensagem e sugestão existem nos sete idiomas e são traduzidas', () => {
        const textos = new Map<Lang, { mensagem: string; sugestao: string }>();
        for (const lang of LANGS) {
          const nivel = regra.nivelPadrao === 'grave' ? 'grave' : 'observacao';
          const ctx = ctxDe(regra, [{ regraId: regra.id, nivel, evidencia: 'evidência' }], lang);
          const [achado] = regra.verifica(ctx);
          expect(achado, `${regra.id} ${lang}`).toBeDefined();
          expect(achado!.mensagem.length).toBeGreaterThan(10);
          expect(achado!.sugestao.length).toBeGreaterThan(10);
          textos.set(lang, { mensagem: achado!.mensagem, sugestao: achado!.sugestao });
        }
        const pt = textos.get('pt')!;
        for (const lang of LANGS.filter((l) => l !== 'pt')) {
          expect(textos.get(lang)!.mensagem, `${regra.id} ${lang}`).not.toBe(pt.mensagem);
          expect(textos.get(lang)!.sugestao, `${regra.id} ${lang}`).not.toBe(pt.sugestao);
        }
      });
    });
  }
});

describe('classificação das checagens construtivas', () => {
  const exemplos: Array<[string, RegraConstrutivaId, 'grave' | 'observacao', string | undefined]> = [
    ['piso/laje cobre a pegada das paredes (Térreo)', 'constr.piso_pegada', 'grave', 'Térreo'],
    ['paredes do pavimento superior apoiadas', 'constr.parede_superior_vao', 'grave', undefined],
    ['GEOMETRIA REAL: base de toda parede (inclusive cortina) com a pegada inteira sobre laje/piso no topo = baseZ (±1 cm)', 'constr.parede_apoio', 'grave', undefined],
    ['apoio real: brise, escada e componentes apoiados (nada flutuando)', 'constr.apoio_componentes', 'grave', undefined],
    ['GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ 1 cm)', 'constr.guarda_corpo', 'grave', undefined],
    ['aberturas sem colisão (entre si, pontas, paredes em T, pilares, topo)', 'constr.abertura_colisao', 'grave', undefined],
    ['portas externas de giro abrindo para fora', 'constr.porta_externa', 'grave', undefined],
    ['cobertura cobre o pavimento superior com beiral', 'constr.cobertura', 'observacao', undefined],
    ['escada liga Térreo → Pavimento superior', 'constr.escada_ligacao', 'observacao', 'Térreo'],
    ['furo da laje sobre a escada (pé-direito livre)', 'constr.escada_furo', 'observacao', undefined],
    ['chegada da escada rente à borda do furo/laje', 'constr.escada_chegada', 'observacao', undefined],
    ['guarda-corpo na escada (lado aberto)', 'constr.guarda_escada', 'observacao', undefined],
    ['sacada da suíte máster', 'constr.sacada', 'observacao', undefined],
    ['varanda do pavimento superior', 'constr.sacada', 'observacao', undefined],
    ['vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe)', 'constr.verga_alinhamento', 'observacao', undefined],
    ['portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m)', 'constr.porta_dobradica', 'observacao', undefined],
    ['todos os ambientes resolvem (circuito fechado)', 'constr.ambiente_resolve', 'observacao', undefined],
    ['todo ambiente com porta ou passagem', 'constr.ambiente_acesso', 'observacao', undefined],
    ['quartos e salas com janela/porta envidraçada externa (própria ou do ambiente integrado)', 'constr.ambiente_janela', 'observacao', undefined],
    ['pés-direitos coerentes', 'constr.pe_direito', 'observacao', undefined],
    ['piscina e spa dentro do deck, sem conflito e com profundidades coerentes', 'constr.piscina', 'observacao', undefined],
    ['GEOMETRIA REAL: topo de toda parede que vai até laje/cobertura encosta na face de baixo em toda a pegada (±1 cm)', 'constr.topo_parede', 'observacao', undefined],
    ['validação do modelo (validateProject)', 'constr.modelo_valido', 'observacao', undefined],
    ['lajes resolvem', 'constr.lajes_resolvem', 'observacao', undefined],
  ];

  it('cada checagem conhecida cai numa regra registrada, com o nível certo', () => {
    for (const [texto, id, nivel, pav] of exemplos) {
      const c = classificarChecagem(texto);
      expect(c, texto).toEqual({ regraId: id, nivel, ...(pav ? { pavimentoNome: pav } : {}) });
      expect(REGRAS_CONSTRUTIVAS_IDS).toContain(id);
    }
  });

  it('só as checagens que falharam viram achados', () => {
    const achados = classificarConstrutivo([
      { checagem: 'lajes resolvem', ok: true, evidencia: 'ok' },
      { checagem: 'portas externas de giro abrindo para fora', ok: false, evidencia: 'abrem para dentro: P-01' },
    ]);
    expect(achados).toEqual([
      { regraId: 'constr.porta_externa', nivel: 'grave', evidencia: 'abrem para dentro: P-01', elementoIds: [] },
    ]);
  });
});
