import { router } from 'expo-router';
import { Button, EmptyState, Header, ListItem, Loading, Screen } from '@/components';
import { useSavedPlaces } from '@/features/places/saved';

/** Profile → Saved places: Home, Work and favourites. Tap one to change or remove it. */
export default function SavedPlaces() {
  const saved = useSavedPlaces();
  if (saved.isLoading) return <Loading />;
  const list = saved.data ?? [];
  const has = (k: string) => list.some((p) => p.kind === k);
  return (
    <Screen>
      <Header title="Saved places" subtitle="Book to these with one tap from Home." back />
      {!list.length ? <EmptyState icon="bookmark-outline" title="No saved places yet" message="Add your home and work to book faster." /> : null}
      {list.map((p) => (
        <ListItem
          key={p.id}
          icon={p.kind === 'home' ? 'home-outline' : p.kind === 'work' ? 'briefcase-outline' : 'star-outline'}
          title={p.label}
          subtitle={p.address}
          onPress={() => router.push(p.kind === 'other' ? `/passenger/place?kind=other&id=${p.id}` : `/passenger/place?kind=${p.kind}`)}
        />
      ))}
      {!has('home') ? <ListItem icon="home-outline" title="Add home" onPress={() => router.push('/passenger/place?kind=home')} /> : null}
      {!has('work') ? <ListItem icon="briefcase-outline" title="Add work" onPress={() => router.push('/passenger/place?kind=work')} /> : null}
      <Button title="Add another place" variant="outline" onPress={() => router.push('/passenger/place?kind=other')} />
    </Screen>
  );
}
