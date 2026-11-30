import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { Button, ErrorMessage, Header, Input, ListItem, Screen } from '@/components';
import { useMyLocation } from '@/features/location';
import { newSessionToken, placeDetails, searchPlaces } from '@/features/places/api';
import { useDeletePlace, useSavedPlaces, useSavePlace } from '@/features/places/saved';
import { colors, space, type } from '@/theme';

/** Set Home, Work or another favourite place (search, pick, save). */
export default function SavedPlaceScreen() {
  const { kind = 'other', id } = useLocalSearchParams<{ kind?: 'home' | 'work' | 'other'; id?: string }>();
  const saved = useSavedPlaces();
  const existing = saved.data?.find((p) => (id ? p.id === id : kind !== 'other' && p.kind === kind));
  const [label, setLabel] = useState(kind === 'home' ? 'Home' : kind === 'work' ? 'Work' : '');
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const loc = useMyLocation();
  const token = useRef(newSessionToken());
  const save = useSavePlace();
  const remove = useDeletePlace();
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);

  const results = useQuery({
    queryKey: ['places', debounced, 'saved'],
    enabled: debounced.length >= 2,
    staleTime: 60_000,
    queryFn: () => searchPlaces(debounced, token.current, loc.position),
  });

  const pick = async (placeId: string) => {
    setError(null);
    try {
      const p = await placeDetails(placeId, token.current);
      token.current = newSessionToken();
      const address = p.name && !p.address.startsWith(p.name) ? `${p.name}, ${p.address}` : p.address;
      const name = kind === 'other' ? label.trim() || p.name || 'Saved place' : label;
      await save.mutateAsync({ id: existing?.id, kind, label: name.slice(0, 40), address, lat: p.lat, lng: p.lng });
      router.back();
    } catch (e) {
      setError(e);
    }
  };

  const title = kind === 'home' ? 'Set your home' : kind === 'work' ? 'Set your work' : existing ? 'Edit place' : 'Add a place';
  return (
    <Screen>
      <Header title={title} subtitle={existing ? `Now: ${existing.address}` : 'Book there with one tap from the home screen.'} back />
      {kind === 'other' ? <Input label="Name (e.g. Gym, Mum’s place)" value={label} onChangeText={setLabel} maxLength={40} /> : null}
      <Input label="Search for the address" value={text} onChangeText={setText} placeholder="Estate, road or landmark" autoFocus />
      {results.isFetching || save.isPending ? <ActivityIndicator color={colors.black} style={{ marginTop: space.md }} /> : null}
      <ErrorMessage error={error ?? results.error} />
      {(results.data ?? []).map((r) => (
        <ListItem key={r.placeId} icon="location-outline" title={r.title} subtitle={r.subtitle} onPress={() => pick(r.placeId)} />
      ))}
      {debounced.length >= 2 && results.isSuccess && !results.data.length ? (
        <Text style={[type.small, { marginTop: space.md }]}>No places found. Try a nearby landmark or road name.</Text>
      ) : null}
      {existing ? (
        <Button
          title="Remove this place"
          variant="ghost"
          onPress={() => remove.mutate(existing.id, { onSuccess: () => router.back() })}
          loading={remove.isPending}
          style={{ marginTop: space.xl }}
        />
      ) : null}
    </Screen>
  );
}
