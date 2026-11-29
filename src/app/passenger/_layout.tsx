import { Stack } from 'expo-router';
import { RoleGate } from '@/features/auth/RoleGate';
import { IncomingCallWatcher } from '@/features/calls/IncomingCallWatcher';
import { colors } from '@/theme';

export default function PassengerLayout() {
  return (
    <RoleGate role="passenger">
      <IncomingCallWatcher role="passenger" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ivory } }} />
    </RoleGate>
  );
}
