import { RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "./state";
import { onBand, Text, useTheme } from "./ui";

/** A screen: a coloured band with the headline, the content, and an optional action that stays in reach. */
export function Page({ top, bottom, offline, children }: { top: React.ReactNode; bottom?: React.ReactNode; offline?: boolean; children: React.ReactNode }) {
  const t = useTheme();
  const inset = useSafeAreaInsets();
  const { budget, budgets, refresh } = useApp();
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} />} contentContainerStyle={{ paddingBottom: 28 }}>
        <View style={{ backgroundColor: t.band, paddingTop: inset.top + 14, paddingHorizontal: 16, paddingBottom: 24, gap: 8 }}>
          {budgets.length > 1 && <Text kind="small" color={onBand.mute}>{budget.personal ? "Personal budget" : `${budget.name}, shared`}</Text>}
          {top}
        </View>
        {offline && <View style={{ backgroundColor: t.soft, padding: 12, paddingHorizontal: 16 }}><Text kind="small" color={t.ink}>You’re offline. This is what was last saved on this phone.</Text></View>}
        <View style={{ padding: 16, gap: 26 }}>{children}</View>
      </ScrollView>
      {bottom && <View style={{ padding: 12, borderTopWidth: 1, borderColor: t.line }}>{bottom}</View>}
    </View>
  );
}
