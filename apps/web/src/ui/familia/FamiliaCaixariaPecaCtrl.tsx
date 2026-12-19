import {
  ALTURA_MINIMA_FRENTE_GAVETA_MM,
  alterarDivisaoItem,
  cortesDaFachada,
  definirTampoCaixaria,
  esvaziarNicho,
  encontrarDivisaoPorPecaId,
  encontrarVao,
  folgaDaFrente,
  moverCorteFachada,
  preencherVao,
  retanguloDaParteMm,
  retanguloFinalDaFrente,
  sincronizarCaixaria,
  type Caixaria,
  type CorteDaFachada,
  type Familia,
  type FrenteModulo,
  type MedidasFrentes,
  type ModoDivisao,
  type Peca,
  type PreenchimentoVao,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, CampoNumero, LinhaCampo } from '../kit/index.ts';
import { FerragensDoEspaco } from './FamiliaFerragens.tsx';
import {
  estilosPortaT,
  LinhaNumero,
  LinhaSelect,
  MODOS_DIVISAO,
  MONTAGENS_FRENTE,
} from './FamiliaCaixariaBase.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { medidasParaGrade, nomeDaParteFachada, nomeDoVao, type MedidasGrade } from './frentesTela.ts';

const TOL_LINHA_MM = 0.5;

/** Id de frente como o compilador o usa nas peças (`cx_frente_<id>`): só letras, números e `_`. */
function idLimpoDeFrente(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, '_');
}

/**
 * Frente de gavetas dona da peça selecionada (frente ou caixa da gaveta). As peças das frentes guardam em `grupo` o id da
 * área da fachada; o id `cx_frente_<frente>`/`cx_gav_<frente>_` fica de reserva para peças antigas sem grupo.
 */
export function frenteDeGavetaDaPeca(cx: Caixaria | undefined, peca: Pick<Peca, 'id' | 'grupo'>): FrenteModulo | null {
  const frentes = cx?.frentes?.frentes ?? [];
  const porGrupo = peca.grupo === undefined
    ? undefined
    : frentes.find((f) => f.tipo === 'gavetas' && (f.area.id === peca.grupo || f.id === peca.grupo));
  if (porGrupo !== undefined) return porGrupo;
  for (const f of frentes) {
    if (f.tipo !== 'gavetas') continue;
    const base = idLimpoDeFrente(f.id);
    if (peca.id === `cx_frente_${base}` || peca.id.startsWith(`cx_frente_${base}_`) || peca.id.startsWith(`cx_gav_${base}_`)) return f;
  }
  return null;
}

/** Altura (mm) de cada gaveta da frente de fachada, já com a folga entre elas; `null` se a área saiu da grade. */
export function alturaDaGavetaDaFrente(cx: Caixaria, frente: FrenteModulo, medidas: MedidasFrentes): number | null {
  const r = retanguloFinalDaFrente(cx, frente, medidas);
  if (r === null) return null;
  const n = Math.max(1, Math.round(frente.quantidade ?? 3));
  return (r.z1 - r.z0 - (n - 1) * folgaDaFrente(frente, cx.frentes)) / n;
}

/**
 * Linha de corte que governa a altura da frente: a de cima (limite superior da área) ou, se a frente encosta no topo da
 * caixa, a de baixo. `null` quando a frente ocupa o móvel inteiro sem corte para mover.
 */
export function linhaDeCorteDaFrente(cx: Caixaria, frente: FrenteModulo, medidas: MedidasFrentes): { corte: CorteDaFachada; lado: 'superior' | 'inferior' } | null {
  const area = retanguloDaParteMm(cx, frente.area, medidas);
  if (area === null) return null;
  const cortes = cortesDaFachada(cx, medidas).filter((c) => c.eixo === 'z');
  const superior = cortes.find((c) => Math.abs(c.posMm - area.z1) <= TOL_LINHA_MM);
  if (superior !== undefined) return { corte: superior, lado: 'superior' };
  const inferior = cortes.find((c) => Math.abs(c.posMm - area.z0) <= TOL_LINHA_MM);
  if (inferior !== undefined) return { corte: inferior, lado: 'inferior' };
  return null;
}

