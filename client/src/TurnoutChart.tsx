import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatTurnout, turnoutBars, turnoutSummary, type HostStats } from './stats';
import { colors } from './theme';

const PLOT_HEIGHT = 72;
const STUB_HEIGHT = 4;
// Figma's 28% red tint is 1.62:1 on paper. This step of the same red clears 3:1 for non-text marks
// (checked with the dataviz palette validator).
const PAST_BAR = '#C97880';

type Props = {
  // null while the stats are loading: the card keeps its shape with empty bars.
  series: HostStats['turnout'] | null;
};

// Figma 10 "Turnout over time": six months, oldest on the left, the current month in full red.
export default function TurnoutChart({ series }: Props) {
  // Months are fixed when the data arrives, so a sheet left open past midnight keeps them aligned.
  const bars = useMemo(() => turnoutBars(series ?? []), [series]);
  const [selected, setSelected] = useState(bars.length - 1);
  const max = Math.max(0, ...bars.map((bar) => bar.value ?? 0));

  return (
    <View style={styles.card}>
      {/* The heading carries the text alternative: every month, in order. */}
      <View
        accessibilityLabel={series === null ? 'Turnout over time, loading' : turnoutSummary(bars)}
        accessibilityRole="header"
        accessible
        style={styles.heading}
      >
        <Text style={styles.title}>Turnout over time</Text>
        <Text style={styles.range}>Last 6 months</Text>
      </View>
      <View style={styles.plot}>
        {bars.map((bar, index) => {
          const empty = bar.value === null || bar.value === 0 || max === 0;
          const height = empty ? STUB_HEIGHT : Math.max(STUB_HEIGHT, ((bar.value ?? 0) / max) * PLOT_HEIGHT);
          const reading = bar.value === null ? 'no events' : `${formatTurnout(bar.value)} per event`;
          return (
            <Pressable
              accessibilityLabel={`${bar.label}${bar.current ? ', this month' : ''}: ${reading}`}
              accessibilityRole="button"
              disabled={series === null}
              key={bar.month}
              onPress={() => setSelected(index)}
              style={styles.column}
            >
              {/* Phones have no hover: tapping a bar shows its value. The current month starts selected. */}
              <Text style={[styles.value, (index !== selected || series === null) && styles.hidden]}>
                {bar.value === null ? 'None' : formatTurnout(bar.value)}
              </Text>
              {/* Only the bar area is fixed, so large text grows the labels instead of overlapping. */}
              <View style={styles.barArea}>
                <View
                  style={[
                    styles.bar,
                    { height },
                    empty ? styles.barEmpty : bar.current ? styles.barCurrent : styles.barPast,
                  ]}
                />
              </View>
              <Text style={[styles.month, bar.current && styles.monthCurrent]}>{bar.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.paper,
    borderColor: colors.divider,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  heading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  range: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 14,
  },
  plot: {
    flexDirection: 'row',
  },
  column: {
    alignItems: 'center',
    flex: 1,
    gap: 4,
  },
  barArea: {
    height: PLOT_HEIGHT,
    justifyContent: 'flex-end',
  },
  value: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  hidden: {
    opacity: 0,
  },
  bar: {
    borderRadius: 4,
    width: 33,
  },
  barPast: {
    backgroundColor: PAST_BAR,
  },
  barCurrent: {
    backgroundColor: colors.red,
  },
  barEmpty: {
    backgroundColor: colors.line,
  },
  month: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 14,
  },
  monthCurrent: {
    color: colors.ink,
    fontWeight: '700',
  },
});
