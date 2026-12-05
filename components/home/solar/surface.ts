import type * as T from 'three'
import type { Node } from 'three/webgpu'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  cross,
  float,
  mx_fractal_noise_float,
  normalLocal,
  normalize,
  positionLocal,
  smoothstep,
  transformNormalToView,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import type { PlanetMaps } from './planet-maps'

const DETAIL = 40
const RELIEF = 0.018

export function surfaceMaterial(source: T.MeshStandardMaterial, maps: PlanetMaps) {
  const material = new MeshStandardNodeMaterial({
    vertexColors: true,
    metalness: source.metalness,
    flatShading: source.flatShading,
  })
  material.colorNode = maps.albedo.rgb
  material.roughnessNode = maps.roughness.g.mul(source.roughness)
  if (source.flatShading) return material
  const texel = maps.texel
  const at = (offset: Node<'vec2'>) => maps.relief.sample(uv().add(offset)).r
  const du = at(vec2(texel.x, 0)).sub(at(vec2(texel.x.negate(), 0)))
  const dv = at(vec2(0, texel.y)).sub(at(vec2(0, texel.y.negate())))
  const normal = normalize(normalLocal)
  const east = normalize(cross(vec3(0, 1, 0), normal).add(vec3(1e-5, 0, 0)))
  const north = cross(normal, east)
  const footprint = positionLocal
    .dFdx()
    .length()
    .add(positionLocal.dFdy().length())
    .mul(DETAIL * 4)
  const fade = float(1).sub(smoothstep(0.1, 0.5, footprint))
  const grain = (offset: Node<'vec3'>) =>
    mx_fractal_noise_float(positionLocal.add(offset).mul(DETAIL), 3, 2.1, 0.5)
  const step = 0.6 / DETAIL
  const gx = grain(east.mul(step)).sub(grain(east.mul(-step)))
  const gy = grain(north.mul(step)).sub(grain(north.mul(-step)))
  const scale = float(RELIEF).div(texel.x.mul(Math.PI * 4))
  const slope = vec2(du.mul(scale).negate(), dv.mul(scale)).add(vec2(gx, gy).mul(fade).mul(0.04))
  const bent = normalize(normal.sub(east.mul(slope.x)).sub(north.mul(slope.y)))
  material.normalNode = transformNormalToView(bent)
  return material
}
