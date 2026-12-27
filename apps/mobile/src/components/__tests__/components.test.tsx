import { fireEvent, render, screen } from '@testing-library/react-native';

import { validateItem } from '@/components/item-form';
import { LoadError } from '@/components/load-error';
import { formatQuantity, PantryRow } from '@/components/pantry-row';
import { ShoppingRow } from '@/components/shopping-row';
import { syncMessage, SyncStatusView } from '@/components/sync-status';
import { buildRows } from '@/domain/pantry-sections';
import type { PantryItem, ShoppingItem } from '@/domain/types';

const today = new Date(2026, 11, 17);

const milk: PantryItem = {
  id: 'milk',
  name: 'Milk',
  category: 'dairy',
  quantity: 1,
  minQuantity: 3,
  unit: 'L',
  expiresOn: '2026-12-18',
  updatedAt: 0,
};

describe('load error', () => {
  it('explains the failure and lets the user retry', async () => {
    const onRetry = jest.fn();
    await render(<LoadError onRetry={onRetry} />);
    expect(screen.getByText("Couldn't open your pantry")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('sync status', () => {
  const base = { pending: 0, failed: 0, syncing: false, online: true };

  it('says nothing when everything is synced', async () => {
    expect(syncMessage(base)).toBeNull();
    await render(<SyncStatusView {...base} onPress={jest.fn()} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('explains why changes are waiting', async () => {
    expect(syncMessage({ ...base, pending: 3, online: false })).toBe(
      "Offline. 3 changes will sync when you're back online.",
    );
    expect(syncMessage({ ...base, pending: 1, last: { pushed: 0, pulled: 0, retrying: 0, failed: 0, skipped: 'low-power' } })).toBe(
      'Low power mode. 1 change waiting to sync.',
    );
  });

  it('lets the user retry failed changes', async () => {
    const onPress = jest.fn();
    await render(<SyncStatusView {...base} failed={2} onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: "2 changes couldn't sync. Tap to retry." }));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('PantryRow', () => {
  it('shows name, expiry and stock against the minimum', async () => {
    const onPress = jest.fn();
    await render(<PantryRow item={milk} today={today} onPress={onPress} onUseOne={jest.fn()} onDelete={jest.fn()} />);
    expect(screen.getByText('Milk')).toBeOnTheScreen();
    expect(screen.getByText('Expires tomorrow')).toBeOnTheScreen();
    expect(screen.getByText('1 / 3 L')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Milk'));
    expect(onPress).toHaveBeenCalledWith('milk');
  });

  it('formats quantities', async () => {
    expect(formatQuantity({ quantity: 4, minQuantity: 0, unit: 'un' })).toBe('4');
    expect(formatQuantity({ quantity: 0.5, minQuantity: 2, unit: 'kg' })).toBe('0.5 / 2 kg');
  });
});

describe('pantry sections', () => {
  it('groups by expiry with a header per non-empty section', async () => {
    const rows = buildRows(
      [milk, { ...milk, id: 'rice', name: 'Rice', expiresOn: null }, { ...milk, id: 'y', name: 'Yogurt', expiresOn: '2026-12-01' }],
      today,
    );
    expect(rows.map((r) => (r.type === 'header' ? `# ${r.title}` : r.item.name))).toEqual([
      '# Expired',
      'Yogurt',
      '# Use soon',
      'Milk',
      '# No expiry date',
      'Rice',
    ]);
  });
});

describe('ShoppingRow', () => {
  const item: ShoppingItem = {
    id: 'rice',
    name: 'Rice',
    quantity: 1.5,
    unit: 'kg',
    checked: false,
    source: 'auto',
    updatedAt: 0,
  };

  it('is an accessible checkbox', async () => {
    const onToggle = jest.fn();
    const { rerender } = await render(<ShoppingRow item={item} onToggle={onToggle} />);
    const box = screen.getByRole('checkbox', { name: 'Rice, 1.5 kg' });
    expect(box).not.toBeChecked();
    expect(screen.getByText('Running low at home')).toBeOnTheScreen();

    await fireEvent.press(box);
    expect(onToggle).toHaveBeenCalledWith('rice');

    await rerender(<ShoppingRow item={{ ...item, checked: true }} onToggle={onToggle} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.queryByText('Running low at home')).toBeNull();
  });
});

describe('item form validation', () => {
  const valid = { name: 'Milk', quantity: '1', minQuantity: '', expiresOn: '2026-12-20' };

  it('accepts a valid item and defaults the minimum to 0', async () => {
    expect(validateItem(valid)).toEqual({ errors: {}, quantity: 1, minQuantity: 0, expiresOn: '2026-12-20' });
  });

  it('rejects missing names, negative numbers and impossible dates', async () => {
    const { errors } = validateItem({ name: ' ', quantity: '-1', minQuantity: 'abc', expiresOn: '2026-02-30' });
    expect(Object.keys(errors).sort()).toEqual(['expiresOn', 'minQuantity', 'name', 'quantity']);
  });

  it('rejects quantities over 100000, which the server would refuse', async () => {
    const { errors } = validateItem({ ...valid, quantity: '100001', minQuantity: '100001' });
    expect(errors.quantity).toBe('Enter a number from 0 to 100000.');
    expect(errors.minQuantity).toBe('Enter a number from 0 to 100000.');
    expect(validateItem({ ...valid, quantity: '100000' }).errors).toEqual({});
  });
});
