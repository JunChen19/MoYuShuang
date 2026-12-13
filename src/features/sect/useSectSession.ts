import { useCallback, useEffect, useRef, useState } from 'react'
import { setPaused, stepBattle, STEP_MS, type BattleState } from './combat'
import { applySectChange, loadSect, sectStorageKey, type SectAction, type SectSave } from './model'

export function useSectSession(accountId: string | null) {
  const [save, setSave] = useState<SectSave<BattleState> | null>(null)
  const [battle, setBattle] = useState<BattleState | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const saved = useRef(save)
  const current = useRef(battle)
  const pending = useRef<Promise<unknown>>(Promise.resolve())
  const dirty = useRef(false)
  const active = useRef(false)
  const locked = useRef(false)

  function showBattle(next: BattleState | null) {
    current.current = next
    if (active.current) setBattle(next)
  }

  const queue = useCallback((operation: () => Promise<void>) => {
    pending.current = pending.current.then(operation).catch(() => {
      if (active.current) setError('本机存档暂时无法写入，请重试。')
    })
    return pending.current
  }, [])

  const commit = useCallback(async (action: SectAction<BattleState>) => {
    const previous = saved.current
    if (!previous) return false
    const { save: next, accepted } = await applySectChange(accountId, previous.revision, action)
    saved.current = next
    if (active.current) setSave(next)
    if (previous.battle?.id !== next.battle?.id || action.type === 'applyTrialFormation' || action.type === 'restoreTrialFormation' || !accepted) {
      dirty.current = false
      showBattle(next.battle ? setPaused(next.battle.snapshot, true) : null)
    }
    return accepted
  }, [accountId])

  const saveCurrentBattle = useCallback(async () => {
    const snapshot = current.current
    const battleId = saved.current?.battle?.id
    if (!dirty.current || !snapshot || !battleId) return true
    dirty.current = false
    try {
      return await commit({ type: 'snapshot', battleId, snapshot })
    } catch (error) {
      dirty.current = true
      throw error
    }
  }, [commit])

  const flush = useCallback(() => queue(async () => {
    await saveCurrentBattle()
  }), [queue, saveCurrentBattle])

  const changeBattle = useCallback((change: (state: BattleState) => BattleState) => {
    const previous = current.current
    if (!previous || locked.current) return
    const next = change(previous)
    if (previous === next) return
    dirty.current = true
    showBattle(next)
    void flush()
  }, [flush])

  const perform = useCallback((action: SectAction<BattleState>) => {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    void queue(async () => {
      try {
        if (await saveCurrentBattle() && await commit(action)) {
          if (active.current) setError('')
        } else if (active.current) {
          setError('当前操作已失效，请按更新后的名册重试。')
        }
      } finally {
        locked.current = false
        if (active.current) setBusy(false)
      }
    })
  }, [commit, queue, saveCurrentBattle])

  useEffect(() => {
    let cancelled = false
    active.current = true
    void loadSect<BattleState>(accountId).then(next => {
      if (cancelled) return
      saved.current = next
      setSave(next)
      showBattle(next.battle ? setPaused(next.battle.snapshot, true) : null)
    }).catch(() => {
      if (!cancelled) setError('无法打开本机宗门存档。')
    })

    const tick = window.setInterval(() => {
      const previous = current.current
      if (locked.current || !previous || previous.phase !== 'battle' || previous.paused || document.hidden) return
      const next = stepBattle(previous, previous.speed ?? 1)
      if (next === previous) return
      dirty.current = true
      showBattle(next)
      if (next.phase !== 'battle') void flush()
    }, STEP_MS)
    const autosave = window.setInterval(() => { if (dirty.current) void flush() }, 500)
    const pause = () => {
      const state = current.current
      if (state?.phase === 'battle') {
        showBattle(setPaused(state, true))
        dirty.current = true
      }
      if (dirty.current) void flush()
    }
    const visibility = () => { if (document.hidden) pause() }
    const sync = (event: StorageEvent) => {
      if (event.key !== sectStorageKey(accountId)) return
      void queue(async () => {
        const next = await loadSect<BattleState>(accountId)
        if (cancelled || !saved.current || next.revision <= saved.current.revision) return
        saved.current = next
        dirty.current = false
        setSave(next)
        showBattle(next.battle ? setPaused(next.battle.snapshot, true) : null)
      })
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', pause)
    window.addEventListener('storage', sync)
    return () => {
      cancelled = true
      active.current = false
      pause()
      window.clearInterval(tick)
      window.clearInterval(autosave)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', pause)
      window.removeEventListener('storage', sync)
    }
  }, [accountId, flush, queue])

  return { save, battle, error, busy, perform, changeBattle }
}
