import { Tabs } from 'expo-router';

import { TabBar } from '@/components/tab-bar';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: 'transparent' } }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarLabel: 'Home' }} />
      <Tabs.Screen name="fridge" options={{ title: 'My Fridge', tabBarLabel: 'Fridge' }} />
      <Tabs.Screen name="scan" options={{ title: 'Scan', tabBarLabel: 'Scan' }} />
      <Tabs.Screen name="meals" options={{ title: 'Meals', tabBarLabel: 'Meals' }} />
      <Tabs.Screen name="list" options={{ title: 'Shopping List', tabBarLabel: 'List' }} />
    </Tabs>
  );
}
