import {
  definirChapaDaPeca,
  definirFitaDaPeca,
  definirFitaPreset,
  definirGiroDaFace,
  definirMapeamentoDaPeca,
  definirMaterialDaFace,
  definirMaterialDaPeca,
  type Familia,
  type FacePeca,
  type Fita,
  type LadoFitaPeca,
  type Peca,
  type PresetFita,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoNumero, Lista, LinhaCampo } from '../kit/index.ts';
import { FamiliaMaterialPicker, SeletorFitaQuatroLados } from './FamiliaMaterialPicker.tsx';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Grupo Fabricação das propriedades da peça (E9): no Básico mostra esferas de material + diagrama dos 4 lados da fita;
 * no Avançado mantém também o veio, o id livre e os selects por lado. A 0.2.9 separa a chapa de produção da aparência
 * e deixa escolher a aparência por face.
 */

type LadoFita = LadoFitaPeca;

const FACES: readonly FacePeca[] = ['frente', 'fundo', 'esq', 'dir', 'base', 'topo'];

type ChaveFace = 'fame_face_frente' | 'fame_face_fundo' | 'fame_face_esq' | 'fame_face_dir' | 'fame_face_base' | 'fame_face_topo';

const CHAVE_DA_FACE: Readonly<Record<FacePeca, ChaveFace>> = {
  frente: 'fame_face_frente',
  fundo: 'fame_face_fundo',
  esq: 'fame_face_esq',
  dir: 'fame_face_dir',
  base: 'fame_face_base',
  topo: 'fame_face_topo',
};

function alterar(pecaId: string, fn: (p: Peca) => void): (f: Familia) => string | null {
  return (f) => {
    const p = f.pecas.find((x) => x.id === pecaId);
    if (p === undefined) return `peça “${pecaId}” não existe`;
    fn(p);
    return null;
  };
}

