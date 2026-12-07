let cached: boolean | undefined

export function hasHardwareGlass(): boolean {
  if (cached !== undefined) return cached
  const gl = document
    .createElement('canvas')
    .getContext('webgl2', { failIfMajorPerformanceCaveat: true })
  if (!gl) return (cached = false)
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return (cached = !/swiftshader|llvmpipe|softpipe|software/i.test(renderer))
}
