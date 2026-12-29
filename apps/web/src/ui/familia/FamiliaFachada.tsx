import {
  ajustarPortaDaFachada,
  apagarParteFachada,
  completarGavetasDaFachada,
  conferirGavetasDaFachada,
  cortesDaFachada,
  definirFolgaFrentes,
  definirMaterialDaFrente,
  definirSobreposicaoFrentes,
  desenharGavetasNaFachada,
  desenharPortaNaFachada,
  dividirParteFachada,
  espacosComPortaPropria,
  encontrarVao,
  folgaDoRegistro,
  gavetasAtrasDePortas,
  gavetasDaFachadaSemCaixa,
  largurasDasFolhasMm,
  mesclarPartesFachada,
  migrarPortasDosEspacos,
  removerCorteFachada,
  retanguloDaParteDaFachada,
  retanguloDaParteMm,
  retanguloFinalDaFrente,
  sincronizarCaixaria,
  SOBREPOSICAO_PADRAO,
  vaoDaParteVao,
  type Caixaria,
  type FrenteModulo,
  type PreenchimentoVao,
  type SobreposicaoFrente,
} from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { FerragensDaParte, SecaoFerragensPadrao } from './FamiliaFerragens.tsx';
import { LinhaNumero, LinhaSelect } from './FamiliaCaixariaBase.tsx';
import { OpcoesDesenharGaveta, ParteGaveta, textoProblemaGaveta } from './FamiliaFachadaGaveta.tsx';
import { EditorPreenchimentoVao } from './FamiliaCaixariaPecaCtrl.tsx';
import { FamiliaMaterialPicker } from './FamiliaMaterialPicker.tsx';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { medidasParaGrade, nomeDaParteFachada, nomeDoVao, type MedidasGrade } from './frentesTela.ts';

export { nomeDaParteFachada, nomeDoVao } from './frentesTela.ts';

/*
 * Seção FACHADA do painel de propriedades: ferramentas Desenhar porta, Dividir frente, padrão do móvel,
 * lista de cortes, parte selecionada e avisos. As gavetas da fachada ficam em `FamiliaFachadaGaveta.tsx`.
 */

export function useMedidasDaGrade(): MedidasGrade {
  const parametros = useFamilia((s) => s.historico.atual.parametros);
  const res = useResolucao();
  return useMemo(() => medidasParaGrade(res.env, parametros), [res.env, parametros]);
}

const SOBREPOSICOES: SobreposicaoFrente[] = ['sobreposta', 'meia', 'embutida'];
const CHAVE_SOBRE: Record<SobreposicaoFrente, keyof Dict> = {
  sobreposta: 'famf_sobre_sobreposta',
  meia: 'famf_sobre_meia',
  embutida: 'famf_sobre_embutida',
};

function Pills({ valores, atual, rotulo, onEscolher }: {
  valores: ReadonlyArray<[string, string]>; atual: string; rotulo: string; onEscolher: (v: string) => void;
}): ReactElement {
  return (
    <div className="fam-row">
      <label>{rotulo}</label>
      <div className="fam-cx-pills fam-pad0">
        {valores.map(([v, r]) => (
          <button key={v} type="button" className={`fam-cx-pill${atual === v ? ' on' : ''}`} onClick={() => onEscolher(v)}>{r}</button>
        ))}
      </div>
    </div>
  );
}

