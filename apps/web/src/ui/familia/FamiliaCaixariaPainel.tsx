import {
  desfecharFamilia,
  encontrarVao,
  fecharFamilia,
  garantirCaixaria,
  portasNoVao,
  preencherVao,
  removerDivisao,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  type LadoFechamento,
  type Vao,
} from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import {
  estilosPortaT,
  LinhaNumero,
  LinhaSelect,
  MONTAGENS_FRENTE,
  SecaoCaixariaBase,
} from './FamiliaCaixariaBase.tsx';
import { AvisoGavetaFrentes, DividirEmN, EditorItemDivisao, PartesNoClique, PortasNoEspaco, QuantidadeDePortas } from './FamiliaCaixariaFacil.tsx';
import { EditorPreenchimentoVao } from './FamiliaCaixariaPecaCtrl.tsx';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { SecaoFachada } from './FamiliaFachada.tsx';
import { SecaoFrentes } from './FamiliaFrentes.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { medidasParaGrade } from './frentesTela.ts';
import './familiaCaixaria.css';

/** Nome do espaço para a tela: "Móvel inteiro" ou "Espaço 4" (nunca o id interno v4). */
export function nomeDoVao(id: string, t: (k: 'famf_movel_inteiro' | 'famf_espaco_n', args?: Record<string, string | number>) => string): string {
  if (id === 'raiz') return t('famf_movel_inteiro');
  const m = /^v(\d+)$/.exec(id);
  return m ? t('famf_espaco_n', { n: m[1]! }) : id;
}

function OpcoesFerramentaAtiva(): ReactElement | null {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const recuoFrentePadrao = useFamilia((s) => s.recuoFrentePadrao);
  const estiloPorta = useFamilia((s) => s.estiloPorta);
  const alvoPorta = useFamilia((s) => s.alvoPorta);
  const montagemFrente = useFamilia((s) => s.montagemFrente);
  const qtdGavetas = useFamilia((s) => s.qtdGavetas);
  /** Com frentes, a inclusão é pela faixa: o painel não põe porta no módulo inteiro nem usa o estilo por vão. */
  const temFrentes = useFamilia((s) => temFrentesNaFamilia(s.historico.atual));
  const set = useFamilia.getState().set;
  if (modo3d === 'selecionar') return null;

  return (
    <>
      <div className="fam-cx-sub">{t('famf_ferramenta', { nome: t(chaveDoModo3d(modo3d) ?? 'famf_rb_selecionar') })}</div>
      {(modo3d === 'prateleira' || modo3d === 'divisoria') && (
        <>
          <PartesNoClique />
          <div className="fam-row">
            <label>{t('famf_frente_mm')}</label>
            <div className="fam-cx-pills" style={{ padding: 0 }}>
              {[[-20, t('famf_avancar20')], [0, t('famf_rente')], [20, t('famf_recuar20')]].map(([val, rot]) => (
                <button key={val} type="button" className={`fam-cx-pill${recuoFrentePadrao === val ? ' on' : ''}`}
                  onClick={() => set({ recuoFrentePadrao: Number(val) })}>{rot}</button>
              ))}
            </div>
          </div>
          <LinhaNumero id="cx-tool-recuo" rotulo={t('famf_avanco_recuo')} valor={recuoFrentePadrao} min={-500} max={1000} step={5}
            onChange={(v) => set({ recuoFrentePadrao: v })} />
        </>
      )}
      {modo3d === 'porta' && temFrentes && (
        <>
          <div className="fam-hint">Com frentes, a porta vem da faixa: escolha folhas e correr no botão Porta e clique na frente no 3D.</div>
          {estiloPorta === 'giro_n' && <QuantidadeDePortas />}
        </>
      )}
      {modo3d === 'porta' && !temFrentes && (
        <>
          <LinhaSelect id="cx-tool-porta-est" rotulo="Estilo" valor={estiloPorta} opcoes={estilosPortaT(t)}
            onChange={(v) => set(v === 'giro_n' ? { estiloPorta: v, folhasPorta: useFamilia.getState().nPortas, correrPorta: false } : { estiloPorta: v })} />
          {estiloPorta === 'giro_n' && <QuantidadeDePortas />}
          <LinhaSelect id="cx-tool-porta-mont" rotulo={t('famf_montagem')} valor={montagemFrente} opcoes={MONTAGENS_FRENTE} onChange={(v) => set({ montagemFrente: v })} />
          <div className="fam-row">
            <label>{t('famf_onde_porta')}</label>
            <div className="fam-cx-pills" style={{ padding: 0 }}>
              <button type="button" className={`fam-cx-pill${alvoPorta === 'inteiro' ? ' on' : ''}`}
                onClick={() => set({ alvoPorta: 'inteiro' })}>{t('famf_movel_inteiro')}</button>
              <button type="button" className={`fam-cx-pill${alvoPorta === 'vao' ? ' on' : ''}`}
                onClick={() => set({ alvoPorta: 'vao' })}>{t('famf_so_este_espaco')}</button>
            </div>
          </div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt"
              onClick={() => executarPeca('Aplicar porta no módulo inteiro', (f) => (estiloPorta === 'giro_n'
                ? portasNoVao(f, 'raiz', useFamilia.getState().nPortas, montagemFrente)
                : preencherVao(f, 'raiz', { tipo: 'porta', estilo: estiloPorta, montagem: montagemFrente })))}>
              {t('famf_aplicar_porta_movel')}
            </button>
          </div>
        </>
      )}
      {modo3d === 'gavetas' && (
        <>
          <div className="fam-row">
            <label>{t('famf_qtd_rapida')}</label>
            <div className="fam-cx-pills" style={{ padding: 0 }}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" className={`fam-cx-pill${qtdGavetas === n ? ' on' : ''}`} onClick={() => set({ qtdGavetas: n })}>{n}</button>
              ))}
            </div>
          </div>
          <LinhaNumero id="cx-tool-gav-qtd" rotulo={t('famf_quantidade')} valor={qtdGavetas} min={1} max={24}
            onChange={(v) => Number.isInteger(v) && set({ qtdGavetas: v })} />
          {!temFrentes && <LinhaSelect id="cx-tool-gav-mont" rotulo={t('famf_montagem')} valor={montagemFrente} opcoes={MONTAGENS_FRENTE} onChange={(v) => set({ montagemFrente: v })} />}
          {temFrentes && <AvisoGavetaFrentes quantidade={qtdGavetas} />}
        </>
      )}
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" onClick={() => set({ modo3d: 'selecionar' })}>{t('famf_voltar_selecionar')}</button>
      </div>
    </>
  );
}

