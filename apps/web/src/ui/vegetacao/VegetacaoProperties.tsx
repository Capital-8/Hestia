import { useMemo, type ReactElement } from 'react';
import { plantasDoEspalhamento } from '@hestia/engine';
import { type Espalhamento, type Id, type Planta, type ProjectStore, type Trepadeira } from '@hestia/model';
import { obterEspecieVegetacao } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Secao } from '../kit/index.ts';
import { MiniaturaEspecie } from './MiniaturaEspecie.tsx';
import { nomeDaEspecie } from './nomes.ts';
import './vegetacao.css';

type Chave = 'updatePlanta' | 'updateEspalhamento' | 'updateTrepadeira';

/** Marcada quando todas escondem; mista quando a seleção diverge (ausente conta como marcada). */
export function estadoDaCaixaOcultar(itens: ReadonlyArray<{ ocultaAtras?: boolean }>): { checked: boolean; mixed: boolean } {
  const valores = new Set(itens.map((x) => x.ocultaAtras !== false));
  return { checked: valores.size === 1 && valores.has(true), mixed: valores.size > 1 };
}

/** Caixa "ocultar o que está atrás" (planta, corte e elevação); a seleção mista marca todas. Um passo de desfazer. */
function OcultaAtras({ itens, onChange }: { itens: ReadonlyArray<{ ocultaAtras?: boolean }>; onChange: (v: boolean) => void }): ReactElement {
  const { t } = useT();
  return <Alternar {...estadoDaCaixaOcultar(itens)} onChange={onChange}>{t('veg_prop_ocultar_atras')}</Alternar>;
}

function patchar(store: ProjectStore, tipo: Chave, ids: Id[], patch: object, rotulo: string): void {
  if (ids.length === 0) return;
  store.transaction(rotulo, () => {
    for (const id of ids) store.exec({ type: tipo, id, patch } as never, rotulo);
  });
}

const sementeNova = (): number => Math.floor(Math.random() * 1e9);

/** Rigidez ao vento da espécie (pesoVento do catálogo), em leitura: o catálogo ainda não é editável pelo projeto. */
function RigidezVento({ especieId, misto }: { especieId: string; misto: boolean }): ReactElement {
  const { t, lang } = useT();
  const peso = obterEspecieVegetacao(especieId).pesoVento;
  return (
    <LinhaCampo rotulo={t('veg_wind_rigidity')}>
      <span className="veg-vento-rigidez" title={t('veg_wind_rigidity')}>
        {misto ? '—' : fmtNum(peso, 2, lang)}
      </span>
    </LinhaCampo>
  );
}

