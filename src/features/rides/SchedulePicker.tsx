import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius, space, type } from '@/theme';
import { dayLabel, scheduleDays, timeLabel, timeSlots } from './schedule';

type Props = {
  /** null = ride now. */
  value: Date | null;
  onChange: (v: Date | null) => void;
};

/** "Now" or "Later" with a day and a time (every 15 minutes, 30 min to 7 days ahead). */
export function SchedulePicker({ value, onChange }: Props) {
  const [now] = useState(() => new Date());
  const days = useMemo(() => scheduleDays(now), [now]);
  const [day, setDay] = useState<Date>(days[0]);
  const slots = useMemo(() => timeSlots(day, now), [day, now]);

  const pickDay = (d: Date) => {
    setDay(d);
    const s = timeSlots(d, now);
    // Keep the same clock time on the new day if possible.
    const same = value && s.find((x) => x.getHours() === value.getHours() && x.getMinutes() === value.getMinutes());
    onChange(same ?? s[0] ?? null);
  };

  return (
    <View>
      <View style={styles.segment}>
        {[{ k: 'now', label: 'Now' }, { k: 'later', label: 'Later' }].map((o) => {
          const on = (o.k === 'later') === !!value;
          return (
            <Pressable
              key={o.k}
              onPress={() => (o.k === 'now' ? onChange(null) : onChange(value ?? timeSlots(day, now)[0] ?? null))}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.segBtn, on && styles.segOn]}
            >
              <Text style={[styles.segText, on && { color: colors.white }]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {value ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {days.map((d) => {
              const on = d.toDateString() === day.toDateString();
              return (
                <Pressable key={d.toISOString()} onPress={() => pickDay(d)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{dayLabel(d, now)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {slots.map((t) => {
              const on = value.getTime() === t.getTime();
              return (
                <Pressable key={t.toISOString()} onPress={() => onChange(t)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[styles.chip, on && styles.chipOn]}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{timeLabel(t)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={[type.small, { marginTop: space.xs }]}>
            The price is fixed now. We start looking for a driver about 15 minutes before pickup and notify you. Free to cancel until then.
          </Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', backgroundColor: colors.white, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, padding: 3, alignSelf: 'flex-start' },
  segBtn: { paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.pill, minWidth: 80, alignItems: 'center' },
  segOn: { backgroundColor: colors.black },
  segText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  chips: { gap: space.sm, paddingVertical: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chipOn: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.brandBg },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  chipTextOn: { color: colors.text },
});