function OpcoesDesenharPorta(): ReactElement {
  const { t } = useT();
  const folhas = useFamilia((s) => s.folhasDesenho);
  const correr = useFamilia((s) => s.correrDesenho);
  const lado = useFamilia((s) => s.ladoDesenho);
  const sobre = useFamilia((s) => s.sobreposicaoDesenho);
  const folga = useFamilia((s) => s.folgaDesenho);
  const set = useFamilia.getState().set;
  return (
    <>
      <div className="fam-hint">{t('famf_fach_dica_porta')}</div>
      <Pills rotulo={t('famf_fach_folhas')} atual={correr ? 'correr' : String(folhas)}
        valores={[['1', '1'], ['2', '2'], ['3', '3'], ['correr', t('famf_correr')]]}
        onEscolher={(v) => {
          if (v === 'correr') set({ correrDesenho: true, folhasDesenho: Math.max(2, Math.min(4, folhas)) });
          else set({ correrDesenho: false, folhasDesenho: Number(v) });
        }} />
      <LinhaNumero id="fach-folhas-n" rotulo={correr ? t('famf_fach_numero_folhas') : t('famf_fach_folhas_outro')}
        valor={folhas} min={correr ? 2 : 1} max={correr ? 4 : 12}
        onChange={(n) => Number.isInteger(n) && set({ folhasDesenho: n })} />
      {!correr && folhas === 1 && (
        <Pills rotulo={t('famf_fach_lado')} atual={lado} valores={[['esquerda', t('famf_lado_esquerda')], ['direita', t('famf_lado_direita')]]}
          onEscolher={(v) => set({ ladoDesenho: v === 'direita' ? 'direita' : 'esquerda' })} />
      )}
      <LinhaSelect id="fach-sobre-nova" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => set({ sobreposicaoDesenho: v === 'padrao' ? null : (v as SobreposicaoFrente) })} />
      <LinhaNumero id="fach-folga-nova" rotulo={`${t('famf_fach_folga')}${folga === null ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={folga ?? 2} min={0} max={10} step={0.5} onChange={(n) => set({ folgaDesenho: n })} />
      {folga !== null && (
        <div className="fam-cx-acoes-lin"><button type="button" className="fam-bt" onClick={() => set({ folgaDesenho: null })}>{t('famf_sobre_padrao')}</button></div>
      )}
    </>
  );
}

function OpcoesDividir(): ReactElement {
  const { t } = useT();
  const eixo = useFamilia((s) => s.eixoCorte);
  return (
    <>
      <div className="fam-hint">{t('famf_rb_fachada_dividir_dica')}</div>
      <Pills rotulo={t('famf_fach_eixo')} atual={eixo} valores={[['z', t('famf_fach_horizontal')], ['x', t('famf_fach_vertical')]]}
        onEscolher={(v) => useFamilia.getState().set({ eixoCorte: v === 'x' ? 'x' : 'z' })} />
    </>
  );
}

function PadraoDoMovel({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const sobre = cx.frentes?.sobreposicao ?? SOBREPOSICAO_PADRAO;
  const folga = folgaDoRegistro(cx.frentes);
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_padrao_movel')}</div>
      <LinhaSelect id="fach-sobre-movel" rotulo={t('famf_fach_sobre')} valor={sobre}
        opcoes={SOBREPOSICOES.map((s): [SobreposicaoFrente, string] => [s, t(CHAVE_SOBRE[s])])}
        onChange={(v) => setErro(executarPeca(t('famf_fach_acao_padrao'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const e = definirSobreposicaoFrentes(f.caixaria, v);
          if (e === null) sincronizarCaixaria(f);
          return e;
        }))} />
      <LinhaNumero id="fach-folga-movel" rotulo={t('famf_fach_folga')} valor={folga} min={0} max={10} step={0.5}
        onChange={(n) => setErro(executarPeca(t('famf_fach_acao_padrao'), (f) => {
          if (f.caixaria === undefined) return 'família sem caixaria';
          const e = definirFolgaFrentes(f.caixaria, n);
          if (e === null) sincronizarCaixaria(f);
          return e;
        }))} />
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

export function ListaCortes({ cx, medidas }: { cx: Caixaria; medidas: MedidasGrade }): ReactElement | null {
  const { t } = useT();
  const cortes = cortesDaFachada(cx, medidas);
  if (cortes.length === 0) return null;
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_cortes')}</div>
      {cortes.map((c) => (
        <div key={c.id} className="fam-row">
          <label>{t(c.eixo === 'x' ? 'famf_fach_corte_x' : 'famf_fach_corte_z', { mm: Math.round(c.posMm * 10) / 10 })}</label>
          <button type="button" className="fam-bt"
            onClick={() => executarPeca(t('famf_fach_acao_remover_corte'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const e = removerCorteFachada(f.caixaria, c.id, medidas);
              if (e === null) sincronizarCaixaria(f);
              return e;
            })}>{t('famf_fach_remover')}</button>
        </div>
      ))}
    </>
  );
}

/** Parte da fachada que é uma porta/gaveta do preenchimento por espaço (modelos prontos): mostra e edita o próprio vão. */
function PartePreenchimento({ cx, medidas, id, vaoId, p }: {
  cx: Caixaria; medidas: MedidasGrade; id: string; vaoId: string; p: Exclude<PreenchimentoVao, { tipo: 'nenhum' }>;
}): ReactElement {
  const { t } = useT();
  const ret = retanguloDaParteDaFachada(cx, id, medidas);
  const folhas = p.tipo === 'porta'
    ? p.estilo === 'correr'
      ? Math.max(2, Math.min(8, Math.round(p.folhasCorrer ?? 2)))
      : p.estilo === 'giro_2' ? 2 : p.estilo === 'giro_n' ? Math.max(2, p.folhas ?? 2) : 1
    : 0;
  const medidasTexto = ret === null
    ? null
    : p.tipo === 'gavetas'
      ? t('famf_fach_medidas_gaveta', { l: Math.round((ret.x1 - ret.x0) * 10) / 10, a: Math.round((ret.z1 - ret.z0) * 10) / 10 })
      : t('famf_fach_medidas', { l: Math.round((ret.x1 - ret.x0) * 10) / 10, a: Math.round((ret.z1 - ret.z0) * 10) / 10 });
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
      <div className="fam-hint">
        {p.tipo === 'porta' ? t('famf_fach_parte_porta', { n: folhas }) : p.tipo === 'gavetas' ? t('famf_fach_parte_gavetas', { n: p.quantidade }) : p.tipo}
        {medidasTexto !== null && ` · ${medidasTexto}`}
      </div>
      <div className="fam-hint">{t('famf_fach_preenchimento_dica')}</div>
      <EditorPreenchimentoVao vaoId={vaoId} p={p} />
    </>
  );
}

export function ParteSelecionada({ cx, medidas, id }: { cx: Caixaria; medidas: MedidasGrade; id: string }): ReactElement | null {
  const { t } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const materiaisVisuais = useMateriaisFamilia();
  const vaoPreenchId = vaoDaParteVao(id);
  if (vaoPreenchId !== null) {
    const vao = encontrarVao(cx.raiz, vaoPreenchId)?.vao;
    const p = vao?.preenchimento;
    if (p === undefined || p.tipo === 'nenhum') return null;
    return <PartePreenchimento cx={cx} medidas={medidas} id={id} vaoId={vaoPreenchId} p={p} />;
  }
  const frente: FrenteModulo | undefined = cx.frentes?.frentes.find((f) => f.id === id);
  const celula = /^area-c(\d+)-r(\d+)$/.exec(id);
  const area = frente?.area ?? (celula === null ? null : { id, c0: Number(celula[1]), c1: Number(celula[1]), r0: Number(celula[2]), r1: Number(celula[2]) });
  if (area === null) return null;
  const rodar = (rotulo: string, receita: (c: Caixaria) => string | null): void => {
    setErro(executarPeca(rotulo, (f) => {
      if (f.caixaria === undefined) return 'família sem caixaria';
      const e = receita(f.caixaria);
      if (e === null) sincronizarCaixaria(f);
      return e;
    }));
  };
  const ret = retanguloDaParteMm(cx, area, medidas);
  const outros = (cx.frentes?.frentes ?? []).filter((f) => f.id !== id);
  const meio = (a: number, b: number): number => Math.round((a + b) / 2 / 10) * 10;

  if (frente === undefined) {
    return (
      <>
        <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
        <div className="fam-hint">{t('famf_fach_parte_aberta')}</div>
        {ret !== null && (
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => {
              const s = useFamilia.getState();
              rodar(t('famf_fach_acao_porta'), (c) => {
                const r = desenharPortaNaFachada(c, ret, {
                  folhas: s.folhasDesenho, abre: s.ladoDesenho,
                  ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
                  ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
                }, medidas);
                if (r.erro === null && r.id !== undefined) useFamilia.getState().set({ parteSel: r.id });
                return r.erro;
              });
            }}>{t('famf_fach_por_porta')}</button>
            <button type="button" className="fam-bt" onClick={() => {
              const s = useFamilia.getState();
              rodar(t('famg_acao_gavetas'), (c) => {
                const r = desenharGavetasNaFachada(c, ret, {
                  quantidade: s.gavetasDesenho,
                  ...(s.sobreposicaoDesenho !== null ? { sobreposicao: s.sobreposicaoDesenho } : {}),
                  ...(s.folgaDesenho !== null ? { folga: s.folgaDesenho } : {}),
                }, medidas);
                if (r.erro === null && r.id !== undefined) useFamilia.getState().set({ parteSel: r.id });
                return r.erro;
              });
            }}>{t('famg_por_gavetas')}</button>
          </div>
        )}
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }

  if (frente.tipo === 'gavetas') {
    return (
      <ParteGaveta
        cx={cx}
        frente={frente}
        id={id}
        medidas={medidas}
        ret={ret}
        outros={outros}
        folgaPadrao={folgaDoRegistro(cx.frentes)}
        erro={erro}
        setErro={setErro}
        rodar={rodar}
      />
    );
  }

  if (frente.tipo !== 'porta') {
    return (
      <>
        <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_apagar'), (c) => apagarParteFachada(c, id))}>{t('famf_fach_apagar')}</button>
        </div>
        {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
      </>
    );
  }

  const final = retanguloFinalDaFrente(cx, frente, medidas);
  const folhas = frente.folhas ?? 1;
  const larguras = largurasDasFolhasMm(cx, frente, medidas);
  const sobre = frente.sobreposicao;
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_parte_sel')}</div>
      <div className="fam-hint">
        {t('famf_fach_parte_porta', { n: folhas })}
        {final !== null && ` · ${t('famf_fach_medidas', { l: Math.round((final.x1 - final.x0) * 10) / 10, a: Math.round((final.z1 - final.z0) * 10) / 10 })}`}
        {larguras.length > 1 && ` · ${larguras.map((w) => Math.round(w * 10) / 10).join(' / ')} mm`}
      </div>
      <Pills rotulo={t('famf_fach_folhas')} atual={frente.correr === true ? 'correr' : String(folhas)}
        valores={[['1', '1'], ['2', '2'], ['3', '3'], ['correr', t('famf_correr')]]}
        onEscolher={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => (v === 'correr'
          ? ajustarPortaDaFachada(c, id, { folhas: Math.max(2, Math.min(4, folhas)), correr: true }, medidas)
          : ajustarPortaDaFachada(c, id, { folhas: Number(v), correr: false }, medidas)))} />
      {frente.correr === true && (
        <LinhaSelect id="fach-correr-folhas-parte" rotulo={t('famf_fach_numero_folhas')}
          valor={String(Math.max(2, Math.min(4, folhas)))} opcoes={[['2', '2'], ['3', '3'], ['4', '4']]}
          onChange={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { folhas: Number(v), correr: true }, medidas))} />
      )}
      {folhas === 1 && frente.correr !== true && (
        <Pills rotulo={t('famf_fach_lado')} atual={frente.abre === 'direita' ? 'direita' : 'esquerda'}
          valores={[['esquerda', t('famf_lado_esquerda')], ['direita', t('famf_lado_direita')]]}
          onEscolher={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { abre: v === 'direita' ? 'direita' : 'esquerda' }, medidas))} />
      )}
      <LinhaSelect id="fach-sobre-parte" rotulo={t('famf_fach_sobre')} valor={sobre ?? 'padrao'}
        opcoes={[['padrao', t('famf_sobre_padrao')], ...SOBREPOSICOES.map((s): [string, string] => [s, t(CHAVE_SOBRE[s])])]}
        onChange={(v) => rodar(t('famf_fach_acao_ajustar'), (c) => (v === 'padrao'
          ? ajustarPortaDaFachada(c, id, {}, medidas, ['sobreposicao'])
          : ajustarPortaDaFachada(c, id, { sobreposicao: v as SobreposicaoFrente }, medidas)))} />
      <LinhaNumero id="fach-folga-parte" rotulo={`${t('famf_fach_folga')}${frente.folga === undefined ? ` (${t('famf_sobre_padrao')})` : ''}`}
        valor={frente.folga ?? folgaDoRegistro(cx.frentes)} min={0} max={10} step={0.5}
        onChange={(n) => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, { folga: n }, medidas))} />
      {frente.folga !== undefined && (
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" onClick={() => rodar(t('famf_fach_acao_ajustar'), (c) => ajustarPortaDaFachada(c, id, {}, medidas, ['folga']))}>{t('famf_sobre_padrao')}</button>
        </div>
      )}
      <FamiliaMaterialPicker
        materiais={materiaisVisuais.lista}
        atual={frente.material}
        rotulo={t('fame_mat_frente')}
        permitirPadrao
        aoEscolher={(mat) => setErro(executarPeca(t('fame_mat_frente'), (f) => definirMaterialDaFrente(f, id, mat)))}
      />
      <FerragensDaParte frente={frente} medidas={medidas} rodar={rodar} />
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
        <LinhaSelect id="fach-mesclar" rotulo={t('famf_fach_mesclar')} valor=""
          opcoes={[['', '…'], ...outros.map((o): [string, string] => [o.id, nomeDaParteFachada(cx, o.id, t)])]}
          onChange={(outro) => { if (outro !== '') rodar(t('famf_fach_acao_mesclar'), (c) => mesclarPartesFachada(c, id, outro, medidas).erro); }} />
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

export function OpcoesFerramentaFachada(): ReactElement | null {
  const modo3d = useFamilia((s) => s.modo3d);
  if (modo3d === 'fachada_porta') return <OpcoesDesenharPorta />;
  if (modo3d === 'fachada_gaveta') return <OpcoesDesenharGaveta />;
  if (modo3d === 'fachada_dividir') return <OpcoesDividir />;
  return null;
}

export function FachadaGeral({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  const modo3d = useFamilia((s) => s.modo3d);
  const medidas = useMedidasDaGrade();
  const [erro, setErro] = useState<string | null>(null);
  const comPortaPropria = espacosComPortaPropria(cx);
  const gavetasSemCaixa = gavetasDaFachadaSemCaixa(cx);
  return (
    <>
      <div className="fam-cx-sub">{t('famf_fach_titulo')}</div>
      {modo3d !== 'fachada_porta' && modo3d !== 'fachada_gaveta' && modo3d !== 'fachada_dividir' && <div className="fam-hint">{t('famc_fach_dica_vazio')}</div>}
      <PadraoDoMovel cx={cx} />
      <SecaoFerragensPadrao />
      {comPortaPropria.length > 0 && (
        <>
          <div className="fam-hint">{t('famf_fach_migrar_dica')}</div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => setErro(executarPeca(t('famf_fach_acao_migrar'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const r = migrarPortasDosEspacos(f.caixaria, medidas);
              if (r.migradas === 0) return t('famf_fach_migrar_nada');
              sincronizarCaixaria(f);
              return null;
            }))}>{t('famf_fach_migrar', { n: comPortaPropria.length })}</button>
          </div>
        </>
      )}
      {gavetasSemCaixa.length > 0 && (
        <>
          <div className="fam-hint">{t('famg_migrar_dica')}</div>
          <div className="fam-cx-acoes-lin">
            <button type="button" className="fam-bt" onClick={() => setErro(executarPeca(t('famg_acao_migrar_caixas'), (f) => {
              if (f.caixaria === undefined) return 'família sem caixaria';
              const n = completarGavetasDaFachada(f.caixaria);
              if (n > 0) sincronizarCaixaria(f);
              return null;
            }))}>{t('famg_migrar_sem_caixa', { n: gavetasSemCaixa.length })}</button>
          </div>
        </>
      )}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

export function FachadaAvisos({ cx }: { cx: Caixaria }): ReactElement | null {
  const { t } = useT();
  const medidas = useMedidasDaGrade();
  const atrasDePorta = gavetasAtrasDePortas(cx, medidas);
  const problemasCaixa = conferirGavetasDaFachada(cx, medidas);
  if (atrasDePorta.length === 0 && problemasCaixa.length === 0) return null;
  return (
    <>
      {atrasDePorta.length > 0 && (
        <div className="fam-msg aviso" role="status">
          {t('famf_fach_aviso_gavetas', { nome: atrasDePorta.map((id) => nomeDoVao(id, t)).join(', ') })}
        </div>
      )}
      {problemasCaixa.map((p, idx) => (
        <div key={`${p.frenteId}-${p.gaveta}-${idx}`} className="fam-msg aviso" role="status">
          {textoProblemaGaveta(t, p)}
        </div>
      ))}
    </>
  );
}
