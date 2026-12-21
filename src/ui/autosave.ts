import type { Mission } from '../mission/types';
import type { MissionStore } from './state';

export interface AutosaveOpts {
  delayMs?: number;
  onSaved?: (m: Mission) => void;
  onError?: (e: unknown) => void;
}

/** Salva a missão aberta `delayMs` (padrão 1 s) depois da última mudança. */
export function startAutosave(store: MissionStore, save: (m: Mission) => Promise<void>, opts: AutosaveOpts = {}) {
  const delay = opts.delayMs ?? 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Missão com mudança ainda não salva. */
  let pending: Mission | null = null;

  const saveNow = async (m: Mission): Promise<void> => {
    try {
      await save(m);
      opts.onSaved?.(m);
    } catch (e) {
      opts.onError?.(e);
    }
  };

  const run = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
    return saveNow(store.get());
  };

  const off = store.onMissionChange((m) => {
    // trocou de missão com mudança pendente na anterior: salva a anterior já
    if (pending && timer && pending.id !== m.id) void saveNow(pending);
    if (timer) clearTimeout(timer);
    pending = m;
    timer = setTimeout(run, delay);
  });

  return {
    /** Salva já, se houver mudança pendente (ex.: ao sair do app). */
    flush(): Promise<void> {
      return timer ? run() : Promise.resolve();
    },
    stop(): void {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
      off();
    },
  };
}
