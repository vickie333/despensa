import { NAME_MAX, QTY_MAX, UNITS } from '@despensa/shared';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Radius, Spacing } from '@/constants/theme';
import { toIsoDate } from '@/domain/expiry';
import { parseQuantity, stepFor, stepText } from '@/domain/quantity';
import type { Category, PantryItem, Unit } from '@/domain/types';
import { useTheme } from '@/hooks/use-theme';

import { ProductArt } from './product-art';
import { Stepper } from './stepper';
import { Button, Input, Text, TOUCH_TARGET } from './ui';

const CATEGORIES: [Category, string][] = [
  ['produce', 'Produce'],
  ['dairy', 'Dairy'],
  ['protein', 'Protein'],
  ['grains', 'Grains'],
  ['bakery', 'Bakery'],
  ['pantry', 'Pantry'],
  ['other', 'Other'],
];
/** Width of a quantity input at the normal text size. */
const NUMBER_WIDTH = 100;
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
  const quantity = parseQuantity(fields.quantity);
  const minQuantity = fields.minQuantity.trim() === '' ? 0 : parseQuantity(fields.minQuantity);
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
}

export function ItemForm({ initial, submitLabel, onSubmit }: Props) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(initial?.name ?? '');
  const [quantity, setQuantity] = useState(String(initial?.quantity ?? 1));
  const [minQuantity, setMinQuantity] = useState(String(initial?.minQuantity ?? 0));
  const [unit, setUnit] = useState<Unit>(initial?.unit ?? 'un');
  const [category, setCategory] = useState<Category>(initial?.category ?? 'other');
  const [expiresOn, setExpiresOn] = useState(initial?.expiresOn ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);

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
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.md }]}
      keyboardShouldPersistTaps="handled">
      <Field label="Name" error={errors.name}>
        <View style={styles.nameRow}>
          <ProductArt name={name} category={category} size={56} />
          <Input
            value={name}
            onChangeText={setName}
            maxLength={NAME_MAX}
            hasError={!!errors.name}
            style={styles.flex}
            testID="item-name"
            accessibilityLabel="Name"
          />
        </View>
      </Field>

      <Field label="Quantity" error={errors.quantity}>
        <QuantityInput
          what="quantity"
          value={quantity}
          onChange={setQuantity}
          step={stepFor(unit)}
          hasError={!!errors.quantity}
          testID="item-quantity"
          accessibilityLabel="Quantity"
        />
      </Field>

      <Field label="Unit">
        <Choices options={UNITS.map((u) => [u, u])} value={unit} onChange={setUnit} />
      </Field>

      <Field label="Expires on" error={errors.expiresOn}>
        <Choices
          options={EXPIRY_SHORTCUTS.map(([label]) => [label, label])}
          value={null}
          onChange={(label) => setExpiryIn(EXPIRY_SHORTCUTS.find(([l]) => l === label)![1])}
        />
        <Input
          value={expiresOn}
          onChangeText={setExpiresOn}
          placeholder="YYYY-MM-DD"
          hasError={!!errors.expiresOn}
          accessibilityLabel="Expiry date, format year month day"
        />
      </Field>

      <Field label="Category">
        <Choices options={CATEGORIES} value={category} onChange={setCategory} />
      </Field>

      <Field label="Keep at least" error={errors.minQuantity}>
        <QuantityInput
          what="minimum"
          value={minQuantity}
          onChange={setMinQuantity}
          step={stepFor(unit)}
          hasError={!!errors.minQuantity}
          accessibilityLabel="Minimum quantity to keep at home"
        />
      </Field>

      <Button label={submitLabel} loading={saving} onPress={() => void submit()} testID="item-save" style={styles.save} />
    </ScrollView>
  );
}

/** A number that can be typed or stepped. */
function QuantityInput({
  what,
  value,
  onChange,
  step,
  hasError,
  testID,
  accessibilityLabel,
}: {
  what: string;
  value: string;
  onChange: (value: string) => void;
  step: number;
  hasError: boolean;
  testID?: string;
  accessibilityLabel: string;
}) {
  const { fontScale } = useWindowDimensions();
  const width = NUMBER_WIDTH * Math.max(1, fontScale);
  return (
    <Stepper
      what={what}
      value={value}
      isAtZero={parseQuantity(value) <= 0}
      onDecrease={() => onChange(stepText(value, -step))}
      onIncrease={() => onChange(stepText(value, step))}>
      <Input
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        selectTextOnFocus
        centered
        hasError={hasError}
        style={[styles.number, { width }]}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
      />
    </Stepper>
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
            style={[styles.choice, { backgroundColor: selected ? theme.accent : theme.field }]}>
            <Text variant="secondary" color={selected ? 'onAccent' : 'text'}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: Spacing.md, gap: Spacing.md },
  flex: { flex: 1 },
  field: { gap: Spacing.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // Shrinks before it pushes the + button off the screen.
  number: { flexShrink: 1 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  choice: {
    minHeight: TOUCH_TARGET,
    minWidth: TOUCH_TARGET,
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: Radius.lg,
  },
  save: { marginTop: 'auto' },
});
