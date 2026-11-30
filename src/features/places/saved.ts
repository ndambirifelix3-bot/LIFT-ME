import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';

export type SavedPlace = Tables<'saved_places'>;

/** The passenger's saved places (Home, Work, others), Home and Work first. */
export function useSavedPlaces() {
  const { session } = useAuth();
  return useQuery({
    queryKey: ['saved-places', session?.user.id],
    enabled: !!session,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('saved_places').select('*').order('created_at');
      if (error) throw error;
      const rank = { home: 0, work: 1, other: 2 } as const;
      return data.sort((a, b) => rank[a.kind as keyof typeof rank] - rank[b.kind as keyof typeof rank]);
    },
  });
}

export function useSavePlace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id?: string; kind: 'home' | 'work' | 'other'; label: string; address: string; lat: number; lng: number }) => {
      // Home and Work: replace the old one.
      if (p.kind !== 'other') await supabase.from('saved_places').delete().eq('kind', p.kind);
      else if (p.id) await supabase.from('saved_places').delete().eq('id', p.id);
      const { error } = await supabase.from('saved_places').insert({ kind: p.kind, label: p.label, address: p.address, lat: p.lat, lng: p.lng });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-places'] }),
  });
}

export function useDeletePlace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('saved_places').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['saved-places'] }),
  });
}
