import Ionicons from '@expo/vector-icons/Ionicons';
import * as Location from 'expo-location';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/components';
import { pickFromCamera, pickFromGallery, type PickedFile } from '@/features/driver/upload';
import { friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { colors, fonts, radius, space, type } from '@/theme';

export type ProofKind = 'pickup' | 'dropoff';
type Result = { ok: boolean; reason?: string; attempts_left?: number; distance_m?: number };

const MAX_BYTES = 10 * 1024 * 1024; // must match the delivery-proofs bucket

/** Plain words for each refusal from confirm_pickup / confirm_dropoff. */
export function proofMessage(r: Result, kind: ProofKind): string {
  switch (r.reason) {
    case 'photo_needed': return 'Take a photo first.';
    case 'no_location': return 'We can’t see your location. Turn on location for Lift Me and try again.';
    case 'too_far':
      return `You seem to be ${r.distance_m ? `${(r.distance_m / 1000).toFixed(1)} km` : 'far'} from the ${kind === 'pickup' ? 'pickup' : 'drop-off'}. Go to the right place, then try again.`;
    case 'not_sealed': return 'Check the bag is sealed (sticker, staple or tape), then tick the box.';
    case 'too_many_attempts': return 'Too many wrong codes. Please contact Lift Me support (Account → Help).';
    case 'wrong_pin':
    case 'wrong_code':
      return `That code is not right. ${r.attempts_left ?? 0} ${r.attempts_left === 1 ? 'try' : 'tries'} left.`;
    default: return 'Something went wrong. Please try again.';
  }
}

/** Where the phone is right now (fresh GPS), or null and the server uses the last live location. */
async function hereNow(): Promise<{ lat: number; lng: number } | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const p = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
    ]);
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

/**
 * Courier: proof at pickup or drop-off. A photo (saved privately for this delivery), GPS at the right place,
 * a sealed bag for food, and the code when one is needed. The server checks every part again.
 */
