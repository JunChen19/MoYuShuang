import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { rpc } from '../../lib/api'

const maxLength = 1000

export function FeedbackForm() {
  const cache = useQueryClient()
  const [open, setOpen] = useState(false)
  const [content, setContent] = useState('')
  const lastRequest = useRef<{ content: string; id: string } | null>(null)
  const message = content.trim()
  const length = Array.from(message).length
  const valid = length > 0 && length <= maxLength
  const send = useMutation({
    mutationFn: (value: string) => {
      if (lastRequest.current?.content !== value) {
        lastRequest.current = { content: value, id: crypto.randomUUID() }
      }
      return rpc<string>('submit_feedback', { p_content: value, p_request_id: lastRequest.current.id })
    },
    onSuccess: () => {
      lastRequest.current = null
      setContent('')
      setOpen(false)
      void cache.invalidateQueries({ queryKey: ['staff', 'feedback'] })
    },
  })

  return <section className="panel profile-feedback" aria-label="用户反馈">
    <button className="secondary" type="button" aria-expanded={open} disabled={send.isPending} onClick={() => {
      send.reset()
      setOpen(!open)
    }}>用户反馈</button>
    {open && <form className="profile-edit" onSubmit={event => {
      event.preventDefault()
      if (valid && !send.isPending) send.mutate(message)
    }}>
      <label className="field">
        <span className="profile-row">反馈内容 <small>{length} / {maxLength}</small></span>
        <textarea rows={4} autoFocus value={content} disabled={send.isPending} aria-describedby="user-feedback-help"
          aria-invalid={length > maxLength} onChange={event => {
            send.reset()
            setContent(event.target.value)
          }} />
      </label>
      <small id="user-feedback-help" className={length > maxLength ? 'profile-validation' : 'muted'}>
        {length > maxLength ? '反馈内容最多 1000 个字符。' : '只有管理员可以查看反馈。'}
      </small>
      {send.isError && <p className="notice" role="alert">{send.error.message}</p>}
      <div className="profile-actions">
        <button className="primary" type="submit" disabled={!valid || send.isPending}>
          {send.isPending ? '提交中…' : '提交反馈'}
        </button>
      </div>
    </form>}
    {send.isSuccess && <p role="status">反馈已提交。感谢你的建议！</p>}
  </section>
}