/**
 * Define a altura (mm) de cada gaveta da frente `frenteId`, movendo a linha de corte que limita a área e mantendo a
 * caixa e a corrediça amarradas à frente. Um passo de desfazer; em erro a família fica intacta.
 */
export function definirAlturaDaGaveta(f: Familia, frenteId: string, alturaMm: number, medidas: MedidasFrentes): string | null {
  const cx = f.caixaria;
  if (cx === undefined) return 'família sem caixaria';
  const frente = cx.frentes?.frentes.find((x) => x.id === frenteId);
  if (frente === undefined) return 'frente não existe';
  if (frente.tipo !== 'gavetas') return 'a frente não é de gavetas';
  if (!Number.isFinite(alturaMm) || alturaMm <= 0) return 'altura inválida';
  const n = Math.max(1, Math.round(frente.quantidade ?? 3));
  if (alturaMm < ALTURA_MINIMA_FRENTE_GAVETA_MM - TOL_LINHA_MM) {
    return `cada gaveta precisa de pelo menos ${ALTURA_MINIMA_FRENTE_GAVETA_MM} mm de altura (esta ficaria com ${Math.floor(alturaMm)} mm)`;
  }
  const atual = alturaDaGavetaDaFrente(cx, frente, medidas);
  if (atual === null) return 'a frente está fora da grade';
  const borda = linhaDeCorteDaFrente(cx, frente, medidas);
  if (borda === null) return 'não há linha de corte para ajustar a altura desta gaveta';
  const deltaCelula = (alturaMm - atual) * n;
  const novaPos = borda.lado === 'superior' ? borda.corte.posMm + deltaCelula : borda.corte.posMm - deltaCelula;
  const erro = moverCorteFachada(cx, borda.corte.id, novaPos, medidas);
  if (erro === null) sincronizarCaixaria(f);
  return erro;
}

function medidasDaFamilia(familia: Familia, env: Record<string, unknown>): MedidasGrade {
  const atual = useFamilia.getState().historico.atual;
  return medidasParaGrade(atual.id === familia.id ? env : {}, familia.parametros ?? []);
}

const PILLS_RECUO: Array<[number, string]> = [
  [-20, 'Avançar 20'],
  [0, 'Rente (0)'],
  [20, 'Recuar 20'],
  [50, 'Recuar 50'],
];

function textoRecuo(recuo: number): string {
  if (recuo < 0) return `Avança ${Math.abs(recuo)} mm além da frente`;
  if (recuo > 0) return `Recua ${recuo} mm para dentro`;
  return 'Rente à face frontal (0 mm)';
}