const LADOS_FECHAR: [LadoFechamento, string][] = [['esquerda', 'Esquerda'], ['direita', 'Direita'], ['topo', 'Topo'], ['rodape', 'Rodapé']];

/** Fechamento explícito: painéis da própria família nas laterais expostas, topo e rodapé. Nunca roda sozinho. */
function SecaoFechar(): ReactElement {
  const [marcados, setMarcados] = useState<LadoFechamento[]>([]);
  const alternar = (lado: LadoFechamento): void =>
    setMarcados((atual) => (atual.includes(lado) ? atual.filter((x) => x !== lado) : [...atual, lado]));
  return (
    <>
      <div className="fam-cx-sub">Fechar</div>
      <div className="fam-cx-pills" style={{ padding: 0 }}>
        {LADOS_FECHAR.map(([lado, rotulo]) => (
          <label key={lado} className={`fam-cx-pill${marcados.includes(lado) ? ' on' : ''}`}>
            <input type="checkbox" checked={marcados.includes(lado)} onChange={() => alternar(lado)} /> {rotulo}
          </label>
        ))}
      </div>
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" onClick={() => executarPeca('Fechar', (f) => fecharFamilia(f, marcados))}>Aplicar fechamento</button>
        <button type="button" className="fam-bt" onClick={() => executarPeca('Remover fechamento', (f) => desfecharFamilia(f, marcados))}>Remover fechamento</button>
      </div>
    </>
  );
}

