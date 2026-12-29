import { desfecharFamilia, fecharFamilia, type LadoFechamento } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar } from '../kit/index.ts';
import { chaveDoModo3d } from './modo3dRotulo.ts';
import {
  estilosPortaT,
  LinhaNumero,
  LinhaSelect,
  MONTAGENS_FRENTE,
} from './FamiliaCaixariaBase.tsx';
import { AvisoGavetaFrentes, PartesNoClique, QuantidadeDePortas } from './FamiliaCaixariaFacil.tsx';
import { temFrentesNaFamilia } from './frente3dTipo.ts';
import { OpcoesFerramentaFachada } from './FamiliaFachada.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { SecaoAcabFita, SecaoAcabMaterial } from './FamiliaSecoesAcabamento.tsx';
import { useFamilia } from './familiaStore.ts';
import './familiaCaixaria.css';

/*
 * Blocos do painel de propriedades que não dependem da seleção: opções da ferramenta ativa e o "Fechar" (painéis da própria
 * família nas faces expostas, agora no Avançado da camada Acabamento). O resto do painel vive em `FamiliaPainelContexto.tsx`.
 */

/** Opções da ferramenta ativa (quantidade de partes, estilo da porta, gavetas...) e, nas de fachada, as da fachada. */
export function FerramentaAtiva(): ReactElement | null {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const recuoFrentePadrao = useFamilia((s) => s.recuoFrentePadrao);
  const estiloPorta = useFamilia((s) => s.estiloPorta);
  const folhasPorta = useFamilia((s) => s.folhasPorta);
  const alvoPorta = useFamilia((s) => s.alvoPorta);
  const montagemFrente = useFamilia((s) => s.montagemFrente);
  const qtdGavetas = useFamilia((s) => s.qtdGavetas);
  const recuoGavetaInterna = useFamilia((s) => s.recuoGavetaInterna);
  const frenteInternaBaixa = useFamilia((s) => s.frenteInternaBaixa);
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
            <div className="fam-cx-pills fam-pad0">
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
          <div className="fam-hint">Com frentes, a porta vem da faixa: escolha folhas e correr no botão Porta por espaço e clique na frente no 3D.</div>
          {estiloPorta === 'giro_n' && <QuantidadeDePortas />}
          {estiloPorta === 'correr' && (
            <LinhaNumero id="cx-tool-porta-folhas-tem-frentes" rotulo={t('famf_fach_numero_folhas')}
              valor={Math.max(2, Math.min(4, folhasPorta))} min={2} max={4}
              onChange={(n) => set({ folhasPorta: n, correrPorta: true })} />
          )}
        </>
      )}
      {modo3d === 'porta' && !temFrentes && (
        <>
          <LinhaSelect id="cx-tool-porta-est" rotulo="Estilo" valor={estiloPorta} opcoes={estilosPortaT(t)}
            onChange={(v) => set(v === 'giro_n'
              ? { estiloPorta: v, folhasPorta: useFamilia.getState().nPortas, correrPorta: false }
              : v === 'correr'
                ? { estiloPorta: v, correrPorta: true, folhasPorta: Math.max(2, Math.min(8, folhasPorta)) }
                : { estiloPorta: v, correrPorta: false })} />
          {estiloPorta === 'giro_n' && <QuantidadeDePortas />}
          {estiloPorta === 'correr' && (
            <LinhaNumero id="cx-tool-porta-folhas-correr" rotulo={t('famf_fach_numero_folhas')}
              valor={Math.max(2, Math.min(8, folhasPorta))} min={2} max={8}
              onChange={(n) => set({ folhasPorta: n, correrPorta: true })} />
          )}
          <LinhaSelect id="cx-tool-porta-mont" rotulo={t('famf_montagem')} valor={montagemFrente} opcoes={MONTAGENS_FRENTE} onChange={(v) => set({ montagemFrente: v })} />
          <div className="fam-row">
            <label>{t('famf_onde_porta')}</label>
            <div className="fam-cx-pills fam-pad0">
              <button type="button" className={`fam-cx-pill${alvoPorta === 'inteiro' ? ' on' : ''}`}
                onClick={() => set({ alvoPorta: 'inteiro' })}>{t('famf_movel_inteiro')}</button>
              <button type="button" className={`fam-cx-pill${alvoPorta === 'vao' ? ' on' : ''}`}
                onClick={() => set({ alvoPorta: 'vao' })}>{t('famf_so_este_espaco')}</button>
            </div>
          </div>
        </>
      )}
      {(modo3d === 'gavetas' || modo3d === 'gaveta_interna') && (
        <>
          <div className="fam-row">
            <label>{t('famf_qtd_rapida')}</label>
            <div className="fam-cx-pills fam-pad0">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" className={`fam-cx-pill${qtdGavetas === n ? ' on' : ''}`} onClick={() => set({ qtdGavetas: n })}>{n}</button>
              ))}
            </div>
          </div>
          <LinhaNumero id="cx-tool-gav-qtd" rotulo={t('famf_quantidade')} valor={qtdGavetas} min={1} max={24}
            onChange={(v) => Number.isInteger(v) && set({ qtdGavetas: v })} />
          {modo3d === 'gavetas' && !temFrentes && <LinhaSelect id="cx-tool-gav-mont" rotulo={t('famf_montagem')} valor={montagemFrente} opcoes={MONTAGENS_FRENTE} onChange={(v) => set({ montagemFrente: v })} />}
          {modo3d === 'gavetas' && temFrentes && <AvisoGavetaFrentes quantidade={qtdGavetas} />}
          {modo3d === 'gaveta_interna' && (
            <>
              <LinhaNumero id="cx-tool-gavint-recuo" rotulo={t('famg_interna_recuo')} valor={recuoGavetaInterna} min={0} max={200} step={5}
                onChange={(v) => set({ recuoGavetaInterna: v })} />
              <div className="fam-row">
                <span className="fam-cx-pill fam-ponteiro">
                  <Alternar checked={frenteInternaBaixa} onChange={(v) => set({ frenteInternaBaixa: v })}>{t('famg_interna_baixa')}</Alternar>
                </span>
              </div>
            </>
          )}
        </>
      )}
      <OpcoesFerramentaFachada />
      {modo3d === 'material_conta_gotas' && <SecaoAcabMaterial />}
      {modo3d === 'fita_borda' && <SecaoAcabFita />}
    </>
  );
}