/** Propriedades de plantas: espécie, medidas, giro, semente, hospedeiro, marca. Edita todas as selecionadas de uma vez. */
export function PlantaProperties({ plantas }: { plantas: Planta[] }): ReactElement {
  const { t } = useT();
  const first = plantas[0]!;
  const ids = plantas.map((x) => x.id);
  const patch = (v: Partial<Planta>): void => patchar(editor.store, 'updatePlanta', ids, v, t('veg_undo_edit'));
  const misto = (f: (x: Planta) => unknown): boolean => new Set(plantas.map(f)).size > 1;
  return (
    <div className="veg-quadro">
      <Secao titulo={plantas.length > 1 ? `${t('veg_sel_plantas')} (${plantas.length})` : t('veg_sel_planta')}>
        <LinhaCampo rotulo={t('veg_species')}>
          <span className="veg-grupo"><MiniaturaEspecie especieId={first.especieId} tamanho={28} />{misto((x) => x.especieId) ? '—' : nomeDaEspecie(first.especieId)}</span>
        </LinhaCampo>
        <RigidezVento especieId={first.especieId} misto={misto((x) => x.especieId)} />
        <LinhaCampo rotulo={t('veg_height')}><CampoNumero value={first.altura} mixed={misto((x) => x.altura)} onCommit={(v) => patch({ altura: v })} quantity="length" /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_crown')}><CampoNumero value={first.copa} mixed={misto((x) => x.copa)} onCommit={(v) => patch({ copa: v })} quantity="length" /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_prop_giro')}><CampoNumero value={(first.giro * 180) / Math.PI} mixed={misto((x) => x.giro)} onCommit={(v) => patch({ giro: (v * Math.PI) / 180 })} decimals={0} /></LinhaCampo>
        <OcultaAtras itens={plantas} onChange={(v) => patch({ ocultaAtras: v })} />
        <LinhaCampo rotulo={t('veg_prop_semente')}>
          <Botao onClick={() => editor.store.transaction(t('veg_undo_edit'), () => ids.forEach((id) => editor.store.exec({ type: 'updatePlanta', id, patch: { semente: sementeNova() } }, t('veg_undo_edit'))))}>{t('veg_prop_nova_semente')}</Botao>
        </LinhaCampo>
      </Secao>
      <Secao titulo={t('veg_prop_hospedeiro')}>
        <LinhaCampo rotulo={t('veg_prop_hospedeiro')}>
          <Lista
            value={misto((x) => x.hospedeiro) ? '' : first.hospedeiro}
            opcoes={[
              { valor: 'terreno', rotulo: t('veg_host_terreno') },
              { valor: 'laje', rotulo: t('veg_host_laje') },
              { valor: 'vaso', rotulo: t('veg_host_vaso') },
            ]}
            onChange={(v) => patch({ hospedeiro: v as Planta['hospedeiro'], ...(v === 'terreno' ? { hospedeiroId: undefined } : {}) })}
            ajustar
          />
        </LinhaCampo>
        {first.hospedeiro === 'vaso' && <LinhaCampo rotulo={t('veg_prop_vaso_altura')}><CampoNumero value={first.vasoAltura ?? 0.4} onCommit={(v) => patch({ vasoAltura: v })} quantity="length" /></LinhaCampo>}
        <LinhaCampo rotulo={t('veg_prop_cota')}><CampoNumero value={first.cotaBase} mixed={misto((x) => x.cotaBase)} onCommit={(v) => patch({ cotaBase: v })} quantity="length" /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_prop_marca')}><CampoTexto value={first.mark} onCommit={(v) => patch({ mark: v })} /></LinhaCampo>
      </Secao>
    </div>
  );
}

