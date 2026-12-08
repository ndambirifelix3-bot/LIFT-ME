import Ionicons from '@expo/vector-icons/Ionicons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Header, Input, Loading, Screen } from '@/components';
import { PhotoTips } from '@/features/driver/PhotoTips';
import { docState, docStateLabel, parseIsoDate } from '@/features/driver/docExpiry';
import { useAuth } from '@/features/auth/AuthProvider';
import { FilePickerButtons } from '@/features/driver/FilePickerButtons';
import { useMyDriver } from '@/features/driver/hooks';
import { uploadDriverFile, type PickedFile } from '@/features/driver/upload';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { colors, space, type } from '@/theme';

export default function DriverDocuments() {
  const { session } = useAuth();
  const me = useMyDriver(session?.user.id);
  const qc = useQueryClient();
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  // Expiry dates typed on this screen (year-month-day), per document type.
  const [dates, setDates] = useState<Record<string, string>>({});
  const saveDate = useMutation({
    mutationFn: async ({ id, iso }: { code: string; id: string; iso: string }) => {
      const { error } = await supabase.from('driver_documents').update({ expires_on: iso }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      setDates((x) => ({ ...x, [v.code]: '' }));
      qc.invalidateQueries({ queryKey: ['my-driver'] });
    },
    onError: (e, v) => setErrors((x) => ({ ...x, [v.code]: e })),
  });

  const upload = useMutation({
    mutationFn: async ({ code, file }: { code: string; file: PickedFile }) => {
      const uid = session!.user.id;
      const expiresOn = parseIsoDate(dates[code] ?? '');
      const existing = me.data?.documents.find((d) => d.doc_type === code);
      const path = await uploadDriverFile(uid, code, file);
      if (existing) {
        const { error } = await supabase
          .from('driver_documents')
          .update({ file_path: path, mime_type: file.mime, uploaded_at: new Date().toISOString(), ...(expiresOn ? { expires_on: expiresOn } : {}) })
          .eq('id', existing.id);
        if (error) throw error;
        await supabase.storage.from('driver-documents').remove([existing.file_path]);
      } else {
        const { error } = await supabase.from('driver_documents').insert({ driver_id: uid, doc_type: code, file_path: path, mime_type: file.mime, expires_on: expiresOn });
        if (error) throw error;
      }
    },
    onSuccess: (_d, v) => {
      setDates((x) => ({ ...x, [v.code]: '' }));
      qc.invalidateQueries({ queryKey: ['my-driver'] });
    },
    onError: (e, v) => setErrors((x) => ({ ...x, [v.code]: e })),
  });

  if (me.isLoading || !me.data) return <Loading />;
  const { documents, documentTypes } = me.data;

  return (
    <Screen>
      <Header title="Documents" subtitle="Photos or PDFs, up to 10 MB each." back />
      <PhotoTips />
      {documentTypes.map((t) => {
        const doc = documents.find((d) => d.doc_type === t.code);
        const busy = upload.isPending && upload.variables?.code === t.code;
        return (
          <Card key={t.code}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs }}>
              <Ionicons name={doc ? 'checkmark-circle' : 'document-outline'} size={22} color={doc ? colors.success : colors.secondary} />
              <Text style={[type.h3, { flex: 1 }]}>{t.name}{t.required ? '' : ' (optional)'}</Text>
            </View>
            <Text style={[type.small, { marginBottom: space.md }]}>
              {busy ? 'Uploading…' : doc ? `Uploaded ${formatDateTime(doc.uploaded_at)}` : t.description}
              {!doc && /national_id|drivers_license|driving_licence/.test(t.code) ? ' Photo must be sharp, with no glare, and your name, number and photo easy to read.' : ''}
              {doc && t.has_expiry ? ` · ${docStateLabel(docState(doc, t), doc.expires_on)}` : ''}
            </Text>
            {t.has_expiry ? (
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <Input
                    label={doc?.expires_on ? 'Change expiry date (year-month-day)' : 'Expiry date on the document (year-month-day)'}
                    placeholder="2027-03-31"
                    value={dates[t.code] ?? ''}
                    onChangeText={(x) => setDates((d) => ({ ...d, [t.code]: x }))}
                    keyboardType="numbers-and-punctuation"
                    error={dates[t.code] && !parseIsoDate(dates[t.code]) ? 'Use year-month-day, e.g. 2027-03-31' : undefined}
                  />
                </View>
                {doc ? (
                  <Button
                    title="Save date"
                    small
                    variant="dark"
                    disabled={!parseIsoDate(dates[t.code] ?? '')}
                    loading={saveDate.isPending && saveDate.variables?.code === t.code}
                    onPress={() => saveDate.mutate({ code: t.code, id: doc.id, iso: parseIsoDate(dates[t.code] ?? '')! })}
                    style={{ marginBottom: space.md }}
                  />
                ) : null}
              </View>
            ) : null}
            <FilePickerButtons
              busy={upload.isPending}
              onPicked={(file) => {
                setErrors((x) => ({ ...x, [t.code]: null }));
                upload.mutate({ code: t.code, file });
              }}
              onError={(e) => setErrors((x) => ({ ...x, [t.code]: e }))}
            />
            <View style={{ height: space.sm }} />
            <ErrorMessage error={errors[t.code]} />
          </Card>
        );
      })}
    </Screen>
  );
}