const LADOS_FECHAR: [LadoFechamento, string][] = [['esquerda', 'Esquerda'], ['direita', 'Direita'], ['topo', 'Topo'], ['rodape', 'Rodapé']];

/** Fechamento explícito: painéis da própria família nas laterais expostas, topo e rodapé. Nunca roda sozinho. */
export function SecaoFechar(): ReactElement {
  const [marcados, setMarcados] = useState<LadoFechamento[]>([]);
  const alternar = (lado: LadoFechamento): void =>
    setMarcados((atual) => (atual.includes(lado) ? atual.filter((x) => x !== lado) : [...atual, lado]));
  return (
    <>
      <div className="fam-cx-sub">Fechar</div>
      <div className="fam-cx-pills fam-pad0">
        {LADOS_FECHAR.map(([lado, rotulo]) => (
          <span key={lado} className={`fam-cx-pill${marcados.includes(lado) ? ' on' : ''}`}>
            <Alternar checked={marcados.includes(lado)} onChange={() => alternar(lado)}>{rotulo}</Alternar>
          </span>
        ))}
      </div>
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" onClick={() => executarPeca('Fechar', (f) => fecharFamilia(f, marcados))}>Aplicar fechamento</button>
        <button type="button" className="fam-bt" onClick={() => executarPeca('Remover fechamento', (f) => desfecharFamilia(f, marcados))}>Remover fechamento</button>
      </div>
    </>
  );
}