export function ProofStep({ rideId, service, kind, codeLabel, onDone }: {
  rideId: string;
  service: 'delivery' | 'food';
  kind: ProofKind;
  /** e.g. "Ride PIN" (package pickup) or "Delivery code"; null when no code is needed. */
  codeLabel: string | null;
  onDone: () => void;
}) {
  const food = service === 'food';
  const [photo, setPhoto] = useState<{ uri: string; path: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sealed, setSealed] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const take = async (from: 'camera' | 'gallery') => {
    setMessage(null);
    let file: PickedFile | null = null;
    try {
      file = from === 'camera' ? await pickFromCamera() : await pickFromGallery();
      if (!file) return;
      if (file.mime === 'application/pdf') throw new Error('Please take a photo.');
      setUploading(true);
      const body = await (await fetch(file.uri)).arrayBuffer();
      if (body.byteLength > MAX_BYTES) throw new Error('That photo is too big. Please take it again.');
      const path = `${rideId}/${kind}-${Date.now()}.${file.ext}`;
      const { error } = await supabase.storage.from('delivery-proofs').upload(path, body, { contentType: file.mime, upsert: false });
      if (error) throw error;
      setPhoto({ uri: file.uri, path });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : friendlyError(e));
    } finally {
      setUploading(false);
    }
  };

  const ready = !!photo && (!food || kind !== 'pickup' || sealed) && (!codeLabel || code.length === 4);

  const submit = async () => {
    if (!photo || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const at = await hereNow();
      const geo = { p_lat: at?.lat, p_lng: at?.lng };
      const { data, error } = kind === 'pickup'
        ? await supabase.rpc('confirm_pickup', { p_ride_id: rideId, p_photo_path: photo.path, p_sealed: sealed, p_pin: codeLabel ? code : undefined, ...geo })
        : await supabase.rpc('confirm_dropoff', { p_ride_id: rideId, p_photo_path: photo.path, p_code: codeLabel ? code : undefined, ...geo });
      if (error) throw new Error(friendlyError(error));
      const res = data as unknown as Result;
      if (res.ok) onDone();
      else {
        if (res.reason === 'wrong_pin' || res.reason === 'wrong_code') setCode('');
        setMessage(proofMessage(res, kind));
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const title = kind === 'pickup' ? (food ? 'Collect the order' : 'Collect the package') : 'Hand it over';
  const steps = kind === 'pickup'
    ? food
      ? ['Give the order number at the counter.', 'Check it’s the right order and the bag is sealed.', 'Take a clear photo of the sealed bag (receipt showing if you can).']
      : ['Get the package from the sender.', 'Take a clear photo of the package.', 'Ask the sender for their 4-digit PIN.']
    : codeLabel
      ? ['Hand the order to the customer or receiver.', 'Take a photo of the hand-over or the order at the door.', 'Ask them for their 4-digit delivery code.']
      : ['Leave the order at the door as the customer asked.', 'Take a photo showing the order at the door (door number visible).'];

  return (
    <View style={styles.box}>
      <Text style={type.h3}>{title}</Text>
      {steps.map((s, i) => (
        <Text key={s} style={[type.small, { color: colors.text, marginTop: 2 }]}>{i + 1}. {s}</Text>
      ))}

      <View style={styles.photoRow}>
        {photo ? (
          <Image source={{ uri: photo.uri }} style={styles.photo} accessibilityLabel={`${kind === 'pickup' ? 'Pickup' : 'Drop-off'} photo`} />
        ) : (
          <View style={[styles.photo, styles.photoEmpty]}>
            <Ionicons name="camera-outline" size={28} color={colors.secondary} />
          </View>
        )}
        <View style={{ flex: 1, gap: space.sm }}>
          <Button small title={photo ? 'Retake photo' : 'Take photo'} onPress={() => take('camera')} loading={uploading} />
          <Button small variant="ghost" title="Choose from gallery" onPress={() => take('gallery')} disabled={uploading} />
        </View>
      </View>

      {food && kind === 'pickup' ? (
        <Pressable
          onPress={() => setSealed((v) => !v)}
          style={styles.check}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: sealed }}
          accessibilityLabel="The bag is sealed"
        >
          <View style={[styles.tickBox, sealed && styles.tickOn]}>{sealed ? <Ionicons name="checkmark" size={16} color={colors.white} /> : null}</View>
          <Text style={[type.body, { flex: 1 }]}>The bag is sealed and I checked it’s the right order</Text>
        </Pressable>
      ) : null}

      {codeLabel ? (
        <View style={{ marginTop: space.md }}>
          <Text style={type.label}>{codeLabel}</Text>
          <TextInput
            value={code}
            onChangeText={(t) => { setCode(t.replace(/\D/g, '').slice(0, 4)); setMessage(null); }}
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={4}
            placeholder="• • • •"
            placeholderTextColor={colors.secondary}
            style={styles.code}
            accessibilityLabel={`${codeLabel}, 4 digits`}
          />
        </View>
      ) : null}

      {message ? <Text style={styles.error} accessibilityLiveRegion="polite">{message}</Text> : null}
      <Button
        title={kind === 'pickup' ? 'Confirm pickup' : 'Complete delivery'}
        onPress={submit}
        loading={busy}
        disabled={!ready}
        style={{ marginTop: space.md }}
      />
      <Text style={[type.small, { marginTop: space.sm, textAlign: 'center' }]}>
        Your location is checked, and the photo is shared with the customer as proof.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.brand, padding: space.lg, marginBottom: space.sm },
  photoRow: { flexDirection: 'row', gap: space.md, alignItems: 'center', marginTop: space.md },
  photo: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.ivory },
  photoEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md },
  tickBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  code: {
    marginTop: space.xs, height: 56, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.ivory,
    fontFamily: fonts.bold, fontSize: 26, letterSpacing: 12, textAlign: 'center', color: colors.text,
  },
  error: { fontFamily: fonts.medium, fontSize: 14, color: colors.error, marginTop: space.sm, textAlign: 'center' },
});