export function EditorPreenchimentoVao({
  vaoId,
  p,
}: {
  vaoId: string;
  p: Exclude<PreenchimentoVao, { tipo: 'nenhum' }>;
}): ReactElement {
  const { t } = useT();
  const atualizar = (proximo: PreenchimentoVao): void => {
    executarPeca('Alterar preenchimento do vão', (f) => preencherVao(f, vaoId, proximo));
  };

  return (
    <>
      <div className="fam-cx-sub">{t('famf_preenchimento', { tipo: p.tipo === 'porta' ? t('famf_tipo_porta') : p.tipo === 'gavetas' ? t('famf_tipo_gavetas') : p.tipo })}</div>
      {p.tipo === 'porta' && (
        <>
          <LinhaSelect id="cx-vao-porta-est" rotulo="Estilo" valor={p.estilo} opcoes={estilosPortaT(t)}
            onChange={(estilo) => {
              const { folhas: folhasAntes, ...resto } = p;
              atualizar(estilo === 'giro_n' ? { ...resto, estilo, folhas: folhasAntes ?? 3 } : { ...resto, estilo });
            }} />
          {p.estilo === 'giro_n' && (
            <LinhaNumero id="cx-vao-porta-folhas" rotulo={t('famf_porta_quantidade')} valor={p.folhas ?? 3} min={2} max={12}
              onChange={(folhas) => Number.isInteger(folhas) && atualizar({ ...p, folhas })} />
          )}
          {p.estilo === 'correr' && (
            <LinhaNumero id="cx-vao-porta-folhas-correr" rotulo={t('famf_fach_numero_folhas')} valor={p.folhasCorrer ?? 2} min={2} max={8}
              onChange={(folhasCorrer) => Number.isInteger(folhasCorrer) && atualizar({ ...p, folhasCorrer })} />
          )}
          <LinhaSelect id="cx-vao-porta-mont" rotulo={t('famf_montagem')} valor={p.montagem} opcoes={MONTAGENS_FRENTE} onChange={(montagem) => atualizar({ ...p, montagem })} />
          {p.estilo === 'giro_1' && (
            <LinhaSelect
              id="cx-vao-porta-lado"
              rotulo="Dobradiça"
              valor={p.dobradicaLado ?? 'esquerda'}
              opcoes={[['esquerda', 'Esquerda'], ['direita', 'Direita']]}
              onChange={(dobradicaLado) => atualizar({ ...p, dobradicaLado })}
            />
          )}
          {vaoId !== 'raiz' && (
            <div className="fam-cx-acoes-lin">
              <button
                type="button"
                className="fam-bt"
                onClick={() => executarPeca('Aplicar porta no módulo inteiro', (f) => {
                  const err = preencherVao(f, vaoId, { tipo: 'nenhum' });
                  if (err) return err;
                  return preencherVao(f, 'raiz', p);
                })}
              >
                {t('famf_aplicar_porta_movel')}
              </button>
            </div>
          )}
        </>
      )}
      {p.tipo === 'gavetas' && (
        <>
          <div className="fam-row">
            <label>{t('famg_qtd_gavetas')}</label>
            <div className="fam-cx-pills fam-pad0">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button key={n} type="button" className={`fam-cx-pill${p.quantidade === n ? ' on' : ''}`}
                  onClick={() => atualizar({ ...p, quantidade: n })}>{n}</button>
              ))}
            </div>
          </div>
          <LinhaNumero id="cx-vao-gav-qtd" rotulo={t('famf_quantidade')} valor={p.quantidade} min={1} max={24}
            onChange={(quantidade) => Number.isInteger(quantidade) && atualizar({ ...p, quantidade })} />
          <div className="fam-row">
            <span className="fam-cx-pill fam-ponteiro">
              <Alternar checked={p.interna !== undefined} onChange={(v) => {
                if (v) atualizar({ ...p, interna: p.interna ?? { recuo: 20, frenteBaixa: false } });
                else {
                  const { interna: _rm, ...resto } = p;
                  atualizar(resto);
                }
              }}>{t('famg_interna_toggle')}</Alternar>
            </span>
          </div>
          {p.interna !== undefined ? (
            <>
              <LinhaNumero id="cx-vao-gavint-recuo" rotulo={t('famg_interna_recuo')} valor={p.interna.recuo ?? 20} min={0} max={200} step={5}
                onChange={(recuo) => atualizar({ ...p, interna: { ...p.interna, recuo } })} />
              <div className="fam-row">
                <span className="fam-cx-pill fam-ponteiro">
                  <Alternar checked={p.interna.frenteBaixa === true}
                    onChange={(v) => atualizar({ ...p, interna: { ...p.interna, frenteBaixa: v } })}>{t('famg_interna_baixa')}</Alternar>
                </span>
              </div>
            </>
          ) : (
            <LinhaSelect id="cx-vao-gav-mont" rotulo={t('famf_montagem')} valor={p.montagem} opcoes={MONTAGENS_FRENTE} onChange={(montagem) => atualizar({ ...p, montagem })} />
          )}
        </>
      )}
      {p.tipo === 'cabideiro' && (
        <LinhaNumero id="cx-vao-cab-off" rotulo="Afastamento topo (mm)" valor={p.alturaOffsetTopo ?? 60} min={0} step={5}
          onChange={(alturaOffsetTopo) => atualizar({ ...p, alturaOffsetTopo })} />
      )}
      {p.tipo === 'ripado' && (
        <>
          <LinhaSelect id="cx-vao-rip-dir" rotulo="Direção" valor={p.direcao}
            opcoes={[['vertical', 'Vertical'], ['horizontal', 'Horizontal']]} onChange={(direcao) => atualizar({ ...p, direcao })} />
          <LinhaNumero id="cx-vao-rip-larg" rotulo="Largura ripa (mm)" valor={p.larguraRipa} min={5} step={1}
            onChange={(larguraRipa) => atualizar({ ...p, larguraRipa })} />
          <LinhaNumero id="cx-vao-rip-esp" rotulo="Espaçamento (mm)" valor={p.espacamento} min={0} step={1}
            onChange={(espacamento) => atualizar({ ...p, espacamento })} />
        </>
      )}
      {p.tipo === 'sapateira' && (
        <LinhaNumero id="cx-vao-sap-qtd" rotulo="Prateleiras" valor={p.quantidade} min={1} max={32}
          onChange={(quantidade) => Number.isInteger(quantidade) && atualizar({ ...p, quantidade })} />
      )}
      <FerragensDoEspaco vaoId={vaoId} p={p} />
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" title={t('famf_nicho_dica')}
          onClick={() => executarPeca(t('famf_nicho_esvaziar'), (f) => esvaziarNicho(f, vaoId))}>
          {t('famf_nicho_esvaziar')}
        </button>
      </div>
    </>
  );
}

