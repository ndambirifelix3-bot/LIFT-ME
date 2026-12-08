import { View } from 'react-native';
import { Button } from '@/components';
import { space } from '@/theme';
import { pickFromCamera, pickFromGallery, pickPdf, type PickedFile } from './upload';

/** Take photo / choose from gallery / PDF buttons. */
export function FilePickerButtons({ onPicked, onError, allowPdf = true, busy }: {
  onPicked: (f: PickedFile) => void; onError: (e: unknown) => void; allowPdf?: boolean; busy?: boolean;
}) {
  const run = (fn: () => Promise<PickedFile | null>) => async () => {
    try {
      const f = await fn();
      if (f) onPicked(f);
    } catch (e) {
      onError(e);
    }
  };
  return (
    <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
      {/* On a phone browser "Take photo" opens the camera straight away. */}
      <Button small title="Take photo" variant="dark" onPress={run(pickFromCamera)} disabled={busy} />
      <Button small title="Choose from gallery" variant="outline" onPress={run(pickFromGallery)} disabled={busy} />
      {allowPdf ? <Button small title="PDF" variant="outline" onPress={run(pickPdf)} disabled={busy} /> : null}
    </View>
  );
}
