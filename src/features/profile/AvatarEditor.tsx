import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { avatarBucket, avatarPath, avatarQueryKey } from '../../app/Avatar'
import { db } from '../../lib/api'

const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

async function prepareAvatar(file: File): Promise<Blob> {
  if (!imageTypes.includes(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片。')
  if (file.size > 10 * 1024 * 1024) throw new Error('图片大小不能超过 10 MB。')

  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前浏览器无法处理图片。')
    const size = Math.min(image.naturalWidth, image.naturalHeight)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, 256, 256)
    context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 256, 256)
    return await new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob?.type === 'image/jpeg' && blob.size <= 262144) resolve(blob)
      else reject(new Error('图片处理失败，请选择另一张图片。'))
    }, 'image/jpeg', 0.9))
  } finally {
    URL.revokeObjectURL(source)
  }
}

export function AvatarEditor({ shortId, onClose, onSaved }: { shortId: string; onClose: () => void; onSaved: () => void }) {
  const cache = useQueryClient()
  const [image, setImage] = useState<Blob | null>(null)
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!image) return
    const url = URL.createObjectURL(image)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [image])

  const choose = useMutation({ mutationFn: prepareAvatar, onSuccess: setImage })
  const save = useMutation({
    mutationFn: async (value: Blob) => {
      const result = await db.storage.from(avatarBucket).upload(avatarPath(shortId), value, {
        upsert: true, contentType: 'image/jpeg', cacheControl: '60',
      })
      if (result.error) throw result.error
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: avatarQueryKey })
      onSaved()
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (image && !choose.isPending && !save.isPending) save.mutate(image)
  }

  return <form id="profile-avatar-editor" className="profile-edit" onSubmit={submit}>
    <label className="field" htmlFor="profile-avatar-file">选择头像图片
      <input autoFocus id="profile-avatar-file" type="file" accept={imageTypes.join(',')}
        aria-describedby="profile-avatar-help" disabled={choose.isPending || save.isPending}
        onChange={event => {
          const file = event.target.files?.[0]
          if (!file) return
          save.reset()
          setImage(null)
          setPreview('')
          choose.mutate(file)
        }} />
    </label>
    <small id="profile-avatar-help">支持 10 MB 以内的 JPG、PNG 或 WebP。头像将裁为正方形并公开显示。</small>
    {choose.isPending && <p className="muted" role="status">正在处理图片…</p>}
    {image && preview && <img className="profile-avatar-preview" src={preview} alt="新头像预览" />}
    {choose.isError && <p className="notice" role="alert">{choose.error instanceof DOMException
      ? '无法读取图片，请选择另一张图片。' : choose.error.message}</p>}
    {save.isError && <p className="notice" role="alert">头像保存失败。请确认账号可以发布内容，再重试。</p>}
    <div className="profile-actions">
      <button type="button" className="secondary" disabled={save.isPending} onClick={onClose}>取消</button>
      <button type="submit" className="primary" disabled={!image || choose.isPending || save.isPending}>
        {save.isPending ? '保存中…' : '保存头像'}
      </button>
    </div>
  </form>
}
