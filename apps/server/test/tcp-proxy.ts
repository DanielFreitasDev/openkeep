import net, { type AddressInfo } from 'node:net';

/**
 * A TCP proxy a test can break on purpose, standing between the app's pool and
 * Postgres. `stall()` models a network that silently drops packets (no FIN, no RST,
 * nothing comes back); `cut()` models a connection that dies. Both hit only the
 * connections open at that moment, so a pool that dials a replacement gets a healthy
 * path — exactly what a client sees when one TCP flow dies and the server is fine.
 */
export class TcpProxy {
  private constructor(
    private readonly server: net.Server,
    readonly port: number,
    private readonly pairs: Set<{ down: net.Socket; up: net.Socket; stalled: boolean }>,
  ) {}

  static async start(targetHost: string, targetPort: number): Promise<TcpProxy> {
    const pairs = new Set<{ down: net.Socket; up: net.Socket; stalled: boolean }>();
    const server = net.createServer((down) => {
      const up = net.connect(targetPort, targetHost);
      const pair = { down, up, stalled: false };
      pairs.add(pair);
      down.on('data', (chunk) => {
        if (!pair.stalled) up.write(chunk);
      });
      up.on('data', (chunk) => {
        if (!pair.stalled) down.write(chunk);
      });
      const end = () => {
        pairs.delete(pair);
        down.destroy();
        up.destroy();
      };
      down.on('close', end);
      up.on('close', end);
      down.on('error', end);
      up.on('error', end);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return new TcpProxy(server, (server.address() as AddressInfo).port, pairs);
  }

  /** Swallow everything on the connections open now, in both directions. */
  stall(): void {
    for (const pair of this.pairs) pair.stalled = true;
  }

  /** Close the connections open now, as a dropped network would. */
  cut(): void {
    for (const pair of this.pairs) {
      pair.down.destroy();
      pair.up.destroy();
    }
  }

  async close(): Promise<void> {
    this.cut();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
