// @vitest-environment happy-dom
import { MutationObserver, onlineManager, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Keep's offline state: when it starts, when it ends, and when it must not start at all. */
describe('connection', () => {
  let browserOnline = true;
  const fetchMock = vi.fn();

  /** A fresh copy of the module: it keeps the page's state in itself. */
  const load = async () => {
    vi.resetModules();
    const module = await import('./connection.js');
    module.watchConnection();
    return module;
  };
  const drop = () => {
    browserOnline = false;
    window.dispatchEvent(new Event('offline'));
  };
  const restore = () => {
    browserOnline = true;
    window.dispatchEvent(new Event('online'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    browserOnline = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => browserOnline);
    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    onlineManager.setOnline(true);
  });

  it('notices a drop about three seconds later, and the return at once', async () => {
    const { connection, OFFLINE_NOTICE_MS } = await load();
    const heard = vi.fn();
    connection.subscribe(heard);
    drop();
    await vi.advanceTimersByTimeAsync(OFFLINE_NOTICE_MS - 100);
    expect(connection.isOnline()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(connection.isOnline()).toBe(false);
    expect(connection.outage()).toBe('network');
    restore();
    expect(connection.isOnline()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('lets a blink of the network pass', async () => {
    const { connection, OFFLINE_NOTICE_MS } = await load();
    const heard = vi.fn();
    connection.subscribe(heard);
    drop();
    await vi.advanceTimersByTimeAsync(1000);
    restore();
    await vi.advanceTimersByTimeAsync(OFFLINE_NOTICE_MS * 2);
    expect(heard).not.toHaveBeenCalled();
    expect(connection.isOnline()).toBe(true);
  });

  it('stays online, and lets the writes go, while the server still answers', async () => {
    const { connection, OFFLINE_NOTICE_MS } = await load();
    fetchMock.mockResolvedValue({ ok: true });
    onlineManager.setOnline(false); // what the browser's event does
    drop();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/healthz',
      expect.objectContaining({ method: 'HEAD', cache: 'no-store' }),
    );
    expect(onlineManager.isOnline()).toBe(true);
    await vi.advanceTimersByTimeAsync(OFFLINE_NOTICE_MS * 2);
    expect(connection.isOnline()).toBe(true);
  });

  it('lets the writes go though the page is hidden behind another tab', async () => {
    await load();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const qc = new QueryClient();
    qc.mount();
    onlineManager.setOnline(false);
    const send = vi.fn(async () => 'sent');
    const sent = new MutationObserver(qc, { mutationFn: send }).mutate();
    await vi.advanceTimersByTimeAsync(0);
    expect(send).not.toHaveBeenCalled();
    onlineManager.setOnline(true);
    await expect(sent).resolves.toBe('sent');
    qc.unmount();
  });

  it('says so at once on a page opened with no connection, and takes it back if the server answers', async () => {
    browserOnline = false;
    const first = await load();
    expect(first.connection.isOnline()).toBe(false);

    fetchMock.mockResolvedValue({ ok: true });
    const second = await load();
    expect(second.connection.isOnline()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(second.connection.isOnline()).toBe(true);
  });

  it('is offline while the server is out of reach, and asks until it is back', async () => {
    const { connection, serverGone } = await load();
    fetchMock.mockResolvedValue({ ok: true });
    expect(await serverGone()).toBe(false);
    expect(connection.isOnline()).toBe(true);

    // A proxy that answers for a server that is down is no server.
    fetchMock.mockResolvedValue({ ok: false });
    expect(await Promise.all([serverGone(), serverGone()])).toEqual([true, true]);
    expect(connection.isOnline()).toBe(false);
    expect(connection.outage()).toBe('server');
    expect(onlineManager.isOnline()).toBe(false);
    fetchMock.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    // Less and less often: after 2, 6, 14, 30 and 60 seconds.
    expect(fetchMock).toHaveBeenCalledTimes(5);

    fetchMock.mockResolvedValue({ ok: true });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(connection.isOnline()).toBe(true);
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('stops asking once the browser says the network changed', async () => {
    const { connection, serverGone } = await load();
    await serverGone();
    restore();
    expect(connection.isOnline()).toBe(true);
    fetchMock.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores the answer to an older drop', async () => {
    const { connection, OFFLINE_NOTICE_MS } = await load();
    let answer = (_: { ok: boolean }) => {};
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    drop();
    restore();
    drop();
    answer({ ok: true });
    await vi.advanceTimersByTimeAsync(OFFLINE_NOTICE_MS);
    expect(connection.isOnline()).toBe(false);
  });
});
