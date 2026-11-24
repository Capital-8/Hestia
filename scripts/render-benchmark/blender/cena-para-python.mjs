// W23a — converte um SceneSnapshot no script `montar_cena.py` do Blender 4.5.
//
// A cena é montada com os MESMOS dados do snapshot (já em coordenadas de mundo):
//  - metros, Z para cima (X leste, Y norte, Z cima);
//  - uma malha por (entidade, grupo de material), com `positions`, `indices` e `normals` do
//    snapshot preservados (normais de vértice viram "custom split normals");
//  - material Principled: cor sRGB do contrato decodificada pela EOTF exata para linear,
//    `roughness = max(1 − gloss, 2e-4)` (a mesma regra do render, `material.rs`), `metalness`
//    direto e `opacity` no Alpha;
//  - textura de cor só entra se o arquivo existir; senão fica a cor do material;
//  - câmera (posição, alvo, up, FOV vertical, resolução) e sol (elevação/azimute -> rotação do
//    Nishita) vêm do orquestrador.
//
// O texto é determinístico: ordem de entrada do snapshot, números com até 6 casas, nada de
// data/hora/aleatoriedade. O JSON embutido é gerado por um escritor próprio (arrays compactos)
// para o teste conseguir comparar linhas literais sem um arquivo de dados separado.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { hexParaRgb8 } from '../cena-para-obj.mjs';
import { ErroDeUso, formatarNumero, sanitizarNome } from '../comum.mjs';
import { srgbToLinear } from '../../render-compare/metrics.mjs';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const COR_PADRAO = '#cccccc';
const GLOSS_PADRAO = 0.5;
/** Piso de rugosidade do render (`render-raster/src/material.rs`, `ROUGHNESS_FLOOR`). */
export const PISO_RUGOSIDADE = 2e-4;

// ---------------------------------------------------------------------------
// Geometria, cor e material
// ---------------------------------------------------------------------------