export function FamiliaCaixariaPecaCtrl({ familia, peca }: { familia: Familia; peca: Peca }): ReactElement | null {
  const { t } = useT();
  const res = useResolucao();
  const cx = familia.caixaria;
  if (!cx) return null;

  const divMatch = encontrarDivisaoPorPecaId(cx.raiz, peca.id);
  if (divMatch) {
    const { vaoId, eixo, item } = divMatch;
    const recuo = item.recuoFrente ?? 0;
    const exibido = item.modo === 'proporcional' ? Math.round(item.valor * 100) : Math.round(item.valor);
    const setRecuo = (recuoFrente: number): void => {
      executarPeca('Alterar avanço/recuo frontal', (f) => alterarDivisaoItem(f, vaoId, item.id, { recuoFrente }));
    };

    return (
      <div className="fam-grp">
        <div className="fam-gh">{t(eixo === 'z' ? 'famf_rb_prateleira' : 'famf_rb_divisoria')} · {nomeDoVao(vaoId, t)}</div>
        <div className="fam-cx-sub">Avanço / Recuo frontal</div>
        <div className="fam-cx-status">{textoRecuo(recuo)}</div>
        <div className="fam-cx-pills">
          {PILLS_RECUO.map(([val, rot]) => (
            <button key={val} type="button" className={`fam-cx-pill${recuo === val ? ' on' : ''}`} onClick={() => setRecuo(val)}>
              {rot}
            </button>
          ))}
        </div>
        <div className="fam-cx-slider-row">
          <span className="mono">-100</span>
          <input
            aria-label={t('fam_ui_avanco_frontal')}
            type="range"
            min={-100}
            max={200}
            step={5}
            value={Math.min(200, Math.max(-100, recuo))}
            onChange={(e) => setRecuo(Number(e.target.value))}
          />
          <span className="mono">+200</span>
        </div>
        <LinhaNumero id="cx-peca-recuo" rotulo="Avanço(-) / Recuo(+)" valor={recuo} min={-500} max={1000} step={5} onChange={setRecuo} />
        <div className="fam-cx-sub">{t('famf_posicao_no_espaco')}</div>
        <LinhaSelect
          id="cx-peca-modo"
          rotulo="Referência"
          valor={item.modo}
          opcoes={MODOS_DIVISAO}
          onChange={(modo: ModoDivisao) => {
            const valor = modo === 'proporcional' ? 0.5 : 300;
            executarPeca('Alterar modo da divisão', (f) => alterarDivisaoItem(f, vaoId, item.id, { modo, valor }));
          }}
        />
        <LinhaNumero
          id="cx-peca-pos"
          rotulo={item.modo === 'proporcional' ? t('famf_proporcao') : t('famf_distancia_mm')}
          valor={exibido}
          min={1}
          max={item.modo === 'proporcional' ? 99 : undefined}
          step={item.modo === 'proporcional' ? 1 : 5}
          onChange={(bruto) => {
            const valor = item.modo === 'proporcional' ? Math.min(0.99, Math.max(0.01, bruto / 100)) : bruto;
            executarPeca('Alterar posição da divisão', (f) => alterarDivisaoItem(f, vaoId, item.id, { valor }));
          }}
        />
        <div className="fam-cx-acoes-lin">
          <button type="button" className="fam-bt" onClick={() => useFamilia.getState().set({ sel: null, vaoSel: vaoId })}>
            {t('famf_espaco_pai', { nome: nomeDoVao(vaoId, t) })}
          </button>
        </div>
      </div>
    );
  }

  if (peca.id === 'cx_tampo' && cx.tampo) {
    const tampo = cx.tampo;
    return (
      <div className="fam-grp">
        <div className="fam-gh">Tampo</div>
        <LinhaNumero id="cx-peca-tampo-esp" rotulo="Espessura (mm)" valor={tampo.espessura} min={10} step={1}
          onChange={(espessura) => executarPeca('Alterar espessura do tampo', (f) => (f.caixaria?.tampo ? definirTampoCaixaria(f, { ...f.caixaria.tampo, espessura }) : null))} />
        <LinhaNumero id="cx-peca-tampo-av" rotulo="Avanço frente (mm)" valor={tampo.avancoFrente} min={-500} step={5}
          onChange={(avancoFrente) => executarPeca('Alterar avanço do tampo', (f) => (f.caixaria?.tampo ? definirTampoCaixaria(f, { ...f.caixaria.tampo, avancoFrente }) : null))} />
      </div>
    );
  }

  const vaoPreench = peca.grupo ? encontrarVao(cx.raiz, peca.grupo) : null;
  const p = vaoPreench?.vao.preenchimento;
  if (vaoPreench && p && p.tipo !== 'nenhum') {
    return (
      <div className="fam-grp">
        <div className="fam-gh">Caixaria da peça</div>
        <EditorPreenchimentoVao vaoId={vaoPreench.vao.id} p={p} />
      </div>
    );
  }

  const frenteGaveta = frenteDeGavetaDaPeca(cx, peca);
  if (frenteGaveta !== null) {
    const medidas = medidasDaFamilia(familia, res.env);
    const altura = alturaDaGavetaDaFrente(cx, frenteGaveta, medidas);
    const borda = linhaDeCorteDaFrente(cx, frenteGaveta, medidas);
    if (altura !== null && borda !== null) {
      const arredondada = Math.round(altura * 10) / 10;
      return (
        <div className="fam-grp">
          <div className="fam-gh">{t('famf_rb_gavetas')} · {nomeDaParteFachada(cx, frenteGaveta.id, t)}</div>
          <LinhaCampo id={`cx-gaveta-altura-${frenteGaveta.id}`} rotulo={`${t('famf_altura')} (mm)`}>
            {(id, desc) => (
              <CampoNumero
                id={id}
                describedBy={desc}
                decimals={1}
                min={1}
                value={arredondada}
                onCommit={(mm) => {
                  if (Math.abs(mm - arredondada) < 1e-6) return;
                  executarPeca('Alterar altura da gaveta', (f) => definirAlturaDaGaveta(f, frenteGaveta.id, mm, medidas));
                }}
              />
            )}
          </LinhaCampo>
        </div>
      );
    }
  }

  return null;
}
