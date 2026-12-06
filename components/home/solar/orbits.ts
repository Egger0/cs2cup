import * as T from 'three'
import { LineBasicNodeMaterial } from 'three/webgpu'
import { attribute, fract, materialOpacity, uniform } from 'three/tsl'

const SEGMENTS = 160

export function orbitLine(radius: number, color: string) {
  const positions: number[] = []
  const angles: number[] = []
  for (let i = 0; i <= SEGMENTS; i++) {
    const angle = (i / SEGMENTS) * Math.PI * 2
    positions.push(Math.cos(angle) * radius, 0, Math.sin(angle) * radius)
    angles.push(angle)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('angle', new T.Float32BufferAttribute(angles, 1))
  const head = uniform(0)
  const material = new LineBasicNodeMaterial({ color, transparent: true, opacity: 0.3 })
  const behind = fract(head.sub(attribute<'float'>('angle')).div(Math.PI * 2))
  material.opacityNode = materialOpacity.mul(behind.mul(-5).exp().mul(1.6).add(0.45))
  const line = new T.Line(geometry, material)
  line.userData.head = head
  return line
}
export const orbitSegments = SEGMENTS + 1
export const setOrbitHead = (line: T.Line, angle: number) => {
  ;(line.userData.head as { value: number }).value = angle
}