function SecaoVaoSelecionado({ vao, pai, extensaoXMm, extensaoZMm, espMm, baseMm }: { vao: Vao; pai: Vao | null; extensaoXMm: number; extensaoZMm: number; espMm: number; baseMm: number }): ReactElement {
  const { t } = useT();
  const preenchimento = vao.preenchimento && vao.preenchimento.tipo !== 'nenhum' ? vao.preenchimento : null;
  const extensaoDiv = vao.divisao?.eixo === 'x' ? extensaoXMm : extensaoZMm;
  return (
    <>
      <div className="fam-cx-sub" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
        <span>{t('famf_espaco_sel', { nome: nomeDoVao(vao.id, t) })}</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {vao.id !== 'raiz' && (
            <button type="button" className="fam-cx-pill" onClick={() => useFamilia.getState().set({ vaoSel: 'raiz' })}>{t('famf_movel_inteiro')}</button>
          )}
          {pai !== null && (
            <button type="button" className="fam-cx-pill" onClick={() => useFamilia.getState().set({ vaoSel: pai.id })}>{t('famf_espaco_pai', { nome: nomeDoVao(pai.id, t) })}</button>
          )}
        </div>
      </div>
      <DividirEmN vaoId={vao.id} />
      {preenchimento !== null && (
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" title={t('famf_esvaziar_dica')}
            onClick={() => executarPeca('Esvaziar o espaço', (f) => preencherVao(f, vao.id, { tipo: 'nenhum' }))}>{t('famf_esvaziar_espaco')}</button>
        </div>
      )}
      <PortasNoEspaco vaoId={vao.id} />
      {vao.divisao && (
        <>
          <div className="fam-cx-sub">{vao.divisao.eixo === 'z' ? t('famf_prateleiras') : t('famf_divisorias')}</div>
          {vao.divisao.itens.map((item, idx) => (
            <EditorItemDivisao key={item.id} vaoId={vao.id} indice={idx} itens={vao.divisao!.itens} eixo={vao.divisao!.eixo}
              spanMm={extensaoDiv} espMm={espMm} baseMm={baseMm} />
          ))}
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => executarPeca('Remover divisão do vão', (f) => removerDivisao(f, vao.id))}>{t('famf_remover_divisao')}</button>
          </div>
        </>
      )}
      {preenchimento !== null && <EditorPreenchimentoVao vaoId={vao.id} p={preenchimento} />}
    </>
  );
}

export function FamiliaCaixariaPainel(): ReactElement {
  const familia = useFamilia((s) => s.historico.atual);
  const vaoSel = useFamilia((s) => s.vaoSel);
  const res = useResolucao();
  const { t } = useT();
  const vaosResolvidos = useMemo(() => (familia.caixaria ? resolverVaosCaixaria(familia, res.env) : []), [familia, res.env]);
  const medidasGrade = useMemo(() => medidasParaGrade(res.env, familia.parametros), [res.env, familia.parametros]);

  if (!familia.caixaria) {
    return (
      <div className="fam-grp">
        <div className="fam-gh">{t('famf_painel_montar')}</div>
        <div className="fam-cx-vazio">
          <span className="fam-hint" style={{ padding: 0 }}>{t('famf_sem_caixaria')}</span>
          <button type="button" className="fam-bt" onClick={() => {
            executarPeca('Inicializar caixaria', (f) => { garantirCaixaria(f); sincronizarCaixaria(f); return null; });
            useFamilia.getState().set({ modo3d: 'prateleira', vista: '3d', vaoSel: 'raiz' });
          }}>{t('famf_preparar')}</button>
        </div>
      </div>
    );
  }

  const cx = familia.caixaria;
  const achado = vaoSel !== null ? encontrarVao(cx.raiz, vaoSel) : null;
  const vr = vaoSel !== null ? vaosResolvidos.find((v) => v.id === vaoSel) : undefined;
  const extensaoXMm = vr ? Math.max(10, Math.round((vr.max[0] - vr.min[0]) * 1000)) : 800;
  const extensaoZMm = vr ? Math.max(10, Math.round((vr.max[2] - vr.min[2]) * 1000)) : 700;
  /** Início do vão acima do chão (mm): a cota "do chão" soma isto ao espaço medido do fundo do vão. */
  const baseMm = vr ? Math.round(vr.min[2] * 1000 * 10) / 10 : 0;
  const espBruta = res.env['esp'];
  const espMm = typeof espBruta === 'number' && Number.isFinite(espBruta) && espBruta > 0 ? espBruta : 18;

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famf_painel_montar')}</div>
      <OpcoesFerramentaAtiva />
      <SecaoFachada cx={cx} medidas={medidasGrade} />
      <SecaoCaixariaBase cx={cx} />
      <details className="fam-avancado-frentes" open={cx.frentes !== undefined}>
        <summary style={{ cursor: 'pointer', fontSize: 11 }}>{t('famf_avancado')}</summary>
        <SecaoFrentes cx={cx} medidas={medidasGrade} />
      </details>
      <SecaoFechar />
      {achado ? (
        <SecaoVaoSelecionado vao={achado.vao} pai={achado.pai} extensaoXMm={extensaoXMm} extensaoZMm={extensaoZMm} espMm={espMm} baseMm={baseMm} />
      ) : (
        <>
          <div className="fam-hint">{t('famf_espaco_dica')}</div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ vaoSel: cx.raiz.id })}>{t('famf_espaco_raiz')}</button>
          </div>
        </>
      )}
    </div>
  );
}
