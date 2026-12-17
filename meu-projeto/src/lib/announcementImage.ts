import { supabase } from './supabase'

export async function resolveAnnouncementImage(imageUrl: string | null) {
  if (!imageUrl || /^https?:\/\//i.test(imageUrl)) return imageUrl
  const { data, error } = await supabase.storage
    .from('ct-class-photos')
    .createSignedUrl(imageUrl, 60 * 60)
  if (error) throw error
  return data.signedUrl
}
