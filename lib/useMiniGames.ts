"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface BetCounter {
  label: string;
  line: number;
  over: string;
  under: string;
  value: number;
}

export interface BetStake {
  username: string;
  platform: string;
  option: string;
  amount: number;
}

export interface ActiveBet {
  id: string;
  phase: "open" | "locked";
  question: string;
  options: string[];
  counter: BetCounter | null;
  pools: Record<string, { total: number; count: number }>;
  seconds_left: number;
  stakes?: BetStake[];
}

export interface BetResult {
  question: string;
  winner: string;
  pot: number;
  refunded: boolean;
  winners: { username: string; platform: string; staked: number; payout: number }[];
  age_seconds: number;
}

export interface Dare {
  id: string;
  username: string;
  platform: string;
  text: string;
  cost: number;
  phase: "pending" | "accepted";
  seconds_left?: number;
}

export type Game = "valorant" | "deadlock" | "gta6";

export interface MiniGames {
  /** The game being played; absent on a backend older than the switch. */
  game?: Game;
  bets: {
    enabled: boolean;
    active: ActiveBet | null;
    last_result: BetResult | null;
    presets: Record<string, { question: string; options: string[]; counter?: unknown }>;
  };
  dares: {
    enabled: boolean;
    cost: number;
    current: Dare | null;
    last_result: (Dare & { outcome: string; age_seconds: number }) | null;
  };
}

const POLL_MS = 2000;

/**
 * Bets and dares, polled from /api/minigames every two seconds, and the
 * actions that run them. Every action answers with the backend's own
 * refusal ("No bet is running") when it does not apply, shown as the error.
 */
export function useMiniGames(): {
  state: MiniGames | null;
  error: string | null;
  busy: boolean;
  act: (path: string, body?: unknown) => Promise<boolean>;
} {
  const [state, setState] = useState<MiniGames | null>(null);
  // Kept apart: a poll that works again clears its own error, but must not
  // wipe the reason an action was refused.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped by every action. A poll that was already in flight when one ran
  // carries the state from before it, so its answer is dropped.
  const actions = useRef(0);

  const load = useCallback(async () => {
    const started = actions.current;
    try {
      const res = await fetch("/api/minigames");
      if (!res.ok) throw new Error(`Bets & dares request failed (${res.status})`);
      const data = await res.json();
      if (actions.current !== started) return;
      setState(data);
      setLoadError(null);
    } catch (e) {
      // A backend older than this build has no /api/minigames at all.
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-time load, then a poll
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const act = useCallback(
    async (path: string, body?: unknown) => {
      actions.current += 1;
      setBusy(true);
      setActionError(null);
      try {
        const res = await fetch(`/api/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body ?? {}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          setActionError(String(data.reason ?? data.error ?? `Request failed (${res.status})`));
          return false;
        }
        return true;
      } catch (e) {
        setActionError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        actions.current += 1;  // also drops any poll started while this one was being sent
        setBusy(false);
        void load();
      }
    },
    [load],
  );

  return { state, error: actionError ?? loadError, busy, act };
}
