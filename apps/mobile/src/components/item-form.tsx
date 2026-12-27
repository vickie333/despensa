import { NAME_MAX, QTY_MAX, UNITS } from '@despensa/shared';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { toIsoDate } from '@/domain/expiry';
import type { Category, PantryItem, Unit } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

import { Button, Text, useInputStyle } from './ui';

const CATEGORIES: [Category, string][] = [
  ['produce', 'Produce'],
  ['dairy', 'Dairy'],
  ['protein', 'Protein'],
  ['grains', 'Grains'],
  ['bakery', 'Bakery'],
  ['pantry', 'Pantry'],
  ['other', 'Other'],
];
const QUANTITY_RANGE_ERROR = `Enter a number from 0 to ${QTY_MAX}.`;
const EXPIRY_SHORTCUTS: [string, number | null][] = [
  ['3 days', 3],
  ['1 week', 7],
  ['1 month', 30],
  ['None', null],
];

export type ItemDraft = Omit<PantryItem, 'id' | 'updatedAt'>;

export interface FormErrors {
  name?: string;
  quantity?: string;
  minQuantity?: string;
  expiresOn?: string;
}

/** "2026-02-30" matches the pattern but isn't a real day. */
function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The limits come from the Firestore rules: a value outside them would never sync. */
function isQuantityInRange(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= QTY_MAX;
}

export function validateItem(fields: { name: string; quantity: string; minQuantity: string; expiresOn: string }) {
  const errors: FormErrors = {};
  const quantity = Number(fields.quantity.replace(',', '.'));
  const minQuantity = fields.minQuantity.trim() === '' ? 0 : Number(fields.minQuantity.replace(',', '.'));
  if (!fields.name.trim()) errors.name = 'Enter a name.';
  if (!isQuantityInRange(quantity)) errors.quantity = QUANTITY_RANGE_ERROR;
  if (!isQuantityInRange(minQuantity)) errors.minQuantity = QUANTITY_RANGE_ERROR;
  const date = fields.expiresOn.trim();
  if (date && !isRealDate(date)) {
    errors.expiresOn = 'Use the format YYYY-MM-DD.';
  }
  return { errors, quantity, minQuantity, expiresOn: date || null };
}

interface Props {
  initial?: PantryItem;
  submitLabel: string;
  onSubmit: (draft: ItemDraft) => Promise<void>;
  onDelete?: () => void;
}

export function ItemForm({ initial, submitLabel, onSubmit, onDelete }: Props) {
  const theme = useTheme();
  const [name, setName] = useState(initial?.name ?? '');
  const [quantity, setQuantity] = useState(String(initial?.quantity ?? 1));
  const [minQuantity, setMinQuantity] = useState(String(initial?.minQuantity ?? 0));
  const [unit, setUnit] = useState<Unit>(initial?.unit ?? 'un');
  const [category, setCategory] = useState<Category>(initial?.category ?? 'other');
  const [expiresOn, setExpiresOn] = useState(initial?.expiresOn ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);

  const inputStyle = useInputStyle();

  const submit = async () => {
    const result = validateItem({ name, quantity, minQuantity, expiresOn });
    setErrors(result.errors);
    if (Object.keys(result.errors).length > 0) return;
    setSaving(true);
    try {
      await onSubmit({
        name: name.trim(),
        category,
        unit,
        quantity: result.quantity,
        minQuantity: result.minQuantity,
        expiresOn: result.expiresOn,
      });
    } finally {
      setSaving(false);
    }
  };

  const setExpiryIn = (days: number | null) => {
    if (days === null) return setExpiresOn('');
    const date = new Date();
    date.setDate(date.getDate() + days);
    setExpiresOn(toIsoDate(date));
  };

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Field label="Name" error={errors.name}>
        <TextInput
          value={name}
          onChangeText={setName}
          maxLength={NAME_MAX}
          style={inputStyle}
          testID="item-name"
          accessibilityLabel="Name"
        />
      </Field>

      <View style={styles.row}>
        <Field label="Quantity" error={errors.quantity} style={styles.flex}>
          <TextInput
            value={quantity}
            onChangeText={setQuantity}
            keyboardType="decimal-pad"
            style={inputStyle}
            testID="item-quantity"
            accessibilityLabel="Quantity"
          />
        </Field>
        <Field label="Keep at least" error={errors.minQuantity} style={styles.flex}>
          <TextInput
            value={minQuantity}
            onChangeText={setMinQuantity}
            keyboardType="decimal-pad"
            style={inputStyle}
            accessibilityLabel="Minimum quantity to keep at home"
          />
        </Field>
      </View>

      <Field label="Unit">
        <Choices options={UNITS.map((u) => [u, u])} value={unit} onChange={setUnit} />
      </Field>

      <Field label="Expires on" error={errors.expiresOn}>
        <TextInput
          value={expiresOn}
          onChangeText={setExpiresOn}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={theme.textSecondary}
          style={inputStyle}
          accessibilityLabel="Expiry date, format year month day"
        />
        <Choices
          options={EXPIRY_SHORTCUTS.map(([label]) => [label, label])}
          value={null}
          onChange={(label) => setExpiryIn(EXPIRY_SHORTCUTS.find(([l]) => l === label)![1])}
        />
      </Field>

      <Field label="Category">
        <Choices options={CATEGORIES} value={category} onChange={setCategory} />
      </Field>

      <Button label={submitLabel} loading={saving} onPress={() => void submit()} testID="item-save" />
      {onDelete && <Button kind="danger" label="Delete" onPress={onDelete} />}
    </ScrollView>
  );
}

function Field({
  label,
  error,
  style,
  children,
}: {
  label: string;
  error?: string;
  style?: object;
  children: React.ReactNode;
}) {
  return (
    <View style={[styles.field, style]}>
      <Text variant="caption">{label}</Text>
      {children}
      {error && (
        <Text variant="caption" color="danger" accessibilityRole="alert">
          {error}
        </Text>
      )}
    </View>
  );
}

function Choices<T extends string>({
  options,
  value,
  onChange,
}: {
  options: [T, string][];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.choices}>
      {options.map(([key, label]) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            hitSlop={{ top: 4, bottom: 4 }}
            style={[
              styles.choice,
              {
                backgroundColor: selected ? theme.accentSoft : theme.surface,
                borderColor: selected ? theme.brand : theme.controlBorder,
              },
            ]}>
            <Text
              variant="secondary"
              style={{ color: selected ? theme.accentText : theme.text }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
  row: { flexDirection: 'row', gap: Spacing.md },
  flex: { flex: 1 },
  field: { gap: Spacing.xs },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  choice: {
    minHeight: 40,
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
  },
});
