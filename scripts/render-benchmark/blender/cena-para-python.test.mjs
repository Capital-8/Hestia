// Testes da conversão SceneSnapshot -> montar_cena.py (W23a).
//
// O cubo unitário é montado à mão com valores literais: 8 vértices em ±0,5, 12 triângulos,
// normais por canto, material vermelho (#ff0000 -> [1, 0, 0] linear), gloss 0,5 -> roughness
// 0,5 e metalness 0,25. O teste compara as LINHAS do JSON embutido, não o arquivo inteiro,
// para falhar com uma mensagem curta quando um número muda.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  PISO_RUGOSIDADE,
  corParaLinear,
  gerarScriptPython,
  prepararCena,
  rugosidadeDeGloss,
  serializarDados,
} from './cena-para-python.mjs';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const CUBO_POSICOES = [
  -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5,
  0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5,
];
// normais por canto (posição normalizada, literais aproximados com 6 casas)
const CUBO_NORMAIS = [
  -0.57735, -0.57735, -0.57735, -0.57735, -0.57735, 0.57735, -0.57735, 0.57735, -0.57735, -0.57735, 0.57735, 0.57735,
  0.57735, -0.57735, -0.57735, 0.57735, -0.57735, 0.57735, 0.57735, 0.57735, -0.57735, 0.57735, 0.57735, 0.57735,
];
const CUBO_INDICES = [
  0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1,
  2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3,
];

const SOL_LITERAL = { elevacaoGraus: 90, azimuteProjetoGraus: 0, rotacaoNishitaGraus: 0, intensidade: 1 };
const CAMERA_LITERAL = { posicao: [0, -10, 2], alvo: [0, 0, 1], cima: [0, 0, 1], fovYDeg: 60, near: 0.1, far: 1000 };

function cubo({ transform = IDENTIDADE, cor = '#ff0000', gloss = 0.5, metalness = 0.25, uvs = null, textura = null } = {}) {
  return {
    contract: 'render-scene/1.3',
    projectId: 'p_teste',
    projectName: 'TESTE',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      {
        id: 'cubo',
        kind: 'floor',
        name: 'Cubo unitário',
        materialIds: ['m_vermelho'],
        transform,
        visible: true,
        mesh: {
          hash: 'blake3:cubo',
          vertexCount: 8,
          indexCount: 36,
          positions: CUBO_POSICOES,
          normals: CUBO_NORMAIS,
          ...(uvs ? { uvs } : {}),
          indices: CUBO_INDICES,
          groups: [{ start: 0, count: 36, materialId: 'm_vermelho' }],
        },
      },
    ],
    materials: [
      {
        id: 'm_vermelho',
        name: 'Vermelho',
        color: cor,
        gloss,
        opacity: 1,
        metalness,
        ...(textura ? { textures: [{ slot: 'color', textureId: textura.id }], uvSource: 'mesh' } : {}),
      },
    ],
    textures: textura ? [textura] : [],
    overrides: {},
  };
}

function preparar(snapshot, extras = {}) {
  return prepararCena(snapshot, {
    camera: CAMERA_LITERAL,
    resolucao: { width: 1280, height: 720 },
    sol: SOL_LITERAL,
    baseDir: '.',
    nome: 'TESTE',
    shot: 'S1-frontal',
    ...extras,
  });
}

function linhaJson(texto, chave) {
  const achada = texto.split('\n').find((l) => l.trim().startsWith(`"${chave}":`));
  assert.ok(achada, `linha "${chave}" não encontrada no script`);
  return achada;
}

test('cubo 1 m: 8 vértices, 12 faces e estatísticas literais', () => {
  const { dados, estatisticas, avisos } = preparar(cubo());
  assert.deepEqual(estatisticas, { entidades: 1, objetos: 1, vertices: 8, faces: 12, materiais: 1, texturas: 0 });
  assert.deepEqual(dados.cena, { nome: 'TESTE', shot: 'S1-frontal', projectId: 'p_teste', revisao: 1, contrato: 'render-scene/1.3' });
  assert.equal(avisos.length, 0);
});

