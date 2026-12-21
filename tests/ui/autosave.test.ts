import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startAutosave } from '../../src/ui/autosave';
import { createMissionStore, newMission } from '../../src/ui/state';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('salvamento automático', () => {
  it('salva 1 s depois da última mudança (agrupando mudanças seguidas)', async () => {
    const store = createMissionStore(newMission());
    const save = vi.fn().mockResolvedValue(undefined);
    const onSaved = vi.fn();
    startAutosave(store, save, { onSaved });
    store.update((m) => ({ ...m, name: 'a' }));
    vi.advanceTimersByTime(600);
    store.update((m) => ({ ...m, name: 'b' }));
    vi.advanceTimersByTime(999);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].name).toBe('b');
    await vi.runAllTimersAsync();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('trocar de missão salva na hora a anterior com mudança pendente (nada se perde)', () => {
    const store = createMissionStore(newMission());
    const save = vi.fn().mockResolvedValue(undefined);
    startAutosave(store, save);
    store.update((m) => ({ ...m, name: 'velha editada' }));
    const velha = store.get();
    const outra = newMission();
    store.replace(outra);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toBe(velha);
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toBe(store.get());
    expect(save.mock.calls[1][0].id).toBe(outra.id);
  });

  it('flush salva na hora; sem mudança pendente não salva', async () => {
    const store = createMissionStore(newMission());
    const save = vi.fn().mockResolvedValue(undefined);
    const a = startAutosave(store, save);
    await a.flush();
    expect(save).not.toHaveBeenCalled();
    store.update((m) => ({ ...m, name: 'x' }));
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('erro ao salvar chama onError (o app continua)', async () => {
    const store = createMissionStore(newMission());
    const onError = vi.fn();
    startAutosave(store, vi.fn().mockRejectedValue(new Error('quota')), { onError });
    store.update((m) => ({ ...m, name: 'x' }));
    await vi.runAllTimersAsync();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
