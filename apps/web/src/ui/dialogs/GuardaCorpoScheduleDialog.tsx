import { useMemo, type ReactElement } from 'react';
import { buildGuardaCorpoSchedule } from '@hestia/engine';
import { formatQuantity, unitSymbol, type Quantity } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useI18n } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { useUnits } from '../useUnits.ts';
import { Dialog } from './Dialog.tsx';
import { Dica, Rodape, Vazio } from '../kit/index.ts';
import type { CamposDeGrupo } from './tabela/agrupar.ts';
import { AgruparPor } from './tabela/AgruparPor.tsx';
import { useGrupos } from './tabela/useGrupos.ts';
import { ControlesColunas } from './tabela/ControlesColunas.tsx';
import type { ColunaTela } from './tabela/colunas.ts';
import { colunasVisiveis } from './tabela/modelo.ts';
import { TabelaElementos } from './tabela/TabelaElementos.tsx';
import { useEstadoTabela } from './tabela/useEstadoTabela.ts';

const TXT = {
  pt: { title: 'Tabela de guarda-corpos', cols: ['Tipo', 'Nível', 'Hospedeiro', 'Eixo', 'Desenvolvido', 'Corrimão', 'Trilhos', 'Balaústres', 'Postes', 'Painéis', 'Volume'], total: 'Total', empty: 'Nenhum guarda-corpo no projeto.', wait: 'Calculando no kernel Rust…', close: 'Fechar', host: { escada: 'Escada', rampa: 'Rampa', manual: 'Manual' } },
  en: { title: 'Railing schedule', cols: ['Type', 'Level', 'Host', 'Axis', 'Developed', 'Handrail', 'Rails', 'Balusters', 'Posts', 'Panels', 'Volume'], total: 'Total', empty: 'No railings in the project.', wait: 'Calculating in the Rust kernel…', close: 'Close', host: { escada: 'Stair', rampa: 'Ramp', manual: 'Manual' } },
} as const;

type Linha = ReturnType<typeof buildGuardaCorpoSchedule>['rows'][number];

const GRUPOS: CamposDeGrupo<Linha> = { tipo: (r) => [r.typeId, r.typeName], nivel: (r) => [r.levelId, r.levelName] };

/** Tabela de guarda-corpos (decisão 0055): linhas e totais vêm de `quant_guarda` (kernel), a mesma fonte do desenho. */
export function GuardaCorpoScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const units = useUnits();
  const f = (n: number, q: Quantity): string => formatQuantity(units, q, n, { withUnit: false, ...(q === 'volume' ? { decimals: 4 } : {}) });
  const t = lang === 'en' ? TXT.en : TXT.pt;
  const sch = useMemo(() => buildGuardaCorpoSchedule(p), [p]);
  const tb = useEstadoTabela('railings', { grupos: GRUPOS });
  const grupos = useGrupos(sch.rows, tb.agrupar, GRUPOS, p, lang);
  const texto = (id: string, i: number, celula: (r: Linha) => string): ColunaTela<Linha> => ({ id, titulo: t.cols[i]!, ordenavel: false, celula });
  const medida = (id: string, i: number, q: Quantity, v: (r: Linha) => number): ColunaTela<Linha> => ({
    id, titulo: `${t.cols[i]} (${unitSymbol(units, q)})`, num: true, ordenavel: false, celula: (r) => f(v(r), q), soma: v, formatoSoma: (n) => f(n, q),
  });
  const contagem = (id: string, i: number, v: (r: Linha) => number): ColunaTela<Linha> => ({ id, titulo: t.cols[i]!, num: true, ordenavel: false, celula: v, soma: v });
  const colunas: ColunaTela<Linha>[] = [
    texto('typeName', 0, (r) => r.typeName),
    texto('levelName', 1, (r) => r.levelName),
    texto('hospedeiro', 2, (r) => t.host[r.hospedeiro]),
    medida('comprimentoEixo', 3, 'length', (r) => r.comprimentoEixo),
    medida('comprimentoDesenvolvido', 4, 'length', (r) => r.comprimentoDesenvolvido),
    medida('metrosCorrimao', 5, 'length', (r) => r.metrosCorrimao),
    medida('metrosTrilho', 6, 'length', (r) => r.metrosTrilho),
    contagem('balaustres', 7, (r) => r.balaustres),
    contagem('postes', 8, (r) => r.postes),
    medida('areaPaineis', 9, 'area', (r) => r.areaPaineis),
    medida('volume', 10, 'volume', (r) => r.volume),
  ];
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  return (
    <Dialog title={t.title} onClose={close} footer={<Rodape onFechar={close} />}>
      {!sch.pronto ? (
        <Dica>{t.wait}</Dica>
      ) : sch.rows.length === 0 ? (
        <Vazio>{t.empty}</Vazio>
      ) : (
        <>
          <div className="wsched-bar">
            <AgruparPor campos={GRUPOS} valor={tb.agrupar} onChange={tb.setAgrupar} />
            <ControlesColunas colunas={colunas} tabela={tb} />
          </div>
          <TabelaElementos colunas={colunasVisiveis(colunas, tb.ocultas)} linhas={sch.rows} grupos={grupos} chave={(r) => r.guardaId} alvos={(r) => [r.guardaId]} sort={null} onSort={tb.ordenarPor} total={t.total} />
        </>
      )}
    </Dialog>
  );
}