/** Propriedades do espalhamento: a regra (densidade, distância, variação, permissão), a semente e as borrachas. */
export function EspalhamentoProperties({ itens }: { itens: Espalhamento[] }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const first = itens[0]!;
  const ids = itens.map((x) => x.id);
  const patch = (v: Partial<Espalhamento>): void => patchar(editor.store, 'updateEspalhamento', ids, v, t('veg_undo_edit'));
  const total = useMemo(() => itens.reduce((s, e) => s + plantasDoEspalhamento(p, e).length, 0), [p, itens]);
  return (
    <div className="veg-quadro">
      <Secao titulo={itens.length > 1 ? `${t('veg_sel_espalhamento')} (${itens.length})` : t('veg_sel_espalhamento')}>
        <LinhaCampo rotulo={t('veg_prop_qtd')}><span>{total}</span></LinhaCampo>
      </Secao>
      <Secao titulo={t('veg_prop_regra')}>
        <LinhaCampo rotulo={first.forma === 'cerca' ? t('veg_density_hedge') : t('veg_density')}><CampoNumero value={first.densidade} onCommit={(v) => patch({ densidade: Math.max(0.01, v) })} decimals={2} /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_min_dist')}><CampoNumero value={first.distanciaMinima} onCommit={(v) => patch({ distanciaMinima: Math.max(0.02, v) })} quantity="length" /></LinhaCampo>
        {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
        <LinhaCampo rotulo={t('veg_scale_var')}><CampoNumero value={first.variacaoEscala} onCommit={(v) => patch({ variacaoEscala: Math.min(0.6, Math.max(0, v)) })} unit="%" scale={100} decimals={0} /></LinhaCampo>
        <Alternar checked={first.variacaoGiro > 0} onChange={(v) => patch({ variacaoGiro: v ? 1 : 0 })}>{t('veg_rot_var')}</Alternar>
        <Alternar checked={first.permitirSobreConstrucao} onChange={(v) => patch({ permitirSobreConstrucao: v })}>{t('veg_allow_build')}</Alternar>
        <OcultaAtras itens={itens} onChange={(v) => patch({ ocultaAtras: v })} />
        <LinhaCampo rotulo={t('veg_prop_semente')}>
          <Botao onClick={() => patch({ semente: sementeNova() })}>{t('veg_prop_nova_semente')}</Botao>
        </LinhaCampo>
        <LinhaCampo rotulo={t('veg_prop_borrachas')}>
          <span className="veg-grupo">{first.borrachas.length}{first.borrachas.length > 0 && <Botao onClick={() => patch({ borrachas: [] })}>{t('veg_prop_limpar_borrachas')}</Botao>}</span>
        </LinhaCampo>
      </Secao>
      <Secao titulo={t('veg_mix')}>
        {first.mistura.map((m) => (
          <LinhaCampo key={m.especieId} rotulo={nomeDaEspecie(m.especieId)}>
            <span className="veg-grupo"><MiniaturaEspecie especieId={m.especieId} tamanho={24} />
              <CampoNumero value={m.peso} onCommit={(v) => patch({ mistura: first.mistura.map((x) => (x.especieId === m.especieId ? { ...x, peso: Math.max(0.1, v) } : x)) })} decimals={1} />
            </span>
          </LinhaCampo>
        ))}
      </Secao>
    </div>
  );
}

/** Propriedades da trepadeira: espécie, face, cobertura, espessura, altura, faixa da parede e folga ao redor dos vãos. */
export function TrepadeiraProperties({ itens }: { itens: Trepadeira[] }): ReactElement {
  const { t } = useT();
  const first = itens[0]!;
  const ids = itens.map((x) => x.id);
  const patch = (v: Partial<Trepadeira>): void => patchar(editor.store, 'updateTrepadeira', ids, v, t('veg_undo_edit'));
  return (
    <div className="veg-quadro">
      <Secao titulo={t('veg_sel_trepadeira')}>
        <LinhaCampo rotulo={t('veg_species')}><span className="veg-grupo"><MiniaturaEspecie especieId={first.especieId} tamanho={28} />{nomeDaEspecie(first.especieId)}</span></LinhaCampo>
        <RigidezVento especieId={first.especieId} misto={false} />
        <LinhaCampo rotulo={t('veg_face')}>
          <Lista value={first.face} opcoes={[{ valor: 'a', rotulo: t('veg_face_a') }, { valor: 'b', rotulo: t('veg_face_b') }]} onChange={(v) => patch({ face: v as 'a' | 'b' })} ajustar />
        </LinhaCampo>
        {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
        <LinhaCampo rotulo={t('veg_coverage')}><CampoNumero value={first.cobertura} onCommit={(v) => patch({ cobertura: Math.min(1, Math.max(0.05, v)) })} unit="%" scale={100} decimals={0} /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_thickness')}><CampoNumero value={first.espessura} onCommit={(v) => patch({ espessura: v })} quantity="length" /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_climb')}><CampoNumero value={first.altura} onCommit={(v) => patch({ altura: v })} quantity="length" /></LinhaCampo>
        {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
        <LinhaCampo rotulo={t('veg_range_from')}><CampoNumero value={first.de} onCommit={(v) => patch({ de: Math.min(first.ate - 0.01, Math.max(0, v)) })} unit="%" scale={100} decimals={0} /></LinhaCampo>
        {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
        <LinhaCampo rotulo={t('veg_range_to')}><CampoNumero value={first.ate} onCommit={(v) => patch({ ate: Math.max(first.de + 0.01, Math.min(1, v)) })} unit="%" scale={100} decimals={0} /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_opening_gap')}><CampoNumero value={first.folgaAberturas} onCommit={(v) => patch({ folgaAberturas: Math.max(0, v) })} quantity="length" /></LinhaCampo>
        <LinhaCampo rotulo={t('veg_prop_semente')}><Botao onClick={() => patch({ semente: sementeNova() })}>{t('veg_prop_nova_semente')}</Botao></LinhaCampo>
      </Secao>
    </div>
  );
}