test('texto do script: posições, faces e normais literais do cubo', () => {
  const texto = gerarScriptPython(preparar(cubo()).dados);
  assert.equal(
    linhaJson(texto, 'posicoes').trim(),
    '"posicoes": [-0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5],',
  );
  assert.equal(
    linhaJson(texto, 'faces').trim(),
    '"faces": [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]',
  );
  assert.equal(
    linhaJson(texto, 'normais').trim(),
    '"normais": [-0.57735, -0.57735, -0.57735, -0.57735, -0.57735, 0.57735, -0.57735, 0.57735, -0.57735, -0.57735, 0.57735, 0.57735, 0.57735, -0.57735, -0.57735, 0.57735, -0.57735, 0.57735, 0.57735, 0.57735, -0.57735, 0.57735, 0.57735, 0.57735],',
  );
});

test('material: cor sRGB #ff0000 vira [1, 0, 0] linear, gloss 0,5 vira 0,5 e metal 0,25', () => {
  const texto = gerarScriptPython(preparar(cubo()).dados);
  assert.equal(linhaJson(texto, 'cor_linear').trim(), '"cor_linear": [1, 0, 0],');
  assert.equal(linhaJson(texto, 'roughness').trim(), '"roughness": 0.5,');
  assert.equal(linhaJson(texto, 'metalness').trim(), '"metalness": 0.25,');
  assert.deepEqual(corParaLinear('#898989').map((v) => Number(v.toFixed(3))), [0.25, 0.25, 0.25]);
  assert.equal(rugosidadeDeGloss(0), 1);
  assert.equal(rugosidadeDeGloss(1), PISO_RUGOSIDADE);
  assert.equal(rugosidadeDeGloss(0.2), 0.8);
});

test('câmera, sol e resolução literais no topo do JSON', () => {
  const texto = gerarScriptPython(preparar(cubo()).dados);
  assert.equal(linhaJson(texto, 'posicao').trim(), '"posicao": [0, -10, 2],');
  assert.equal(linhaJson(texto, 'alvo').trim(), '"alvo": [0, 0, 1],');
  assert.equal(linhaJson(texto, 'fovYDeg').trim(), '"fovYDeg": 60,');
  assert.equal(linhaJson(texto, 'resolucao').trim(), '"resolucao": [1280, 720]');
  assert.equal(linhaJson(texto, 'elevacaoGraus').trim(), '"elevacaoGraus": 90,');
  assert.equal(linhaJson(texto, 'rotacaoNishitaGraus').trim(), '"rotacaoNishitaGraus": 0,');
  assert.equal(linhaJson(texto, 'intensidade').trim(), '"intensidade": 1,');
});

test('transformação de translação (2,0,0) soma 2 no x dos vértices', () => {
  const transform = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1];
  const texto = gerarScriptPython(preparar(cubo({ transform })).dados);
  assert.equal(
    linhaJson(texto, 'posicoes').trim(),
    '"posicoes": [1.5, -0.5, -0.5, 1.5, -0.5, 0.5, 1.5, 0.5, -0.5, 1.5, 0.5, 0.5, 2.5, -0.5, -0.5, 2.5, -0.5, 0.5, 2.5, 0.5, -0.5, 2.5, 0.5, 0.5],',
  );
});

