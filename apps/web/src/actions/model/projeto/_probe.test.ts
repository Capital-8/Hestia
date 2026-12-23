import { createEmptyProject } from '@hestia/model';
import { describe, it } from 'vitest';
import { PROGRAMAS_DE_ESTUDO } from '../../../../../../tools/arquiteto/programas-estudo.ts';
import { comprimentoEscadaU, escolherSolucao } from './programa.ts';
import { areaComodo } from './tipos.ts';
import { resumoDaCasa } from './resultado.ts';

const NEED: Record<string, string[]> = {
  banho: ['fam_vaso_sanitario', 'fam_bancada_banheiro', 'fam_box'],
  lavabo: ['fam_vaso_sanitario', 'fam_bancada_banheiro'],
  cozinha: ['fam_geladeira', 'fam_base_pia', 'fam_base_cooktop'],
  sala: ['fam_sofa', 'fam_tv'],
  quarto: ['fam_cama'],
  jantar: ['fam_mesa'],
};

describe('probe', () => {
  for (const caso of PROGRAMAS_DE_ESTUDO) {
    it(caso.id, () => {
      const vazio = createEmptyProject('probe', 'pt');
      const pavimentos = caso.acao === 'sobrado.criar' ? 2 : 1;
      const escolha = escolherSolucao(vazio, { ...caso.params, telhado: true }, { levelId: 'lv_0', pavimentos, comprimentoEscada: pavimentos === 2 ? comprimentoEscadaU(vazio, 3) : 3.19 });
      const s = escolha.solucao;
      const falhas: string[] = [];
      s.planta.pavimentos.forEach((pav, i) => {
        for (const c of pav.comodos) {
          if (c.uso === 'garagem' || c.uso === 'varanda' || c.uso === 'circulacao') continue;
          const uniq = [...new Set((s.moveis?.[i] ?? []).filter((m) => m.ambiente === c.chave).map((m) => m.familia))];
          const faltando = (NEED[c.uso] ?? []).filter((n) => !uniq.some((u) => u.startsWith(n)));
          if (faltando.length) falhas.push(`P${i} ${c.uso} ${c.nome} ${faltando.join(',')}`);
        }
      });
      const alertas = resumoDaCasa(escolha).alertas as string[];
      const avisosOk = (s.faltas ?? []).every((f) => alertas.includes(f));
      console.log(`=== ${caso.id} tip=${s.planta.tipologia} ESS=${falhas.length ? falhas.join(' | ') : 'ok'} falt=${JSON.stringify(s.faltas)} alertasOk=${avisosOk} def=${(s.defeitos ?? []).map((d) => d.regra).filter((r) => ['banho.na_frente', 'circulacao.teto', 'circulacao.sobra', 'suite.banho_menor'].includes(r)).join(',')}`);
      if (['C2', 'C5'].includes(caso.id)) {
        const closets = s.planta.pavimentos.flatMap((pav, i) => pav.comodos.filter((c) => c.uso === 'closet').map((c) => `P${i} ${c.nome} ${areaComodo(c).toFixed(1)}`));
        const q = s.planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'quarto').map((c) => areaComodo(c).toFixed(1)));
        const circ = s.nota.medidas.percentualCirculacao;
        console.log(`  ${caso.id} quartos=${q.join('/')} closets=${closets.join(',') || '-'} percCirc=${circ} varandas=${s.planta.pavimentos.flatMap((pav) => pav.comodos.filter((c) => c.uso === 'varanda').map((c) => c.nome + ' ' + areaComodo(c).toFixed(1))).join(',')}`);
      }
    }, 120_000);
  }
});
