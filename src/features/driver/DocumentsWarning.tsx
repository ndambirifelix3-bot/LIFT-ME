import { router } from 'expo-router';
import { Text } from 'react-native';
import { Button, Card } from '@/components';
import { colors, space, type } from '@/theme';
import type { Tables } from '@/types/database';
import { docState, formatIsoDate } from './docExpiry';

/** Driver Home: a document has expired, is about to, or still needs its expiry date. */
export function DocumentsWarning({ documents, documentTypes }: { documents: Tables<'driver_documents'>[]; documentTypes: Tables<'document_types'>[] }) {
  const rows = documentTypes
    .filter((t) => t.has_expiry)
    .map((t) => {
      const doc = documents.find((d) => d.doc_type === t.code);
      return { t, doc, s: docState(doc, t) };
    });
  const expired = rows.filter((r) => r.s.state === 'expired' || (r.s.state === 'missing' && r.t.required));
  const soon = rows.filter((r) => r.s.state === 'soon');
  const noDate = rows.filter((r) => r.s.state === 'no_date');
  if (!expired.length && !soon.length && !noDate.length) return null;

  const [title, text] = expired.length
    ? ['Upload your new document to drive', `Expired or missing: ${expired.map((r) => r.t.name).join(', ')}. You can't go online until it's updated.`]
    : soon.length
      ? ['A document expires soon', soon.map((r) => `${r.t.name}: ${formatIsoDate(r.doc!.expires_on!)}`).join(' · ')]
      : ['Add your document expiry dates', `So we can remind you before they expire: ${noDate.map((r) => r.t.name).join(', ')}.`];

  return (
    <Card style={expired.length ? { borderColor: colors.error, borderWidth: 2 } : { backgroundColor: colors.brandBg, borderColor: colors.brandBg }}>
      <Text style={type.h3}>{title}</Text>
      <Text style={[type.body, { marginVertical: space.sm }]}>{text}</Text>
      <Button title="My documents" variant="dark" small onPress={() => router.push('/driver/documents')} />
    </Card>
  );
}
