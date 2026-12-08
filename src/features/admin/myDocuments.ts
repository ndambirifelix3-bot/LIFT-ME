import { useQuery } from '@tanstack/react-query';
import { MAX_UPLOAD_BYTES, type PickedFile } from '@/features/driver/upload';
import { supabase } from '@/lib/supabase';

/** The owner's own documents, kept in the PRIVATE admin-documents bucket (own folder only, see 20261208000003). */
export const BUCKET = 'admin-documents';

export const MY_DOC_SLOTS = [
  { key: 'licence_front', title: 'Driving licence — front' },
  { key: 'licence_back', title: 'Driving licence — back' },
  { key: 'card_front', title: 'Bank card — front' },
  { key: 'card_back', title: 'Bank card — back' },
] as const;
export type MyDocSlot = (typeof MY_DOC_SLOTS)[number]['key'];

export type MyDocFile = { path: string; uploadedAt: string | null };

/** Newest file for each slot (file names are <slot>-<timestamp>.<ext>). */
export function useMyDocuments(adminId: string | undefined) {
  return useQuery({
    queryKey: ['admin-my-documents', adminId],
    enabled: !!adminId,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET).list(adminId!, { limit: 100, sortBy: { column: 'name', order: 'desc' } });
      if (error) throw error;
      const out: Partial<Record<MyDocSlot, MyDocFile>> = {};
      for (const f of data ?? []) {
        const slot = MY_DOC_SLOTS.find((s) => f.name.startsWith(`${s.key}-`))?.key;
        if (slot && !out[slot]) out[slot] = { path: `${adminId}/${f.name}`, uploadedAt: f.created_at ?? null };
      }
      return out;
    },
  });
}

/** Uploads a new file for the slot, then removes the old one. */
export async function uploadMyDocument(adminId: string, slot: MyDocSlot, file: PickedFile, old?: string): Promise<string> {
  const body = await (await fetch(file.uri)).arrayBuffer();
  if (body.byteLength > MAX_UPLOAD_BYTES) throw new Error('File is too big. The limit is 10 MB.');
  const path = `${adminId}/${slot}-${Date.now()}.${file.ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: file.mime, upsert: false });
  if (error) throw error;
  if (old) await supabase.storage.from(BUCKET).remove([old]);
  return path;
}

export async function deleteMyDocument(path: string) {
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) throw error;
}

/** Short-lived (2 minute) private link to look at the file. */
export async function signedLink(path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 120);
  if (error) throw error;
  return data.signedUrl;
}
