"use client";

import { useCallback, useEffect, useState } from "react";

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

export interface MiniGames {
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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/minigames");
      if (!res.ok) throw new Error(`Bets & dares request failed (${res.status})`);
      setState(await res.json());
    } catch (e) {
      // A backend older than this build has no /api/minigames at all.
      setError(e instanceof Error ? e.message : String(e));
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
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body ?? {}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          setError(String(data.reason ?? `Request failed (${res.status})`));
          return false;
        }
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setBusy(false);
        void load();
      }
    },
    [load],
  );

  return { state, error, busy, act };
}