export function FamiliaFabricacao({ peca }: { peca: Peca }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const catalogo = useFamilia((s) => s.catalogo);
  const nivel = useFamilia((s) => s.nivel);
  const fitaAtiva = useFamilia((s) => s.fitaAtiva);
  const materiaisVisuais = useMateriaisFamilia();
  const materiaisParam = familia.parametros.filter((p) => p.tipo === 'chapa' || p.tipo === 'material');
  const fitas = catalogo.fitas;

  // Os mesmos nomes do diagrama do Básico e das colunas da lista: Frente, Fundo, Direita, Esquerda.
  const lados: ReadonlyArray<{ lado: LadoFita; rotulo: string }> = [
    { lado: 'n', rotulo: t('fame_fita_frente') },
    { lado: 's', rotulo: t('fame_fita_fundo') },
    { lado: 'l', rotulo: t('fame_fita_dir') },
    { lado: 'o', rotulo: t('fame_fita_esq') },
  ];

  const veios: ReadonlyArray<{ valor: '' | 'a' | 'b' | 'livre'; rotulo: string }> = [
    { valor: '', rotulo: '—' },
    { valor: 'a', rotulo: 'A' },
    { valor: 'b', rotulo: 'B' },
    { valor: 'livre', rotulo: t('fame_fab_veio_livre') },
  ];

  const trocarVeio = (valor: string): void => {
    executarPeca(t('fame_fab_veio'), alterar(peca.id, (p) => {
      if (valor === '') delete p.veio;
      else p.veio = valor as 'a' | 'b' | 'livre';
    }));
  };

  const trocarMaterial = (valor: string | undefined): void => {
    executarPeca(t('fame_mat_peca'), (f) => definirMaterialDaPeca(f, peca.id, valor));
  };

  const trocarChapa = (valor: string | undefined): void => {
    executarPeca(t('fame_chapa_peca'), (f) => definirChapaDaPeca(f, peca.id, valor));
  };

  const trocarMaterialDaFace = (face: FacePeca, valor: string | undefined): void => {
    executarPeca(t(CHAVE_DA_FACE[face]), (f) => definirMaterialDaFace(f, peca.id, face, valor));
  };

  const trocarGiroDaFace = (face: FacePeca, texto: string): void => {
    const giro = texto === '90' ? 90 : texto === '180' ? 180 : texto === '270' ? 270 : undefined;
    executarPeca(t('fame_face_giro'), (f) => definirGiroDaFace(f, peca.id, face, giro));
  };

  const trocarFita = (lado: LadoFita, valor: string | undefined): void => {
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaDaPeca(f, peca.id, lado, valor));
  };

  const trocarMapeamento = (patch: { escalaMetros?: number; rotacaoGraus?: number }): void => {
    executarPeca(t('fame_mat_textura'), (f) => {
      const alvo = f.pecas.find((x) => x.id === peca.id);
      if (alvo === undefined) return `peça “${peca.id}” não existe`;
      const atual = { ...(alvo.mapeamento ?? {}) };
      if ('escalaMetros' in patch) {
        if (patch.escalaMetros === undefined) delete atual.escalaMetros;
        else atual.escalaMetros = patch.escalaMetros;
      }
      if ('rotacaoGraus' in patch) {
        if (patch.rotacaoGraus === undefined) delete atual.rotacaoGraus;
        else atual.rotacaoGraus = patch.rotacaoGraus;
      }
      return definirMapeamentoDaPeca(f, peca.id, Object.keys(atual).length > 0 ? atual : undefined);
    });
  };

  const aplicarPreset = (preset: PresetFita): void => {
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaPreset(f, peca.id, preset, fitaAtiva));
  };

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('fame_fab_titulo')}</div>
      <FamiliaMaterialPicker
        materiais={materiaisVisuais.lista}
        atual={peca.material}
        rotulo={t('fame_mat_peca')}
        permitirPadrao={peca.id.startsWith('cx_')}
        aoEscolher={trocarMaterial}
      />
      <div className="fam-gh">{t('fame_mat_textura')}</div>
      <LinhaCampo rotulo={t('fame_mat_escala')}>
        {(id, descritoPor) => (
          <CampoNumero
            id={id}
            describedBy={descritoPor}
            value={peca.mapeamento?.escalaMetros ?? null}
            decimals={2}
            suffix="m"
            min={0.01}
            max={1000}
            placeholder={t('fame_mat_padrao')}
            onCommit={(v) => trocarMapeamento({ escalaMetros: v })}
            onClear={() => trocarMapeamento({ escalaMetros: undefined })}
          />
        )}
      </LinhaCampo>
      <LinhaCampo rotulo={t('fame_mat_rotacao')}>
        {(id) => (
          <Lista
            id={id}
            ariaLabel={t('fame_mat_rotacao')}
            value={String(peca.mapeamento?.rotacaoGraus ?? 0)}
            opcoes={[
              { valor: '0', rotulo: t('fame_mat_rot_h') },
              { valor: '90', rotulo: t('fame_mat_rot_v') },
              { valor: '180', rotulo: '180°' },
              { valor: '270', rotulo: '270°' },
            ]}
            onChange={(v) => trocarMapeamento({ rotacaoGraus: Number(v) === 0 ? undefined : Number(v) })}
          />
        )}
      </LinhaCampo>
      <div className="fam-gh">{t('fame_mat_face')}</div>
      {FACES.map((face) => (
        <div className="fam-row" key={face}>
          <label htmlFor={`fab-${peca.id}-face-${face}`}>{t(CHAVE_DA_FACE[face])}</label>
          <div className="fam-cx-acoes-lin">
            <Lista
              id={`fab-${peca.id}-face-${face}`}
              value={peca.faces?.[face]?.material ?? ''}
              opcoes={[
                { valor: '', rotulo: t('fame_face_herda') },
                ...materiaisVisuais.lista.slice(0, 60).map((m) => ({ valor: m.id, rotulo: m.name })),
              ]}
              onChange={(v) => trocarMaterialDaFace(face, v === '' ? undefined : v)}
            />
            <Lista
              id={`fab-${peca.id}-giro-${face}`}
              value={String(peca.faces?.[face]?.giro ?? 0)}
              opcoes={[
                { valor: '0', rotulo: t('fame_face_giro_0') },
                { valor: '90', rotulo: '90°' },
                { valor: '180', rotulo: '180°' },
                { valor: '270', rotulo: '270°' },
              ]}
              onChange={(v) => trocarGiroDaFace(face, v)}
            />
          </div>
        </div>
      ))}
      {nivel === 'avancado' && (
        <LinhaCampo rotulo={t('fame_chapa_peca')}>
          {(id) => (
            <Lista
              id={id}
              value={peca.chapa ?? ''}
              opcoes={[
                { valor: '', rotulo: t('fame_chapa_herda') },
                ...materiaisParam.filter((m) => m.tipo === 'chapa').map((m) => ({ valor: m.id, rotulo: m.nome })),
                ...catalogo.chapas.map((c) => ({ valor: c.id, rotulo: c.nome })),
              ]}
              onChange={(v) => trocarChapa(v === '' ? undefined : v)}
            />
          )}
        </LinhaCampo>
      )}
      <SeletorFitaQuatroLados
        fita={peca.fita}
        fitaAtiva={fitaAtiva}
        aoAlternarLado={trocarFita}
        aoAplicarPreset={aplicarPreset}
        aoLimparTodas={() => executarPeca(t('fame_fita_limpar'), (f) => definirFitaPreset(f, peca.id, 'quatro_lados', undefined))}
      />
      {nivel === 'avancado' && (
        <>
          <LinhaCampo rotulo={t('fame_fab_veio')}>
            {(id) => <Lista id={id} value={peca.veio ?? ''} opcoes={veios.map((v) => ({ valor: v.valor, rotulo: v.rotulo }))} onChange={(v) => trocarVeio(v)} />}
          </LinhaCampo>
          <div className="fam-row"><label htmlFor={`fab-${peca.id}-material`}>{t('fame_ferr_material')}</label>
            <input
              id={`fab-${peca.id}-material`}
              className="fam-f mono"
              value={peca.material ?? ''}
              placeholder={t('fame_fab_id_hint')}
              onChange={(e) => trocarMaterial(e.target.value)}
            />
          </div>
          {materiaisParam.length > 0 && (
            <LinhaCampo rotulo={t('fame_fab_param')}>
              {(id) => (
                <Lista
                  id={id}
                  value={materiaisParam.some((m) => m.id === peca.material) ? (peca.material ?? '') : ''}
                  opcoes={[{ valor: '', rotulo: '—' }, ...materiaisParam.map((m) => ({ valor: m.id, rotulo: m.nome }))]}
                  onChange={(v) => trocarMaterial(v)}
                />
              )}
            </LinhaCampo>
          )}
          <div className="fam-fita">
            {lados.map(({ lado, rotulo }) => (
              <SeletorFita
                key={lado}
                pecaId={peca.id}
                lado={lado}
                rotulo={rotulo}
                valor={peca.fita?.[lado] ?? ''}
                fitas={fitas}
                semFitaRotulo={t('fame_fita_limpar')}
                aoTrocar={(ld, v) => trocarFita(ld, v === '' ? undefined : v)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

interface PropsSeletorFita {
  pecaId: string;
  lado: LadoFita;
  rotulo: string;
  valor: string;
  fitas: readonly Fita[];
  semFitaRotulo: string;
  aoTrocar: (lado: LadoFita, valor: string) => void;
}

function SeletorFita({ pecaId, lado, rotulo, valor, fitas, semFitaRotulo, aoTrocar }: PropsSeletorFita): ReactElement {
  const atual = valor === 'nenhuma' ? '' : valor;
  const foraDoCatalogo = atual !== '' && !fitas.some((f) => f.id === atual);
  const id = `fab-${pecaId}-fita-${lado}`;
  return (
    <div className="fam-fita-lado">
      <label htmlFor={id}>{rotulo}</label>
      <Lista
        id={id}
        value={atual}
        opcoes={[
          { valor: '', rotulo: semFitaRotulo },
          ...(foraDoCatalogo ? [{ valor: atual, rotulo: atual }] : []),
          ...fitas.map((f) => ({ valor: f.id, rotulo: f.nome })),
        ]}
        onChange={(v) => aoTrocar(lado, v)}
      />
    </div>
  );
}
