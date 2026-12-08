import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, ErrorMessage, Header, Input, Loading, Notice, Pill, Screen } from '@/components';
import { useAuth } from '@/features/auth/AuthProvider';
import { docState, docStateLabel, parseIsoDate } from '@/features/driver/docExpiry';
import { FilePickerButtons } from '@/features/driver/FilePickerButtons';
import { PhotoTips } from '@/features/driver/PhotoTips';
import { useMyDriver } from '@/features/driver/hooks';
import { uploadDriverFile, type PickedFile } from '@/features/driver/upload';
import { supabase } from '@/lib/supabase';
import type { Tables } from '@/types/database';
import { space, type } from '@/theme';

type Doc = Tables<'driver_documents'>;
type DocType = Tables<'document_types'>;

/** Approved drivers: see when each document expires, add a missing date, upload a renewed copy. */
export default function MyDocuments() {
  const { session } = useAuth();
  const me = useMyDriver(session?.user.id);
  if (me.isLoading || !me.data) return <Loading />;
  const { documents, documentTypes } = me.data;
  return (
    <Screen onRefresh={() => me.refetch()} refreshing={me.isRefetching}>
      <Header title="My documents" subtitle="Keep them up to date to keep driving." back />
      <Notice text="We remind you 14 days and 3 days before a document expires. With an expired document you can't go online until you upload the new one." />
      <PhotoTips />
      {documentTypes.map((t) => (
        <DocCard key={t.code} type={t} doc={documents.find((d) => d.doc_type === t.code)} />
      ))}
    </Screen>
  );
}

function DocCard({ type: t, doc }: { type: DocType; doc?: Doc }) {
  const { session } = useAuth();
  const qc = useQueryClient();
  const s = docState(doc, t);
  const [renewing, setRenewing] = useState(false);
  const [date, setDate] = useState('');
  const iso = parseIsoDate(date);
  const refresh = () => qc.invalidateQueries({ queryKey: ['my-driver'] });

  const saveDate = useMutation({
    mutationFn: async () => {
      if (!iso) throw new Error('Enter the date like 2027-03-31 (year-month-day).');
      const { error } = await supabase.rpc('set_my_document_expiry', { p_doc_type: t.code, p_expires_on: iso });
      if (error) throw error;
    },
    onSuccess: () => { setDate(''); refresh(); },
  });
  const renew = useMutation({
    mutationFn: async (file: PickedFile) => {
      if (!iso) throw new Error('First enter the new expiry date (year-month-day).');
      const path = await uploadDriverFile(session!.user.id, `renewal-${t.code}`, file);
      const { error } = await supabase.rpc('renew_driver_document', { p_doc_type: t.code, p_file_path: path, p_mime_type: file.mime, p_expires_on: iso });
      if (error) throw error;
    },
    onSuccess: () => { setDate(''); setRenewing(false); refresh(); },
  });

  const tone = s.state === 'expired' || s.state === 'missing' ? 'bad' : s.state === 'soon' || s.state === 'no_date' ? 'wait' : 'good';
  const dateInput = (
    <Input
      label="Expiry date on the document (year-month-day)"
      placeholder="2027-03-31"
      value={date}
      onChangeText={setDate}
      keyboardType="numbers-and-punctuation"
      error={date && !iso ? 'Use year-month-day, e.g. 2027-03-31' : undefined}
    />
  );

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm }}>
        <Text style={[type.h3, { flexShrink: 1 }]}>{t.name}</Text>
        <Pill text={docStateLabel(s, doc?.expires_on)} tone={tone} />
      </View>
      {doc?.needs_review ? <Text style={[type.small, { marginBottom: space.sm }]}>Lift Me will check this document.</Text> : null}

      {t.has_expiry && s.state === 'no_date' ? (
        <>
          {dateInput}
          <ErrorMessage error={saveDate.error} />
          <Button title="Save date" small variant="dark" onPress={() => saveDate.mutate()} loading={saveDate.isPending} disabled={!iso} />
        </>
      ) : null}

      {t.has_expiry && s.state !== 'no_date' ? (
        renewing || s.state === 'expired' || s.state === 'missing' ? (
          <>
            <Text style={[type.small, { marginBottom: space.sm }]}>Enter the new expiry date, then take a photo of the new document or choose a file.</Text>
            {dateInput}
            <ErrorMessage error={renew.error} />
            {renew.isPending ? <Text style={type.small}>Uploading…</Text> : null}
            <FilePickerButtons busy={renew.isPending || !iso} onPicked={(f) => renew.mutate(f)} onError={() => undefined} />
          </>
        ) : (
          <Button title="Upload renewed document" small variant="outline" onPress={() => setRenewing(true)} />
        )
      ) : null}
      {!t.has_expiry && s.state === 'missing' ? (
        <Text style={type.small}>Missing. Please contact Lift Me support to add it.</Text>
      ) : null}
    </Card>
  );
}
