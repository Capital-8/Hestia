import type { Deformador } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoTexto, Dica, LinhaCampo, Lista } from '../kit/index.ts';
import { FamiliaGradeTela } from './FamiliaGradeTela.tsx';
import type { PlanoGrade } from './gradeArrasto.ts';

/*
 * Editor da grade FFD (0.2.9): camada, plano de vista, tela de arrasto e as três coordenadas de cada ponto de controle.
 * Só desenha e devolve as mudanças; quem grava no modelo é o painel de transformações.
 */

type Grade = Extract<Deformador, { tipo: 'grade' }>;

function PontoGrade({ rotulo, ponto, valores, aoMudar }: {
  rotulo: string;
  ponto: number;
  valores: [string, string, string];
  aoMudar: (ponto: number, eixo: 0 | 1 | 2, valor: string) => void;
}): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-tr-ponto">
      <span className="fam-tr-ponto-rot">{rotulo}</span>
      {([0, 1, 2] as const).map((eixo) => (
        <label key={eixo} className="fam-tr-ponto-campo">
          <span>{t(eixo === 0 ? 'fam_tr_ponto_x' : eixo === 1 ? 'fam_tr_ponto_y' : 'fam_tr_ponto_z')}</span>
          <CampoTexto value={valores[eixo]} onCommit={(v) => aoMudar(ponto, eixo, v)} />
        </label>
      ))}
    </div>
  );
}

export interface FamiliaTransformarGradeProps {
  deformador: Grade;
  camada: number;
  plano: PlanoGrade;
  aoMudarCamada: (camada: number) => void;
  aoMudarPlano: (plano: PlanoGrade) => void;
  /** `delta` em mm nos três eixos da família. */
  aoArrastar: (indice: number, delta: [number, number, number]) => void;
  aoMudarPonto: (ponto: number, eixo: 0 | 1 | 2, valor: string) => void;
}

export function FamiliaTransformarGrade({
  deformador,
  camada,
  plano,
  aoMudarCamada,
  aoMudarPlano,
  aoArrastar,
  aoMudarPonto,
}: FamiliaTransformarGradeProps): ReactElement {
  const { t } = useT();
  return (
    <>
      <Dica>{t('fam_tr_grade_dica')}</Dica>
      <LinhaCampo rotulo={t('fam_tr_grade_camada')}>
        {(id) => (
          <Lista
            id={id}
            value={String(camada)}
            opcoes={[0, 1, 2].map((n) => ({ valor: String(n), rotulo: String(n + 1) }))}
            onChange={(v) => aoMudarCamada(Number(v))}
            ariaLabel={t('fam_tr_grade_camada')}
          />
        )}
      </LinhaCampo>
      <LinhaCampo rotulo={t('fam_tr_tipo')}>
        {(id) => (
          <Lista
            id={id}
            value={plano}
            opcoes={[{ valor: 'xy', rotulo: 'X/Y' }, { valor: 'xz', rotulo: 'X/Z' }, { valor: 'yz', rotulo: 'Y/Z' }]}
            onChange={(v) => aoMudarPlano(v as PlanoGrade)}
            ariaLabel={t('fam_tr_tipo')}
          />
        )}
      </LinhaCampo>
      <FamiliaGradeTela divisoes={[3, 3, 3]} camada={camada} plano={plano} pontos={deformador.pontos ?? []} aoArrastar={aoArrastar} />
      <div className="fam-tr-grade">
        {Array.from({ length: 9 }, (_, j) => {
          const ponto = j + 9 * camada;
          const atual = (deformador.pontos ?? [])[ponto] ?? ['0', '0', '0'];
          return (
            <PontoGrade
              key={ponto}
              rotulo={t('fam_tr_grade_ponto', { n: ponto + 1 })}
              ponto={ponto}
              valores={atual}
              aoMudar={aoMudarPonto}
            />
          );
        })}
      </div>
    </>
  );
}
