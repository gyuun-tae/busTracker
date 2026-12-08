import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import type { LabelInfo } from '@/api/types';
import { LabelColors, LabelText, labelColor, labelTitle, useColors } from '@/theme';

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>
  );
}

export function T({
  children,
  style,
  sub,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  sub?: boolean;
  numberOfLines?: number;
}) {
  const c = useColors();
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: sub ? c.sub : c.text, fontSize: sub ? 13 : 15 }, style]}>
      {children}
    </Text>
  );
}

/** Colored label chip. AI-predicted labels are hollow (white fill, colored border and text) + "예측". */
export function LabelChip({ info, size = 'md' }: { info: LabelInfo | undefined; size?: 'sm' | 'md' }) {
  const predicted = info?.source === 'predicted' && !!info.label;
  const color = labelColor(info);
  return (
    <View
      style={[
        styles.chip,
        size === 'sm' && styles.chipSm,
        { backgroundColor: predicted ? '#FFFFFF' : color, borderColor: color },
      ]}>
      <Text style={[styles.chipText, size === 'sm' && styles.chipTextSm, predicted && { color }]}>{labelTitle(info)}</Text>
    </View>
  );
}

export function Legend({ compact }: { compact?: boolean }) {
  const c = useColors();
  const items: [string, string][] = [
    [LabelColors.early, LabelText.early],
    [LabelColors.ontime, LabelText.ontime],
    [LabelColors.late, LabelText.late],
    [LabelColors.none, LabelText.none],
  ];
  return (
    <View style={[styles.legend, compact && { paddingVertical: 4 }]}>
      {items.map(([color, text]) => (
        <View key={text} style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <Text style={{ color: c.text, fontSize: 12 }}>{text}</Text>
        </View>
      ))}
      <View style={styles.legendItem}>
        <View style={[styles.dot, styles.dotPredicted]} />
        <Text style={{ color: c.sub, fontSize: 12 }}>속이 빈 표시 = AI 예측</Text>
      </View>
    </View>
  );
}

export function Star({ on, onPress, size = 22 }: { on: boolean; onPress: () => void; size?: number }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={on ? '즐겨찾기 해제' : '즐겨찾기 추가'}>
      <Text style={{ fontSize: size, color: on ? c.star : c.sub, lineHeight: size + 4 }}>{on ? '★' : '☆'}</Text>
    </Pressable>
  );
}

export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
}) {
  const c = useColors();
  return (
    <View style={[styles.seg, { backgroundColor: c.dark ? '#1F2633' : '#E5E7EB' }]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            style={[styles.segItem, on && { backgroundColor: c.card }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}>
            <Text style={{ color: on ? c.text : c.sub, fontWeight: on ? '700' : '500' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Loading({ text = '불러오는 중…' }: { text?: string }) {
  const c = useColors();
  return (
    <View style={styles.center}>
      <ActivityIndicator color={c.accent} />
      <Text style={{ color: c.sub, marginTop: 8 }}>{text}</Text>
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const c = useColors();
  return (
    <View style={styles.center}>
      <Text style={{ color: c.text, fontWeight: '700', marginBottom: 6 }}>불러오지 못했습니다</Text>
      <Text style={{ color: c.sub, textAlign: 'center', marginBottom: 12 }}>{error.message}</Text>
      {onRetry && (
        <Pressable onPress={onRetry} style={[styles.btn, { backgroundColor: c.accent }]}>
          <Text style={{ color: '#fff', fontWeight: '700' }}>다시 시도</Text>
        </Pressable>
      )}
    </View>
  );
}

export function HeaderButton({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={8} style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
      <Text style={{ color: c.accent, fontSize: 16, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** 새로고침: polls the bus data source right away (otherwise the screen refreshes every minute) */
export function RefreshButton({ loading, onPress }: { loading: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={loading ? undefined : onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="새로고침"
      style={{ paddingHorizontal: 8, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {loading ? <ActivityIndicator size="small" color={c.accent} /> : <Text style={{ color: c.accent, fontSize: 17 }}>↻</Text>}
      <Text style={{ color: c.accent, fontSize: 15, fontWeight: '600' }}>새로고침</Text>
    </Pressable>
  );
}

/** search field with a ✕ that clears everything typed at once */
export function SearchBox({
  value,
  onChangeText,
  placeholder,
  loading,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  loading?: boolean;
}) {
  const c = useColors();
  return (
    <View style={[styles.searchBox, { backgroundColor: c.input, borderColor: c.border }]}>
      <Text style={{ color: c.sub }}>🔍</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.sub}
        style={[styles.searchInput, { color: c.text }]}
        autoCorrect={false}
        returnKeyType="search"
      />
      {loading && <ActivityIndicator size="small" color={c.accent} />}
      {value.length > 0 && (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="검색어 지우기"
          style={[styles.clearBtn, { backgroundColor: c.sub }]}>
          <Text style={{ color: c.card, fontSize: 12, fontWeight: '800', lineHeight: 14 }}>✕</Text>
        </Pressable>
      )}
    </View>
  );
}

export const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 16, minWidth: 0 },
  clearBtn: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1.5,
    alignSelf: 'flex-start',
  },
  chipSm: { paddingHorizontal: 6, paddingVertical: 1 },
  chipText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  chipTextSm: { fontSize: 11 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotPredicted: { borderWidth: 3, borderColor: '#6B7280', backgroundColor: '#FFFFFF' },
  seg: { flexDirection: 'row', borderRadius: 10, padding: 3 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  btn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10 },
});
