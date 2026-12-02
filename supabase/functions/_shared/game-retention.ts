import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'

/** Remove bytes via Storage before finalizing the database receipt. Failed batches remain retryable. */
export async function sweepGameEvidence(service: SupabaseClient) {
  try {
    const candidates = await service.rpc('claim_expired_game_objects')
    if (candidates.error) throw candidates.error
    const paths: string[] = candidates.data ?? []
    if (!paths.length) return
    const removal = await service.storage.from('game-evidence').remove(paths)
    if (removal.error) throw removal.error
    const ack = await service.rpc('finish_game_object_cleanup', { p_paths: paths })
    if (ack.error) throw ack.error
  } catch {
    console.error('Game evidence retention batch will be retried')
  }
}
