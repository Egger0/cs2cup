import { AdditiveBlending, BackSide, Color, DoubleSide, Mesh, SphereGeometry } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  cameraPosition,
  color,
  dot,
  float,
  max,
  mix,
  modelPosition,
  modelScale,
  mx_noise_float,
  normalize,
  positionWorld,
  smoothstep,
  sqrt,
  uniform,
  uv,
  vec3,
} from 'three/tsl'

const SHELL = 1.06

export function atmosphere(accent: string) {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: BackSide,
    blending: AdditiveBlending,
  })
  const center = modelPosition
  const radius = modelScale.x
  const ray = normalize(positionWorld.sub(cameraPosition))
  const origin = cameraPosition.sub(center).div(radius)
  const b = dot(origin, ray)
  const c = dot(origin, origin)
  const closest = sqrt(max(c.sub(b.mul(b)), 0))
  const sun = normalize(center.negate())
  const nearest = normalize(origin.sub(ray.mul(b)))
  const inside = float(1).sub(smoothstep(0.97, 1.0, closest))
  const height = closest
    .sub(1)
    .div(SHELL - 1)
    .clamp(0, 1)
  const chord = sqrt(max(float(SHELL * SHELL).sub(closest.mul(closest)), 0))
  const density = float(1).sub(height).pow(2.4).mul(chord).mul(4.5)
  const daylight = smoothstep(-0.25, 0.6, dot(nearest, sun))
  const forward = dot(ray, sun).max(0).pow(6).mul(1.4)
  const glow = density.mul(daylight.add(forward.mul(0.4))).mul(float(1).sub(inside.mul(0.92)))
  const tint = new Color(accent).lerp(new Color('#9BCAEB'), 0.45)
  material.colorNode = mix(color(tint), color('#d6ecff'), height.oneMinus().pow(3).mul(0.18))
  material.opacityNode = glow.mul(0.42).clamp(0, 1)
  return new Mesh(new SphereGeometry(SHELL, 96, 64), material)
}
export function convection() {
  const phase = uniform(0)
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  })
  const field = mx_noise_float(vec3(uv().mul(65), phase))
    .mul(0.5)
    .add(0.5)
  material.colorNode = color('#2477B9').mul(field.mul(0.6).add(0.4))
  material.opacityNode = field.pow(4).mul(0.22)
  const mesh = new Mesh(new SphereGeometry(2.45, 96, 64), material)
  mesh.scale.z = 0.085
  mesh.position.z = -0.2
  mesh.name = 'convection'
  return { mesh, phase }
}
