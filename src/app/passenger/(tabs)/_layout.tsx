import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import { useTabBarOptions } from '@/components/tabBar';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
// Outline when idle, filled when selected (both names written out so the web icon font keeps them).
const icon = (idle: IconName, active: IconName) =>
  function TabIcon({ color, size, focused }: { color: unknown; size: number; focused: boolean }) {
    return <Ionicons name={focused ? active : idle} color={color as string} size={size} />;
  };

export default function PassengerTabs() {
  const screenOptions = useTabBarOptions();
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('home-outline', 'home') }} />
      <Tabs.Screen name="rides" options={{ title: 'Activity', tabBarIcon: icon('time-outline', 'time') }} />
      <Tabs.Screen name="wallet" options={{ title: 'Wallet', tabBarIcon: icon('wallet-outline', 'wallet') }} />
      <Tabs.Screen name="services" options={{ title: 'Services', tabBarIcon: icon('grid-outline', 'grid') }} />
      <Tabs.Screen name="account" options={{ title: 'Profile', tabBarIcon: icon('person-outline', 'person') }} />
    </Tabs>
  );
}