function multiplicarPonto(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** Normal pelo inverso-transposto da 3×3 (cofatores/determinante), normalizada. */
function transformarNormal(m, x, y, z) {
  const a00 = m[0];
  const a10 = m[1];
  const a20 = m[2];
  const a01 = m[4];
  const a11 = m[5];
  const a21 = m[6];
  const a02 = m[8];
  const a12 = m[9];
  const a22 = m[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const c10 = -(a01 * a22 - a02 * a21);
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c20 = a01 * a12 - a02 * a11;
  const c21 = -(a00 * a12 - a02 * a10);
  const c22 = a00 * a11 - a01 * a10;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  let nx;
  let ny;
  let nz;
  if (Math.abs(det) > 1e-12) {
    nx = (c00 * x + c01 * y + c02 * z) / det;
    ny = (c10 * x + c11 * y + c12 * z) / det;
    nz = (c20 * x + c21 * y + c22 * z) / det;
  } else {
    nx = a00 * x + a01 * y + a02 * z;
    ny = a10 * x + a11 * y + a12 * z;
    nz = a20 * x + a21 * y + a22 * z;
  }
  const comprimento = Math.hypot(nx, ny, nz);
  if (comprimento < 1e-12) return [0, 0, 1];
  return [nx / comprimento, ny / comprimento, nz / comprimento];
}

/** `#rrggbb` sRGB -> [r, g, b] linear-sRGB (EOTF exata, nunca `pow(2.2)`). */
export function corParaLinear(hex) {
  return hexParaRgb8(hex).map((v8) => srgbToLinear(v8));
}

/** `gloss` do Hestia -> rugosidade glTF do render (`1 − gloss`, com piso). */
export function rugosidadeDeGloss(gloss) {
  const g = Number.isFinite(gloss) ? Math.min(1, Math.max(0, gloss)) : GLOSS_PADRAO;
  return Math.max(1 - g, PISO_RUGOSIDADE);
}

function gruposDaMalha(malha, entidade) {
  if (Array.isArray(malha.groups) && malha.groups.length > 0) return malha.groups;
  const indice = malha.indices?.length ?? 0;
  if (indice === 0) return [];
  return [{ start: 0, count: indice, materialId: entidade.materialIds?.[0] ?? null }];
}

// ---------------------------------------------------------------------------
// JSON determinístico (arrays compactos, objetos multilinha)
// ---------------------------------------------------------------------------

function escreverJson(valor, indent = '') {
  if (typeof valor === 'number') return formatarNumero(valor, 6);
  if (typeof valor === 'string' || typeof valor === 'boolean' || valor === null) return JSON.stringify(valor);
  if (Array.isArray(valor)) {
    const itens = valor.map((item) => escreverJson(item, indent));
    if (valor.some((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      return `[\n${itens.map((item) => `${indent}  ${item}`).join(',\n')}\n${indent}]`;
    }
    return `[${itens.join(', ')}]`;
  }
  if (valor && typeof valor === 'object') {
    const chaves = Object.keys(valor);
    if (chaves.length === 0) return '{}';
    const linhas = chaves.map((chave) => `${indent}  ${JSON.stringify(chave)}: ${escreverJson(valor[chave], `${indent}  `)}`);
    return `{\n${linhas.join(',\n')}\n${indent}}`;
  }
  throw new ErroDeUso(`valor não serializável: ${typeof valor}`);
}

/** Serializa os dados embutidos no `montar_cena.py` (quebras `\n`, sem data/hora). */
export function serializarDados(dados) {
  return escreverJson(dados);
}

// ---------------------------------------------------------------------------
// Preparação pura (sem disco, exceto a checagem de existência da textura)
// ---------------------------------------------------------------------------

function texturaDeCor(material) {
  return (material?.textures ?? []).find((t) => t?.slot === 'color') ?? null;
}

/**
 * Monta os dados da cena do Blender a partir do snapshot.
 *
 * `camera`: `{ posicao, alvo, cima, fovYDeg, near, far }` (metros, arrays de 3).
 * `resolucao`: `{ width, height }`. `sol`: saída de `calcularSol` (sol.mjs).
 * `baseDir` resolve os `uri` relativos das texturas; `nome` rotula a cena.
 */
export function prepararCena(snapshot, { camera, resolucao, sol, baseDir = '.', nome = 'cena', shot = null } = {}) {
  if (!snapshot || !Array.isArray(snapshot.entities)) throw new ErroDeUso('prepararCena: snapshot sem entities');
  if (!camera) throw new ErroDeUso('prepararCena: falta a câmera');
  if (!resolucao || !Number.isInteger(resolucao.width) || !Number.isInteger(resolucao.height)) {
    throw new ErroDeUso('prepararCena: resolução inválida');
  }
  if (!sol) throw new ErroDeUso('prepararCena: falta o sol');

  const avisos = [];
  const materiaisPorId = new Map();
  for (const material of snapshot.materials ?? []) {
    if (material && typeof material.id === 'string') materiaisPorId.set(material.id, material);
  }
  const texturasPorId = new Map();
  for (const textura of snapshot.textures ?? []) {
    if (textura && typeof textura.id === 'string') texturasPorId.set(textura.id, textura);
  }

  const nomesDeMaterial = new Map();
  const nomesUsados = new Set();
  const materiais = [];
  let texturasUsadas = 0;

  const materialDaChave = (chave) => {
    const existente = nomesDeMaterial.get(chave);
    if (existente) return existente;
    let nome = sanitizarNome(chave ?? 'sem_material', 'sem_material');
    const base = nome;
    let n = 2;
    while (nomesUsados.has(nome)) nome = `${base}_${n++}`;
    nomesUsados.add(nome);
    nomesDeMaterial.set(chave, nome);

    const material = chave === null ? null : materiaisPorId.get(chave) ?? null;
    if (chave !== null && material === null) {
      avisos.push(`material "${chave}" não está em snapshot.materials; usando cor ${COR_PADRAO}`);
    }
    let corLinear;
    try {
      corLinear = corParaLinear(material?.color ?? COR_PADRAO);
    } catch (err) {
      avisos.push(`material "${chave}": ${err.message}; usando cor ${COR_PADRAO}`);
      corLinear = corParaLinear(COR_PADRAO);
    }
    const gloss = Number.isFinite(material?.gloss) ? material.gloss : GLOSS_PADRAO;
    const metalness = Number.isFinite(material?.metalness) ? Math.min(1, Math.max(0, material.metalness)) : 0;
    const opacity = Number.isFinite(material?.opacity) ? Math.min(1, Math.max(0, material.opacity)) : 1;

    let textura = null;
    const referencia = texturaDeCor(material);
    if (referencia) {
      const registro = texturasPorId.get(referencia.textureId);
      if (!registro || typeof registro.uri !== 'string') {
        avisos.push(`material "${chave}": textura "${referencia.textureId}" ausente de snapshot.textures; usando cor`);
      } else {
        const caminho = path.isAbsolute(registro.uri) ? registro.uri : path.resolve(baseDir, registro.uri);
        if (!existsSync(caminho)) {
          avisos.push(`material "${chave}": textura não encontrada em ${caminho}; usando cor`);
        } else {
          const mapeamento = material.textureMapping ?? {};
          textura = {
            caminho,
            uvSource: material.uvSource === 'mesh' ? 'mesh' : 'world',
            scaleMeters: Number.isFinite(mapeamento.scaleMeters) && mapeamento.scaleMeters > 0 ? mapeamento.scaleMeters : 1,
            rotationDeg: Number.isFinite(mapeamento.rotationDeg) ? mapeamento.rotationDeg : 0,
            offsetMeters: Array.isArray(mapeamento.offsetMeters) && mapeamento.offsetMeters.length === 2
              ? [mapeamento.offsetMeters[0], mapeamento.offsetMeters[1]]
              : [0, 0],
            repetir: mapeamento.repeat !== false,
          };
          texturasUsadas++;
        }
      }
    }

    materiais.push({
      nome,
      cor_linear: corLinear,
      roughness: rugosidadeDeGloss(gloss),
      metalness,
      opacity,
      textura,
    });
    return nome;
  };

  // `mesh.shared` só carrega o hash: a geometria veio completa em outra entidade da mesma
  // mensagem (CONTRATO-CENA §3.3). Resolvemos pelo hash antes de montar os objetos.
  const malhasPorHash = new Map();
  for (const entidade of snapshot.entities ?? []) {
    const m = entidade?.mesh;
    if (m && typeof m.hash === 'string' && Array.isArray(m.positions) && m.positions.length > 0 && !malhasPorHash.has(m.hash)) {
      malhasPorHash.set(m.hash, m);
    }
  }

  const objetos = [];
  const nomesDeObjeto = new Set();
  const avisouSemNormal = new Set();
  let compartilhadas = 0;
  let entidades = 0;
  let vertices = 0;
  let facesTotais = 0;

  for (const entidade of snapshot.entities ?? []) {
    if (!entidade || entidade.visible === false) continue;
    let malha = entidade.mesh;
    if (malha && (!Array.isArray(malha.positions) || malha.positions.length === 0)) {
      const original = typeof malha.hash === 'string' ? malhasPorHash.get(malha.hash) : undefined;
      if (!original) {
        avisos.push(`entidade "${entidade.id}": malha compartilhada sem original (hash ${malha.hash ?? '?'}); ignorada`);
        continue;
      }
      malha = original;
      compartilhadas++;
    }
    if (!malha || !Array.isArray(malha.positions) || malha.positions.length === 0) continue;
    if (!Array.isArray(malha.indices) || malha.indices.length === 0) continue;
    if (malha.positions.length % 3 !== 0) {
      throw new ErroDeUso(`entidade "${entidade.id}": positions com comprimento ${malha.positions.length} (esperava múltiplo de 3)`);
    }
    const transform = Array.isArray(entidade.transform) && entidade.transform.length === 16 ? entidade.transform : IDENTIDADE;
    const totalVertices = malha.positions.length / 3;
    const posicoes = [];
    for (let i = 0; i < totalVertices; i++) {
      const [x, y, z] = multiplicarPonto(transform, malha.positions[i * 3], malha.positions[i * 3 + 1], malha.positions[i * 3 + 2]);
      posicoes.push(x, y, z);
    }
    let normais = null;
    if (Array.isArray(malha.normals) && malha.normals.length >= totalVertices * 3) {
      normais = [];
      for (let i = 0; i < totalVertices; i++) {
        const [x, y, z] = transformarNormal(transform, malha.normals[i * 3], malha.normals[i * 3 + 1], malha.normals[i * 3 + 2]);
        normais.push(x, y, z);
      }
    } else if (malha.normals && malha.normals.length > 0) {
      avisos.push(`entidade "${entidade.id}": normais incompletas (${malha.normals.length} para ${totalVertices} vértices); sombreamento por face`);
    } else if (!avisouSemNormal.has(entidade.id)) {
      avisouSemNormal.add(entidade.id);
      avisos.push(`entidade "${entidade.id}": sem normais; sombreamento por face`);
    }
    const uvs = Array.isArray(malha.uvs) && malha.uvs.length >= totalVertices * 2 ? malha.uvs.slice(0, totalVertices * 2) : null;

    const baseObjeto = sanitizarNome(entidade.id ?? entidade.name ?? 'entidade', 'entidade');
    for (const grupo of gruposDaMalha(malha, entidade)) {
      const inicio = grupo.start ?? 0;
      const quantidade = grupo.count ?? 0;
      if (inicio < 0 || quantidade < 0 || inicio + quantidade > malha.indices.length) {
        throw new ErroDeUso(`entidade "${entidade.id}": grupo fora dos índices (${inicio}+${quantidade} > ${malha.indices.length})`);
      }
      if (quantidade === 0) continue;
      if (quantidade % 3 !== 0) avisos.push(`entidade "${entidade.id}": grupo com ${quantidade} índices (não múltiplo de 3); sobra ignorada`);
      const faces = [];
      for (let k = 0; k + 2 < quantidade; k += 3) {
        const a = malha.indices[inicio + k];
        const b = malha.indices[inicio + k + 1];
        const c = malha.indices[inicio + k + 2];
        for (const indice of [a, b, c]) {
          if (!Number.isInteger(indice) || indice < 0 || indice >= totalVertices) {
            throw new ErroDeUso(`entidade "${entidade.id}": índice ${indice} fora da malha (${totalVertices} vértices)`);
          }
        }
        if (a === b || b === c || a === c) continue;
        faces.push([a, b, c]);
      }
      if (faces.length === 0) continue;
      const chaveMaterial = typeof grupo.materialId === 'string' ? grupo.materialId : null;
      const material = materialDaChave(chaveMaterial);
      let nomeObjeto = sanitizarNome(`${baseObjeto}__${material}`, 'objeto');
      const base = nomeObjeto;
      let n = 2;
      while (nomesDeObjeto.has(nomeObjeto)) nomeObjeto = `${base}_${n++}`;
      nomesDeObjeto.add(nomeObjeto);
      objetos.push({
        nome: nomeObjeto,
        material,
        posicoes,
        normais,
        uvs,
        faces,
      });
      facesTotais += faces.length;
    }
    entidades++;
    vertices += totalVertices;
  }

  if (objetos.length === 0) throw new ErroDeUso('prepararCena: nenhuma entidade visível com triângulos');
  if (compartilhadas > 0) {
    avisos.push(`${compartilhadas} malha(s) compartilhada(s) resolvida(s) pelo hash`);
  }

  const dados = {
    t: 'render.benchmark.blender.cena',
    version: 1,
    cena: {
      nome,
      shot: shot ?? null,
      projectId: snapshot.projectId ?? null,
      revisao: snapshot.revision ?? null,
      contrato: snapshot.contract ?? null,
    },
    camera: {
      posicao: camera.posicao,
      alvo: camera.alvo,
      cima: camera.cima ?? [0, 0, 1],
      fovYDeg: camera.fovYDeg,
      near: camera.near,
      far: camera.far,
      resolucao: [resolucao.width, resolucao.height],
    },
    sol: {
      elevacaoGraus: sol.elevacaoGraus,
      azimuteGraus: sol.azimuteProjetoGraus,
      rotacaoNishitaGraus: sol.rotacaoNishitaGraus,
      intensidade: sol.intensidade,
      tamanhoAngularGraus: 0.545,
      altitudeM: 0,
    },
    materiais,
    objetos,
  };

  return {
    dados,
    avisos,
    estatisticas: {
      entidades,
      objetos: objetos.length,
      vertices,
      faces: facesTotais,
      materiais: materiais.length,
      texturas: texturasUsadas,
    },
  };
}

// ---------------------------------------------------------------------------
// Script Python
// ---------------------------------------------------------------------------

const CORPO_PYTHON = String.raw`

def aviso(mensagem):
    print("AVISO_BENCH: " + mensagem)


def criar_materiais():
    criados = {}
    for dados in DADOS["materiais"]:
        material = bpy.data.materials.new(dados["nome"])
        material.use_nodes = True
        nos = material.node_tree.nodes
        bsdf = nos.get("Principled BSDF")
        if bsdf is None:
            for no in nos:
                if no.type == "BSDF_PRINCIPLED":
                    bsdf = no
                    break
        if bsdf is None:
            raise RuntimeError("nó Principled BSDF não encontrado")
        cor = dados["cor_linear"]
        bsdf.inputs["Base Color"].default_value = (cor[0], cor[1], cor[2], 1.0)
        bsdf.inputs["Roughness"].default_value = dados["roughness"]
        bsdf.inputs["Metallic"].default_value = dados["metalness"]
        bsdf.inputs["Alpha"].default_value = dados["opacity"]
        if dados["opacity"] < 1.0:
            if hasattr(material, "surface_render_method"):
                material.surface_render_method = "BLENDED"
            elif hasattr(material, "blend_method"):
                material.blend_method = "BLEND"
        textura = dados.get("textura")
        if textura:
            caminho = textura["caminho"]
            if not os.path.isfile(caminho):
                aviso("textura ausente no render: " + caminho)
            else:
                imagem = bpy.data.images.load(caminho, check_existing=True)
                no_textura = nos.new("ShaderNodeTexImage")
                no_textura.image = imagem
                no_textura.extension = "REPEAT" if textura.get("repetir", True) else "EXTEND"
                if textura.get("uvSource") == "mesh":
                    uv = nos.new("ShaderNodeUVMap")
                    uv.uv_map = "UVMap"
                    material.node_tree.links.new(uv.outputs["UV"], no_textura.inputs["Vector"])
                else:
                    escala = float(textura.get("scaleMeters") or 1.0)
                    if escala <= 0.0:
                        escala = 1.0
                    mapa = nos.new("ShaderNodeMapping")
                    mapa.inputs["Scale"].default_value = (1.0 / escala, 1.0 / escala, 1.0)
                    mapa.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(float(textura.get("rotationDeg") or 0.0)))
                    desloc = textura.get("offsetMeters") or [0.0, 0.0]
                    mapa.inputs["Location"].default_value = (float(desloc[0]) / escala, float(desloc[1]) / escala, 0.0)
                    coordenadas = nos.new("ShaderNodeTexCoord")
                    material.node_tree.links.new(coordenadas.outputs["Object"], mapa.inputs["Vector"])
                    material.node_tree.links.new(mapa.outputs["Vector"], no_textura.inputs["Vector"])
                material.node_tree.links.new(no_textura.outputs["Color"], bsdf.inputs["Base Color"])
        criados[dados["nome"]] = material
    return criados


def criar_objetos(materiais):
    for dados in DADOS["objetos"]:
        malha = bpy.data.meshes.new(dados["nome"])
        p = dados["posicoes"]
        vertices = [(p[i], p[i + 1], p[i + 2]) for i in range(0, len(p), 3)]
        malha.from_pydata(vertices, [], [tuple(face) for face in dados["faces"]])
        malha.validate(verbose=False)
        normais = dados.get("normais")
        if normais:
            malha.shade_smooth()
            try:
                malha.normals_split_custom_set_from_vertices(
                    [(normais[i], normais[i + 1], normais[i + 2]) for i in range(0, len(normais), 3)]
                )
            except Exception as erro:  # noqa: BLE001 - o Blender muda essa API entre versões
                aviso("normais customizadas falharam em '" + dados["nome"] + "': " + str(erro))
        uvs = dados.get("uvs")
        if uvs:
            camada = malha.uv_layers.new(name="UVMap")
            for poligono in malha.polygons:
                for indice_loop in poligono.loop_indices:
                    vertice = malha.loops[indice_loop].vertex_index
                    # contrato do Hestia: V para baixo a partir do topo; Blender: V para cima.
                    camada.data[indice_loop].uv = (uvs[vertice * 2], 1.0 - uvs[vertice * 2 + 1])
        objeto = bpy.data.objects.new(dados["nome"], malha)
        objeto.data.materials.append(materiais[dados["material"]])
        bpy.context.scene.collection.objects.link(objeto)


def configurar_camera():
    dados = DADOS["camera"]
    camera = bpy.data.cameras.new("Camera")
    camera.sensor_fit = "VERTICAL"
    camera.angle_y = math.radians(dados["fovYDeg"])
    camera.clip_start = dados["near"]
    camera.clip_end = dados["far"]
    objeto = bpy.data.objects.new("Camera", camera)
    bpy.context.scene.collection.objects.link(objeto)
    posicao = Vector(dados["posicao"])
    alvo = Vector(dados["alvo"])
    cima = Vector(dados["cima"]).normalized()
    frente = (alvo - posicao).normalized()
    direita = frente.cross(cima)
    if direita.length < 1e-8:
        direita = Vector((1.0, 0.0, 0.0))
    direita.normalize()
    cima_verdadeiro = direita.cross(frente)
    objeto.matrix_world = Matrix(
        (
            (direita.x, cima_verdadeiro.x, -frente.x, posicao.x),
            (direita.y, cima_verdadeiro.y, -frente.y, posicao.y),
            (direita.z, cima_verdadeiro.z, -frente.z, posicao.z),
            (0.0, 0.0, 0.0, 1.0),
        )
    )
    bpy.context.scene.camera = objeto


def configurar_ceu():
    dados = DADOS["sol"]
    mundo = bpy.data.worlds.new("Ceu-Nishita")
    mundo.use_nodes = True
    bpy.context.scene.world = mundo
    nos = mundo.node_tree.nodes
    nos.clear()
    ceu = nos.new("ShaderNodeTexSky")
    ceu.sky_type = "NISHITA"
    ceu.sun_disc = True
    ceu.sun_elevation = math.radians(dados["elevacaoGraus"])
    ceu.sun_rotation = math.radians(dados["rotacaoNishitaGraus"])
    ceu.sun_size = math.radians(dados["tamanhoAngularGraus"])
    ceu.sun_intensity = dados["intensidade"]
    ceu.altitude = dados["altitudeM"]
    fundo = nos.new("ShaderNodeBackground")
    fundo.inputs["Strength"].default_value = 1.0
    saida = nos.new("ShaderNodeOutputWorld")
    mundo.node_tree.links.new(ceu.outputs[0], fundo.inputs[0])
    mundo.node_tree.links.new(fundo.outputs[0], saida.inputs[0])


def configurar_render(engine, amostras, denoise, ev, saida):
    cena = bpy.context.scene
    resolucao = DADOS["camera"]["resolucao"]
    cena.render.resolution_x = resolucao[0]
    cena.render.resolution_y = resolucao[1]
    cena.render.resolution_percentage = 100
    cena.render.image_settings.file_format = "PNG"
    cena.render.image_settings.color_mode = "RGB"
    cena.render.image_settings.color_depth = "8"
    cena.render.image_settings.compression = 15
    cena.render.film_transparent = False
    cena.render.use_compositing = False
    cena.render.use_sequencer = False
    cena.render.use_file_extension = False
    # Sem curva de tom do Blender: o único ajuste é a exposição, igualada depois por um fator.
    cena.view_settings.view_transform = "Standard"
    cena.view_settings.look = "None"
    cena.view_settings.exposure = ev
    cena.view_settings.gamma = 1.0
    if engine == "cycles":
        cena.render.engine = "CYCLES"
        cena.cycles.device = "CPU"
        cena.cycles.samples = amostras
        cena.cycles.use_adaptive_sampling = False
        cena.cycles.seed = 42
        cena.cycles.use_animated_seed = False
        cena.cycles.use_denoising = bool(denoise)
        if denoise:
            try:
                cena.cycles.denoiser = "OPENIMAGEDENOISE"
            except Exception as erro:  # noqa: BLE001 - build sem OIDN
                aviso("OpenImageDenoise indisponível, denoise desligado: " + str(erro))
                cena.cycles.use_denoising = False
    else:
        # O enum de engine é dinâmico: em vez de introspeccionar, tenta os dois nomes do EEVEE.
        erro_engine = None
        for identificador in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
            try:
                cena.render.engine = identificador
                erro_engine = None
                break
            except Exception as erro:  # noqa: BLE001 - engine ausente neste build
                erro_engine = erro
        if erro_engine is not None:
            raise RuntimeError("EEVEE indisponível nesta instalação do Blender: " + str(erro_engine))
        if hasattr(cena, "eevee"):
            if hasattr(cena.eevee, "taa_render_samples"):
                cena.eevee.taa_render_samples = amostras
            if hasattr(cena.eevee, "use_raytracing"):
                cena.eevee.use_raytracing = True
    cena.render.filepath = saida


def principal():
    argumentos = argumentos_cli()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    criar_objetos(criar_materiais())
    configurar_camera()
    configurar_ceu()
    configurar_render(argumentos.engine, argumentos.samples, int(argumentos.denoise) != 0, argumentos.ev, argumentos.out)
    cena = bpy.context.scene
    inicio = time.perf_counter()
    bpy.ops.render.render(write_still=True)
    milissegundos = (time.perf_counter() - inicio) * 1000.0
    if not os.path.isfile(argumentos.out):
        raise RuntimeError("o Blender não gravou o PNG em " + argumentos.out)
    resumo = {
        "engine": argumentos.engine,
        "samples": argumentos.samples,
        "denoise": int(argumentos.denoise) != 0,
        "width": cena.render.resolution_x,
        "height": cena.render.resolution_y,
        "out": argumentos.out,
        "renderMs": round(milissegundos, 3),
    }
    print("HESTIA_BENCH " + json.dumps(resumo, sort_keys=True))
    print(
        "TEMPO_RENDER_S %s %.3f amostras=%d %dx%d"
        % (argumentos.engine, milissegundos / 1000.0, argumentos.samples, resumo["width"], resumo["height"])
    )


if __name__ == "__main__":
    principal()
`;

function codigoPython(dados) {
  const json = serializarDados(dados);
  return `# Gerado por scripts/render-benchmark/blender/cena-para-python.mjs — NÃO edite à mão.
# Bancada W23a: monta no Blender 4.5 a cena do SceneSnapshot, a câmera do shot e o sol do
# atmosphere com céu Nishita. Metros, Z para cima (X leste, Y norte, Z cima).
# Uso: blender --background --factory-startup --python montar_cena.py -- \\
#        --engine cycles --samples 64 --denoise 1 --ev -4 --out /caminho/shot.png
import bpy
import json
import math
import os
import sys
import time
from mathutils import Matrix, Vector

DADOS = json.loads(r"""${json}""")
${CORPO_PYTHON}`;
}

function argumentosCliPython() {
  return String.raw`
def argumentos_cli():
    import argparse

    parser = argparse.ArgumentParser(description="Monta e renderiza a cena do Hestia no Blender (W23a)")
    parser.add_argument("--engine", choices=["cycles", "eevee"], required=True)
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--denoise", type=int, default=1)
    parser.add_argument("--ev", type=float, default=0.0)
    parser.add_argument("--out", required=True)
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1 :]
    else:
        argv = []
    return parser.parse_args(argv)
`;
}

/**
 * Texto completo do `montar_cena.py` (determinístico para os mesmos dados).
 * `argumentos_cli` é definido no mesmo arquivo, antes de `principal`.
 */
export function gerarScriptPython(dados) {
  if (!dados || dados.t !== 'render.benchmark.blender.cena') {
    throw new ErroDeUso('gerarScriptPython: dados fora do formato render.benchmark.blender.cena');
  }
  const json = serializarDados(dados);
  if (json.includes('"""')) {
    throw new ErroDeUso('gerarScriptPython: dados contêm """ e não cabem no literal Python do script');
  }
  const base = codigoPython(dados);
  // Insere o parser logo depois dos imports, antes do corpo que o usa em tempo de execução.
  return base.replace('DADOS = json.loads(r"""', `${argumentosCliPython()}\nDADOS = json.loads(r"""`);
}
