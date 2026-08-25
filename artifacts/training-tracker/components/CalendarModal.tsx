import React, { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { getLocalMidnight } from '@/lib/calendar';

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface CalendarModalProps {
  visible: boolean;
  selectedDate: Date;
  onSelect: (date: Date) => void;
  onClose: () => void;
}

export function CalendarModal({ visible, selectedDate, onSelect, onClose }: CalendarModalProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const today = getLocalMidnight();
  const [viewDate, setViewDate] = useState(getLocalMidnight(selectedDate));

  useEffect(() => {
    if (visible) setViewDate(getLocalMidnight(selectedDate));
  }, [selectedDate, visible]);

  const viewMonth = viewDate.getMonth();
  const viewYear = viewDate.getFullYear();

  const prevMonth = () => {
    setViewDate(new Date(viewYear, viewMonth - 1, 1));
  };

  const nextMonth = () => {
    setViewDate(new Date(viewYear, viewMonth + 1, 1));
  };

  const startOfMonth = new Date(viewYear, viewMonth, 1);
  const startDay = startOfMonth.getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const nextMonthDisabled = viewYear === today.getFullYear() && viewMonth === today.getMonth();

  const renderDays = () => {
    const cells = [];
    // empty cells before 1st
    for (let i = 0; i < startDay; i++) {
      cells.push(<View key={`empty-${i}`} style={styles.dayCell} />);
    }

    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(viewYear, viewMonth, i);
      const isFuture = d.getTime() > today.getTime();
      const isSelected = d.getTime() === getLocalMidnight(selectedDate).getTime();
      const isToday = d.getTime() === today.getTime();

      cells.push(
        <Pressable
          key={`day-${i}`}
          disabled={isFuture}
          onPress={() => {
            onSelect(d);
            onClose();
          }}
          style={({ pressed }) => [
            styles.dayCell,
            {
              backgroundColor: isSelected ? colors.primary : 'transparent',
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <View style={[
            styles.dayInner,
            isToday && !isSelected && { borderWidth: 1, borderColor: colors.primary }
          ]}>
            <Text
              style={[
                styles.dayText,
                {
                  color: isSelected
                    ? colors.primaryForeground
                    : isFuture
                    ? colors.mutedForeground
                    : colors.foreground,
                },
              ]}
            >
              {i}
            </Text>
          </View>
        </Pressable>
      );
    }
    return cells;
  };

  const monthName = viewDate.toLocaleString('default', { month: 'long' });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.5)' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.modalContent,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          <View style={styles.header}>
            <Pressable onPress={prevMonth} style={styles.navBtn}>
              <Feather name="chevron-left" size={24} color={colors.foreground} />
            </Pressable>
            <Text style={[styles.monthText, { color: colors.foreground }]}>
              {monthName} {viewYear}
            </Text>
            <Pressable
              onPress={nextMonth}
              disabled={nextMonthDisabled}
              style={[styles.navBtn, { opacity: nextMonthDisabled ? 0.3 : 1 }]}
            >
              <Feather name="chevron-right" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.daysHeader}>
            {DAYS.map((d) => (
              <Text key={d} style={[styles.dayHeaderText, { color: colors.mutedForeground }]}>
                {d}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>{renderDays()}</View>

          <Pressable
            onPress={() => {
              setViewDate(today);
              onSelect(today);
              onClose();
            }}
            style={({ pressed }) => [
              styles.todayBtn,
              {
                backgroundColor: colors.secondary,
                opacity: pressed ? 0.8 : 1,
              }
            ]}
          >
            <Text style={[styles.todayBtnText, { color: colors.foreground }]}>
              Jump to Today
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    padding: 20,
    paddingTop: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  navBtn: {
    padding: 8,
  },
  monthText: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
  },
  daysHeader: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  dayHeaderText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  dayInner: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: {
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
  todayBtn: {
    marginTop: 20,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  todayBtnText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
});
