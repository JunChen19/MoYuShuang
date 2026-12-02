import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, CircleCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useViewer } from '../../app/viewer'
import { rpc, shanghaiDay } from '../../lib/api'
import './checkin.css'

type Receipt = { rank: number; time: string; points: number }
type CheckinStatus = {
  day: string
  server_time: string
  opens_at: string
  count: number
  mine: Receipt | null
}
type TimedStatus = CheckinStatus & { receivedAt: number }

const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function countdown(milliseconds: number) {
  const seconds = Math.ceil(milliseconds / 1000)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(part => String(part).padStart(2, '0')).join(':')
}

export default function CheckinCard() {
  const { user, loading } = useViewer()
  const userId = user?.id ?? null
  const cache = useQueryClient()
  const [tick, setTick] = useState(() => performance.now())
  const status = useQuery({
    queryKey: ['checkin', userId],
    queryFn: async (): Promise<TimedStatus> => {
      const data = await rpc<CheckinStatus>('get_checkin_status')
      return { ...data, receivedAt: performance.now() }
    },
    refetchInterval: 30_000,
  })
  const { data, refetch } = status
  const now = data ? Date.parse(data.server_time) + Math.max(0, tick - data.receivedAt) : 0
  const opening = data ? Date.parse(data.opens_at) : 0
  const dayChanged = !!data && shanghaiDay(new Date(now)) !== data.day
  const openedSinceFetch = !!data && now >= opening && Date.parse(data.server_time) < opening
  const receipt = dayChanged || loading ? null : data?.mine

  const submit = useMutation({
    mutationFn: ({ day }: { day: string; userId: string }) => rpc<Receipt>('submit_checkin', { p_day: day }),
    onSuccess: async (result, variables) => {
      const key = ['checkin', variables.userId]
      await cache.cancelQueries({ queryKey: key })
      cache.setQueryData<TimedStatus>(key, current => {
        if (current?.day !== variables.day) return current
        return { ...current, mine: result }
      })
      void cache.invalidateQueries({ queryKey: ['checkin'] })
      void cache.invalidateQueries({ queryKey: ['rankings'] })
    },
    onError: () => void refetch(),
  })

  useEffect(() => {
    const update = () => setTick(performance.now())
    const timer = window.setInterval(update, 1_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  useEffect(() => {
    if (dayChanged || openedSinceFetch) void refetch()
  }, [dayChanged, openedSinceFetch, data?.day, refetch])

  return (
    <section className="checkin-card" aria-labelledby="checkin-heading">
      <img className="checkin-fish" src={`${import.meta.env.BASE_URL}early-fish.svg`} alt="" />
      <div className="checkin-content">
        <p className="checkin-label"><CalendarCheck size={17} aria-hidden="true" />每日签到</p>
        <h2 id="checkin-heading">{receipt ? `今天第 ${receipt.rank} 名` : '早班鱼，来签到'}</h2>
        {receipt ? (
          <>
            <p role="status" className="checkin-receipt">
              <CircleCheck size={19} aria-hidden="true" />
              <time dateTime={receipt.time}>{shanghaiTime.format(new Date(receipt.time))}</time>
              <strong>+{receipt.points} 小鱼干</strong>
            </p>
            <Link className="checkin-action" to="/rankings">查看排行榜</Link>
          </>
        ) : !data || dayChanged ? (
          status.isError ? (
            <>
              <p role="alert">签到状态加载失败</p>
              <button className="checkin-action" onClick={() => void refetch()}>重试</button>
            </>
          ) : <p role="status">正在读取签到状态…</p>
        ) : now < opening ? (
          <>
            <p>今天 06:00 开放</p>
            <p className="checkin-countdown">距开放 <span>{countdown(opening - now)}</span></p>
          </>
        ) : (
          <>
            <p>06:00 开放，已有 {data.count} 人打卡</p>
            <div className="checkin-actions">
              {userId || loading ? (
                <button className="checkin-action" disabled={loading || submit.isPending}
                  onClick={() => userId && submit.mutate({ day: data.day, userId })}>
                  {submit.isPending ? '签到中…' : '立即打卡'}
                </button>
              ) : <Link className="checkin-action" to="/login">登录后打卡</Link>}
              <span>前五名得 10 / 8 / 6 / 4 / 2 小鱼干</span>
            </div>
            {submit.isError && submit.variables?.day === data.day && submit.variables.userId === userId && (
              <p role="alert" className="checkin-error">{submit.error.message || '签到失败，请重试'}</p>
            )}
          </>
        )}
      </div>
    </section>
  )
}
