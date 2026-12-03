import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'

interface Clock { now: number; offsetMs: number; refresh: () => Promise<void>; version: number; bump: () => void }
const Ctx = createContext<Clock>({ now: Date.now(), offsetMs: 0, refresh: async () => {}, version: 0, bump: () => {} })

/** Demo time = real time + offset stored in demo_clock. `version` lets pages reload after demo actions. */
export function ClockProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [offsetMs, setOffset] = useState(0)
  const [tick, setTick] = useState(Date.now())
  const [version, setVersion] = useState(0)

  const refresh = useCallback(async () => {
    const { data } = await supabase.from('demo_clock').select('offset_seconds').eq('id', 1).maybeSingle()
    if (data) setOffset(Number(data.offset_seconds) * 1000)
  }, [])

  useEffect(() => { if (enabled) void refresh() }, [enabled, refresh, version])
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const bump = useCallback(() => setVersion((v) => v + 1), [])
  return <Ctx.Provider value={{ now: tick + offsetMs, offsetMs, refresh, version, bump }}>{children}</Ctx.Provider>
}

export const useClock = () => useContext(Ctx)
