declare module '*/.open-next/worker.js' {
  const generatedWorker: {
    fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>
  }
  export default generatedWorker
}
declare module 'cloudflare:workers' {
  export class WorkerEntrypoint<Env> {
    protected env: Env
    protected ctx: ExecutionContext
  }
}