test('malha compartilhada (só hash) é resolvida pelo original e mantém a transformação', () => {
  const base = cubo();
  const transform = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1];
  base.entities.push({
    ...base.entities[0],
    id: 'cubo_compartilhado',
    transform,
    mesh: { hash: 'blake3:cubo', shared: true },
  });
  const { dados, estatisticas, avisos } = preparar(base);
  assert.equal(estatisticas.entidades, 2);
  assert.equal(estatisticas.objetos, 2);
  assert.equal(estatisticas.faces, 24);
  const segundo = dados.objetos[1];
  assert.equal(segundo.nome, 'cubo_compartilhado__m_vermelho');
  assert.deepEqual(segundo.posicoes.slice(0, 6), [2.5, -0.5, -0.5, 2.5, -0.5, 0.5]);
  assert.deepEqual(segundo.faces, dados.objetos[0].faces);
  assert.ok(avisos.some((a) => a.includes('1 malha(s) compartilhada(s)')));
});

test('textura existente entra com UVs; textura ausente cai para a cor e avisa', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-blender-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const arquivo = path.join(dir, 'tijolo.png');
  writeFileSync(arquivo, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const textura = { id: 't_tijolo', mime: 'image/png', hash: 'blake3:x', uri: 'tijolo.png' };
  const uvs = [0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1];
  const existente = preparar(cubo({ textura, uvs }), { baseDir: dir });
  assert.equal(existente.estatisticas.texturas, 1);
  assert.equal(existente.dados.materiais[0].textura.caminho, arquivo);
  assert.equal(existente.dados.materiais[0].textura.uvSource, 'mesh');

  const ausente = preparar(cubo({ textura, uvs }), { baseDir: path.join(dir, 'nao-existe') });
  assert.equal(ausente.estatisticas.texturas, 0);
  assert.equal(ausente.dados.materiais[0].textura, null);
  assert.ok(ausente.avisos.some((a) => a.includes('textura não encontrada')));
});

test('triângulo degenerado é descartado; sem triângulo válido o preparo falha', () => {
  const base = cubo();
  base.entities[0].mesh.indices = [0, 0, 0, 1, 2, 3];
  base.entities[0].mesh.groups = [{ start: 0, count: 6, materialId: 'm_vermelho' }];
  const { dados, estatisticas } = preparar(base);
  assert.equal(estatisticas.faces, 1);
  assert.deepEqual(dados.objetos[0].faces, [[1, 2, 3]]);

  base.entities[0].mesh.indices = [0, 0, 0];
  base.entities[0].mesh.groups = [{ start: 0, count: 3, materialId: 'm_vermelho' }];
  assert.throws(() => preparar(base), /nenhuma entidade visível/);
});

test('entidade invisível ou sem malha não entra', () => {
  const base = cubo();
  const invisivel = { ...base.entities[0], visible: false };
  base.entities.push(invisivel);
  const { estatisticas } = preparar(base);
  assert.equal(estatisticas.entidades, 1);
  assert.equal(estatisticas.objetos, 1);
});

test('script é determinístico e traz os pontos de integração com o Blender', () => {
  const dados = preparar(cubo()).dados;
  const a = gerarScriptPython(dados);
  const b = gerarScriptPython(dados);
  assert.equal(a, b);
  assert.match(a, /bpy\.ops\.wm\.read_factory_settings\(use_empty=True\)/);
  assert.match(a, /ceu\.sky_type = "NISHITA"/);
  assert.match(a, /ceu\.sun_rotation = math\.radians\(dados\["rotacaoNishitaGraus"\]\)/);
  assert.match(a, /malha\.normals_split_custom_set_from_vertices\(/);
  assert.match(a, /cena\.render\.filepath = saida/);
  assert.match(a, /cena\.view_settings\.view_transform = "Standard"/);
  assert.match(a, /cena\.cycles\.use_adaptive_sampling = False/);
  assert.match(a, /cena\.cycles\.seed = 42/);
});

test('serializarDados mantém arrays compactos e números com até 6 casas', () => {
  const texto = serializarDados({ a: [1, 2.5, 0.0002], b: { c: -0 }, d: [1, 2] });
  assert.equal(texto, '{\n  "a": [1, 2.5, 0.0002],\n  "b": {\n    "c": 0\n  },\n  "d": [1, 2]\n}');
});
