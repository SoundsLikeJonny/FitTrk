import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Fonts, Radius } from '@/src/theme';

export function CoopBadge({ accessibilityLabel = 'Shared session' }: { accessibilityLabel?: string }) {
  return (
    <View style={styles.badge} accessibilityLabel={accessibilityLabel}>
      <Ionicons name="people" size={12} color={Colors.dark.mutedForeground} />
      <Text style={styles.text}>Shared</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    backgroundColor: Colors.dark.muted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  text: { fontSize: 10, fontFamily: Fonts.bodyMedium, color: Colors.dark.mutedForeground },
});
