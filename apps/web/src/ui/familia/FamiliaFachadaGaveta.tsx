import {
  ajustarGavetaDaFachada,
  apagarParteFachada,
  conferirGavetasDaFachada,
  definirMaterialDaFrente,
  dividirParteFachada,
  limitarAlturaDaCaixa,
  mesclarPartesFachada,
  removerPrateleiraQueColide,
  retanguloFinalDaFrente,
  type Caixaria,
  type FrenteModulo,
  type ProblemaDaGavetaFachada,
  type RetanguloMm,
  type SobreposicaoFrente,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { LinhaNumero, LinhaSelect } from './FamiliaCaixariaBase.tsx';
import { FerragensDaParte } from './FamiliaFerragens.tsx';
import { FamiliaMaterialPicker } from './FamiliaMaterialPicker.tsx';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import type { MedidasGrade } from './frentesTela.ts';

const SOBREPOSICOES: SobreposicaoFrente[] = ['sobreposta', 'meia', 'embutida'];
const CHAVE_SOBRE: Record<SobreposicaoFrente, keyof Dict> = {
  sobreposta: 'famf_sobre_sobreposta',
  meia: 'famf_sobre_meia',
  embutida: 'famf_sobre_embutida',
};

export function textoProblemaGaveta(
  t: (k: keyof Dict, a?: Record<string, string | number>) => string,
  p: ProblemaDaGavetaFachada,
): string {
  const mm = Math.round((p.mm ?? 0) * 10) / 10;
  if (p.tipo === 'prateleira') return t('famg_conf_prateleira', { k: p.gaveta, mm });
  if (p.tipo === 'divisoria') return t('famg_conf_divisoria', { k: p.gaveta });
  if (p.tipo === 'sem_espaco') return t('famg_conf_sem_espaco', { k: p.gaveta });
  return t('famg_conf_medida', { k: p.gaveta, mm });
}

export function OpcoesDesenharGaveta(): ReactElement {
  const { t } = useT();
  const qtd = useFamilia((s) => s.gavetasDesenho);
  const sobre = useFamilia((s) => s.sobreposicaoDesenho);
  const folga = useFamilia((s) => s.folgaDesenho);
  const set = useFamilia.getState().set;
  return (
    <>
      <div className="fam-hint">{t('famg_dica_desenhar')}</div>
      <div className="fam-row">
        <label>{t('famg_opcoes_qtd')}</label>
        <div className="fam-cx-pills" style={{ padding: 0 }}>
          {['1', '2', '3', '4'].map((v) => (
            <button key={v} type="button" className={`fam-cx-pill${String(qtd) === v ? ' on' : ''}`}
              onClick={() => set({ gavetasDesenho: Number(v) })}>{v}</button>
          ))}
        </div>
      </div>
      <LinhaNumero id="fach-gav-qtd-n" rotulo={t('famf_quantidade')} valor={qtd} min={1} max={12}
        onChange={(n) => Number.isInteger(n) && set({ gavetasDesenho: n })} />
      <LinhaSelect id="fach-gav-sobre-nova" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => set({ sobreposicaoDesenho: v === 'padrao' ? null : (v as SobreposicaoFrente) })} />
      <LinhaNumero id="fach-gav-folga-nova" rotulo={`${t('famf_fach_folga')}${folga === null ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={folga ?? 2} min={0} max={10} step={0.5} onChange={(n) => set({ folgaDesenho: n })} />
      {folga !== null && (
        <div className="fam-cx-acoes-lin"><button type="button" className="fam-bt" onClick={() => set({ folgaDesenho: null })}>{t('famf_sobre_padrao')}</button></div>
      )}
    </>
  );
}

interface PropsParteGaveta {
  cx: Caixaria;
  frente: FrenteModulo;
  id: string;
  medidas: MedidasGrade;
  ret: RetanguloMm | null;
  outros: FrenteModulo[];
  folgaPadrao: number;
  erro: string | null;
  setErro: (msg: string | null) => void;
  rodar: (rotulo: string, receita: (c: Caixaria) => string | null) => void;
}

export function ParteGaveta({
  cx, frente, id, medidas, ret, outros, folgaPadrao, erro, setErro, rodar,
}: PropsParteGaveta): ReactElement {
  const { t } = useT();
  const materiaisVisuais = useMateriaisFamilia();
  const final = retanguloFinalDaFrente(cx, frente, medidas);
  const qtd = frente.quantidade ?? 3;
  const temCaixa = frente.caixaGaveta !== undefined;
  const alturaMax = frente.caixaGaveta?.alturaMax;
  const problemas = temCaixa ? conferirGavetasDaFachada(cx, medidas).filter((p) => p.frenteId === id) : [];
  const meio = (a: number, b: number): number => Math.round((a + b) / 2 / 10) * 10;

  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
      <div className="fam-hint">
        {t('famf_fach_parte_gavetas', { n: qtd })}
        {final !== null && ` · ${t('famf_fach_medidas', { l: Math.round((final.x1 - final.x0) * 10) / 10, a: Math.round((final.z1 - final.z0) * 10) / 10 })}`}
      </div>
      <div className="fam-row">
        <label>{t('famg_qtd_gavetas')}</label>
        <div className="fam-cx-pills" style={{ padding: 0 }}>
          {['1', '2', '3', '4'].map((v) => (
            <button key={v} type="button" className={`fam-cx-pill${String(qtd) === v ? ' on' : ''}`}
              onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { quantidade: Number(v) }, medidas))}>{v}</button>
          ))}
        </div>
      </div>
      <LinhaNumero id="fach-gav-qtd-parte" rotulo={t('famf_quantidade')} valor={qtd} min={1} max={12}
        onChange={(n) => Number.isInteger(n) && rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { quantidade: n }, medidas))} />
      <LinhaSelect id="fach-gav-sobre-parte" rotulo={t('famf_fach_sobre')} valor={frente.sobreposicao ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => (v === 'padrao'
          ? ajustarGavetaDaFachada(c, id, {}, medidas, ['sobreposicao'])
          : ajustarGavetaDaFachada(c, id, { sobreposicao: v as SobreposicaoFrente }, medidas)))} />
      <LinhaNumero id="fach-gav-folga-parte" rotulo={`${t('famf_fach_folga')}${frente.folga === undefined ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={frente.folga ?? folgaPadrao} min={0} max={10} step={0.5}
        onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { folga: n }, medidas))} />
      <FamiliaMaterialPicker
        materiais={materiaisVisuais.lista}
        atual={frente.material}
        rotulo={t('fame_mat_frente')}
        permitirPadrao
        aoEscolher={(mat) => setErro(executarPeca(t('fame_mat_frente'), (f) => definirMaterialDaFrente(f, id, mat)))}
      />
      <FerragensDaParte frente={frente} medidas={medidas} rodar={rodar} />
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt"
          onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarGavetaDaFachada(c, id, { caixa: !temCaixa }, medidas))}>
          {t(temCaixa ? 'famg_tirar_caixa' : 'famg_dar_caixa')}
        </button>
      </div>
      {temCaixa && (
        <>
          <LinhaNumero id="fach-gav-hmax" rotulo={t('famg_altura_max')} valor={alturaMax ?? 0} min={0} max={1000} step={5}
            onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, n > 0 ? n : null))} />
          {alturaMax !== undefined && (
            <div className="fam-cx-acoes-lin">
              <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, null))}>
                {t('famg_altura_ilimitada')}
              </button>
            </div>
          )}
        </>
      )}
      {problemas.map((p, idx) => (
        <div key={`${p.frenteId}-${p.gaveta}-${idx}`} className="fam-msg aviso" role="status">
          <div>{textoProblemaGaveta(t, p)}</div>
          <div className="fam-cx-acoes-lin">
            {p.alturaSugeridaMm !== null && (
              <button type="button" className="fam-bt"
                onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => limitarAlturaDaCaixa(c, id, p.alturaSugeridaMm))}>
                {t('famg_conf_limitar', { h: Math.floor(p.alturaSugeridaMm) })}
              </button>
            )}
            {p.tipo === 'prateleira' && p.vaoId !== undefined && p.itemId !== undefined && (
              <button type="button" className="fam-bt"
                onClick={() => setErro(executarPeca(t('famg_conf_remover_prat'), (f) => removerPrateleiraQueColide(f, p.vaoId!, p.itemId!, medidas)))}>
                {t('famg_conf_remover_prat')}
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="fam-cx-acoes-lin">
        {ret !== null && (
          <>
            <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'z', meio(ret.z0, ret.z1), medidas).erro)}>{t('famf_fach_dividir_h')}</button>
            <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_dividir_parte'), (c) => dividirParteFachada(c, id, 'x', meio(ret.x0, ret.x1), medidas).erro)}>{t('famf_fach_dividir_v')}</button>
          </>
        )}
        <button type="button" className="fam-bt" onClick={() => { rodar(t('famf_fach_acao_apagar'), (c) => apagarParteFachada(c, id)); useFamilia.getState().set({ parteSel: null }); }}>{t('famf_fach_apagar')}</button>
      </div>
      {outros.length > 0 && (
        <LinhaSelect id="fach-gav-mesclar" rotulo={t('famf_fach_mesclar')} valor=""
          opcoes={[['', '…'], ...outros.map((o): [string, string] => [o.id, o.id])]}
          onChange={(outro) => { if (outro !== '') rodar(t('famf_fach_acao_mesclar'), (c) => mesclarPartesFachada(c, id, outro, medidas).erro); }} />
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}
