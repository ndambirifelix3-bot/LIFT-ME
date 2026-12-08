import * as WebBrowser from 'expo-web-browser';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Image, Platform, Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Loading, Notice } from '@/components';
import { AdminPage } from '@/features/admin/AdminPage';
import { MY_DOC_SLOTS, deleteMyDocument, signedLink, uploadMyDocument, useMyDocuments, type MyDocSlot } from '@/features/admin/myDocuments';
import { useAuth } from '@/features/auth/AuthProvider';
import { FilePickerButtons } from '@/features/driver/FilePickerButtons';
import type { PickedFile } from '@/features/driver/upload';
import { confirm } from '@/lib/confirm';
import { formatDateTime } from '@/lib/format';
import { colors, radius, space, type } from '@/theme';

/** Admin: the owner's own private documents (licence and bank card, both sides). Only this admin can see them. */
export default function AdminMyDocuments() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const docs = useMyDocuments(uid);
  const qc = useQueryClient();
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  // Photos stay hidden until tapped, so nobody nearby sees them on the screen.
  const [shown, setShown] = useState<Record<string, string>>({});
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-my-documents', uid] });

  const upload = useMutation({
    mutationFn: ({ slot, file }: { slot: MyDocSlot; file: PickedFile }) => uploadMyDocument(uid!, slot, file, docs.data?.[slot]?.path),
    onSuccess: (_d, v) => { setShown((s) => ({ ...s, [v.slot]: '' })); refresh(); },
    onError: (e, v) => setErrors((x) => ({ ...x, [v.slot]: e })),
  });
  const remove = useMutation({
    mutationFn: ({ path }: { slot: MyDocSlot; path: string }) => deleteMyDocument(path),
    onSuccess: (_d, v) => { setShown((s) => ({ ...s, [v.slot]: '' })); refresh(); },
    onError: (e, v) => setErrors((x) => ({ ...x, [v.slot]: e })),
  });

  const view = async (slot: MyDocSlot, path: string) => {
    try {
      const url = await signedLink(path);
      if (path.endsWith('.pdf')) {
        if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
        else await WebBrowser.openBrowserAsync(url);
      } else setShown((s) => ({ ...s, [slot]: url }));
    } catch (e) {
      setErrors((x) => ({ ...x, [slot]: e }));
    }
  };

  if (docs.isLoading) return <Loading />;

  return (
    <AdminPage title="My documents" subtitle="Your own licence and bank card, both sides. Private to you.">
      <Notice
        tone="error"
        text="Keep these private. Never share these photos, your card number, the code on the back or your PIN with anyone — not even someone who says they are from Lift Me or your bank. Only you can see this page: drivers, riders and other admins cannot."
      />
      <ErrorMessage error={docs.error} />
      {MY_DOC_SLOTS.map((s) => {
        const file = docs.data?.[s.key];
        const busy = (upload.isPending && upload.variables?.slot === s.key) || (remove.isPending && remove.variables?.slot === s.key);
        return (
          <Card key={s.key}>
            <Text style={[type.h3, { marginBottom: space.xs }]}>{s.title}</Text>
            <Text style={[type.small, { marginBottom: space.md }]}>
              {busy ? 'Saving…' : file ? `Uploaded ${file.uploadedAt ? formatDateTime(file.uploadedAt) : ''}` : 'Not uploaded yet. Use a clear, sharp photo with all four corners showing.'}
            </Text>
            {shown[s.key] ? (
              <Image
                source={{ uri: shown[s.key] }}
                accessibilityLabel={s.title}
                resizeMode="contain"
                style={{ width: '100%', maxWidth: 480, aspectRatio: 1.6, borderRadius: radius.md, backgroundColor: colors.ivory, marginBottom: space.md }}
              />
            ) : null}
            {file ? (
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', marginBottom: space.sm }}>
                {shown[s.key]
                  ? <Button small variant="outline" title="Hide" onPress={() => setShown((x) => ({ ...x, [s.key]: '' }))} />
                  : <Button small variant="dark" title="View" onPress={() => view(s.key, file.path)} />}
                <Button small variant="outline" title="Delete" disabled={busy}
                  onPress={() => confirm(`Delete ${s.title}?`, 'You can upload it again later.', () => remove.mutate({ slot: s.key, path: file.path }))} />
              </View>
            ) : null}
            <FilePickerButtons
              busy={upload.isPending || remove.isPending}
              onPicked={(f) => { setErrors((x) => ({ ...x, [s.key]: null })); upload.mutate({ slot: s.key, file: f }); }}
              onError={(e) => setErrors((x) => ({ ...x, [s.key]: e }))}
            />
            <View style={{ height: space.sm }} />
            <ErrorMessage error={errors[s.key]} />
          </Card>
        );
      })}
    </AdminPage>
  );
}
