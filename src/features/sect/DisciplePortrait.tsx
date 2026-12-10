import type { Disciple } from './model'

export function DisciplePortrait({ role }: { role: Disciple['role'] }) {
  return <img className="sect-portrait" data-role={role} src={import.meta.env.BASE_URL + 'sect/art/' + role + '-portrait.webp'} alt="" />
}
