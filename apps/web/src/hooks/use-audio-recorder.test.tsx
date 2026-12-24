// @vitest-environment happy-dom
import { LIMITS } from '@openkeep/shared';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_RECORDING_MS } from '../lib/audio-recording.js';
import { useAudioRecorder } from './use-audio-recorder.js';

/** Just the members the hook touches; `stop` drains one chunk, then ends. */
class FakeRecorder {
  static instances: FakeRecorder[] = [];
  static isTypeSupported = () => true;
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  stopCalls = 0;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly stream: MediaStream,
    readonly options?: MediaRecorderOptions,
  ) {
    FakeRecorder.instances.push(this);
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.stopCalls += 1;
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const trackStop = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
  FakeRecorder.instances = [];
  trackStop.mockClear();
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] })),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function startRecording() {
  const onRecorded = vi.fn<(file: File) => void>();
  const onError = vi.fn();
  const hook = renderHook(() => useAudioRecorder(onRecorded, onError));
  await act(async () => {
    await hook.result.current.start();
  });
  expect(hook.result.current.status).toBe('recording');
  return { hook, onRecorded, onError, recorder: FakeRecorder.instances[0]! };
}

describe('useAudioRecorder', () => {
  it('stops by itself at the recording ceiling and hands the take over', async () => {
    const { hook, onRecorded, onError, recorder } = await startRecording();
    const ceilingMs = LIMITS.audioRecordingMaxSeconds * 1000;

    // One tick short of the ceiling: still recording.
    act(() => {
      vi.advanceTimersByTime(ceilingMs - 1000);
    });
    expect(recorder.stopCalls).toBe(0);
    expect(hook.result.current.seconds).toBe(LIMITS.audioRecordingMaxSeconds - 1);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(recorder.stopCalls).toBe(1);
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.seconds).toBe(0);
    expect(onError).not.toHaveBeenCalled();
    expect(onRecorded).toHaveBeenCalledTimes(1);
    const file = onRecorded.mock.calls[0]![0];
    expect(file.type).toBe('audio/webm;codecs=opus');
    expect(file.size).toBeGreaterThan(0);
    // The microphone is released on the way out.
    expect(trackStop).toHaveBeenCalled();
  });

  it('reads elapsed time off the clock, so a throttled tab still shows the real length', async () => {
    const { hook } = await startRecording();
    // A background tab fires no timers for two minutes; the next tick reports 120.
    act(() => {
      vi.setSystemTime(Date.now() + 120_000);
      vi.advanceTimersByTime(250);
    });
    expect(hook.result.current.seconds).toBe(120);
  });

  it('keeps the take when the clock jump crosses the ceiling', async () => {
    const { recorder, onRecorded } = await startRecording();
    act(() => {
      vi.setSystemTime(Date.now() + LIMITS.audioRecordingMaxSeconds * 1000);
      vi.advanceTimersByTime(250);
    });
    expect(recorder.stopCalls).toBe(1);
    expect(onRecorded).toHaveBeenCalledTimes(1);
  });

  it('reports a take under the minimum as too short, without a file', async () => {
    const { hook, onRecorded, onError } = await startRecording();
    act(() => {
      vi.advanceTimersByTime(MIN_RECORDING_MS - 100);
      hook.result.current.stop();
    });
    expect(onError).toHaveBeenCalledWith('tooShort');
    expect(onRecorded).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('says so too when the take ends before the first sound arrives', async () => {
    const { hook, onRecorded, onError, recorder } = await startRecording();
    // Chrome's recorder hands over an empty piece when it is stopped at once.
    recorder.stop = () => {
      recorder.ondataavailable?.({ data: new Blob([]) });
      recorder.onstop?.();
    };
    act(() => hook.result.current.stop());
    expect(onError).toHaveBeenCalledWith('tooShort');
    expect(onRecorded).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
  });

  it('accepts a take of exactly the minimum length', async () => {
    const { hook, onRecorded, onError } = await startRecording();
    act(() => {
      vi.advanceTimersByTime(MIN_RECORDING_MS);
      hook.result.current.stop();
    });
    expect(onError).not.toHaveBeenCalled();
    expect(onRecorded).toHaveBeenCalledTimes(1);
  });

  it('throws a cancelled take away, even a long one', async () => {
    const { hook, onRecorded, onError } = await startRecording();
    act(() => {
      vi.advanceTimersByTime(5000);
      hook.result.current.cancel();
    });
    expect(onRecorded).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(trackStop).toHaveBeenCalled();
  });

  it('keeps the take when the editor unmounts mid-recording', async () => {
    const { hook, onRecorded } = await startRecording();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    hook.unmount();
    expect(onRecorded).toHaveBeenCalledTimes(1);
  });

  it('reports a refused microphone as denied', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw new DOMException('no', 'NotAllowedError');
        }),
      },
    });
    const onError = vi.fn();
    const hook = renderHook(() => useAudioRecorder(vi.fn(), onError));
    await act(async () => {
      await hook.result.current.start();
    });
    expect(onError).toHaveBeenCalledWith('denied');
    expect(hook.result.current.status).toBe('idle');
  });
});
