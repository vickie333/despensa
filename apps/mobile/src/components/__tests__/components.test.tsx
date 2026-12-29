import { fireEvent, render, screen } from '@testing-library/react-native';
import { SymbolView } from 'expo-symbols';
import { ActionSheetIOS, Alert, type AlertButton, Dimensions, Platform } from 'react-native';

import { Icon } from '@/components/icon';
import { validateItem } from '@/components/item-form';
import { LoadError } from '@/components/load-error';
import { BasketListFooter, BasketPanel } from '@/components/basket-panel';
import { openItemMenu } from '@/components/item-menu';
import { productArtSource } from '@/components/product-art';
import { ShelfItem } from '@/components/shelf';
import { ShoppingTile } from '@/components/shopping-tile';
import { syncMessage, SyncStatusView } from '@/components/sync-status';
import { formatQuantity } from '@/domain/quantity';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import { useLargeText } from '@/hooks/use-large-text';

// jest-expo turns every asset into the same value, so each drawing checked here gets its own.
jest.mock('../../../assets/art/milk.svg', () => 'milk-art');
jest.mock('../../../assets/art/category-produce.svg', () => 'category-produce-art');
jest.mock('../../../assets/art/category-bakery.svg', () => 'category-bakery-art');
jest.mock('../../../assets/art/category-other.svg', () => 'category-other-art');

// Jest's window reports very large text; the tests run at the normal size unless they say otherwise.
jest.mock('@/hooks/use-large-text', () => ({ useLargeText: jest.fn(() => false) }));

jest.mock('expo-symbols', () => ({ SymbolView: jest.fn(() => null) }));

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

describe('quantity', () => {
  it('formats quantities', async () => {
    expect(formatQuantity({ quantity: 4, minQuantity: 0, unit: 'un' })).toBe('4');
    expect(formatQuantity({ quantity: 0.5, minQuantity: 2, unit: 'kg' })).toBe('0.5 / 2 kg');
  });
});

describe('icon', () => {
  const name = { ios: 'plus', android: 'add' } as const;

  async function renderedSymbol(platform: typeof Platform.OS) {
    const replacedPlatform = jest.replaceProperty(Platform, 'OS', platform);
    await render(<Icon name={name} size={22} tintColor="black" />);
    replacedPlatform.restore();
    return jest.mocked(SymbolView).mock.lastCall?.[0];
  }

  // Jest's window reports a font scale of 2.
  it('asks Android for a smaller symbol that the large text grows back', async () => {
    expect(Dimensions.get('window').fontScale).toBe(2);
    expect(await renderedSymbol('android')).toMatchObject({ size: 11, style: { width: 22, height: 22 } });
  });

  it('asks iOS for the size as is', async () => {
    expect(await renderedSymbol('ios')).toMatchObject({ size: 22, style: { width: 22, height: 22 } });
  });
});

describe('product art', () => {
  it('falls back to the category illustration', () => {
    expect(productArtSource('Avocado', 'produce')).toBe('category-produce-art');
    expect(productArtSource('Foil')).toBe('category-other-art');
    expect(productArtSource('Leche', 'other')).toBe('milk-art');
  });

  it('uses the category drawing for a partial match in another category', () => {
    expect(productArtSource('Banana bread', 'bakery')).toBe('category-bakery-art');
    expect(productArtSource('Whole milk', 'other')).toBe('milk-art');
    expect(productArtSource('Whole milk', 'dairy')).toBe('milk-art');
  });
});

describe('product on a shelf', () => {
  it('opens on tap and offers the menu on hold', async () => {
    const onOpen = jest.fn();
    const onMenu = jest.fn();
    const actions = { useOne: jest.fn(), addToList: jest.fn(), remove: jest.fn() };
    await render(
      <ShelfItem
        item={milk}
        today={today}
        width={90}
        size={{ art: 76, height: 84 }}
        caption="amount"
        onOpen={onOpen}
        onMenu={onMenu}
        actions={actions}
      />,
    );
    const product = screen.getByRole('button', { name: 'Milk, 1 L, Expires tomorrow' });
    expect(screen.getByText('Tomorrow')).toBeOnTheScreen();

    await fireEvent.press(product);
    expect(onOpen).toHaveBeenCalledWith('milk');
    await fireEvent(product, 'longPress');
    expect(onMenu).toHaveBeenCalledWith(milk);
    expect(actions.remove).not.toHaveBeenCalled();

    const showSheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    openItemMenu(milk, actions);
    const [{ options }, choose] = showSheet.mock.calls[0];
    expect(options).toEqual(['Use 1', 'Add to list', 'Delete', 'Cancel']);
    choose(options.indexOf('Cancel'));
    expect(actions.remove).not.toHaveBeenCalled();
  });

  it('asks before deleting', () => {
    const actions = { useOne: jest.fn(), addToList: jest.fn(), remove: jest.fn() };
    const showSheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => {});
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    openItemMenu(milk, actions);
    const [{ options }, choose] = showSheet.mock.lastCall!;
    choose(options.indexOf('Delete'));
    expect(alert).toHaveBeenCalledWith('Delete Milk?', 'It will be removed from your pantry.', expect.any(Array));
    expect(actions.remove).not.toHaveBeenCalled();

    const confirm = alert.mock.lastCall?.[2]?.find((button: AlertButton) => button.text === 'Delete');
    confirm?.onPress?.();
    expect(actions.remove).toHaveBeenCalledWith(milk);
    alert.mockRestore();
  });

  it('screen reader actions ask before deleting and say when it is already listed', async () => {
    const actions = { useOne: jest.fn(), addToList: jest.fn().mockResolvedValue(false), remove: jest.fn() };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const size = { art: 76, height: 84 };
    const callbacks = { onOpen: jest.fn(), onMenu: jest.fn(), actions };
    await render(<ShelfItem item={milk} today={today} width={90} size={size} caption="amount" {...callbacks} />);
    const product = screen.getByRole('button', { name: 'Milk, 1 L, Expires tomorrow' });

    await fireEvent(product, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(alert).toHaveBeenLastCalledWith('Delete Milk?', expect.any(String), expect.any(Array));
    expect(actions.remove).not.toHaveBeenCalled();

    await fireEvent(product, 'accessibilityAction', { nativeEvent: { actionName: 'add' } });
    expect(alert).toHaveBeenLastCalledWith('Already on the list', expect.stringContaining('Milk'));
    alert.mockRestore();
  });

  it('keeps Delete out of the place of Use 1', () => {
    const actions = { useOne: jest.fn(), addToList: jest.fn(), remove: jest.fn() };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const replacedPlatform = jest.replaceProperty(Platform, 'OS', 'android');
    const buttonTexts = () => alert.mock.lastCall?.[2]?.map((button: AlertButton) => button.text);

    openItemMenu(milk, actions);
    expect(buttonTexts()).toEqual(['Add to list', 'Delete', 'Use 1']);
    openItemMenu({ ...milk, quantity: 0 }, actions);
    expect(buttonTexts()).toEqual(['Delete', 'Add to list']);

    replacedPlatform.restore();
    alert.mockRestore();
  });

  it('says when a product on its own shelf is running low', async () => {
    const actions = { useOne: jest.fn(), addToList: jest.fn(), remove: jest.fn() };
    await render(
      <ShelfItem
        item={{ ...milk, expiresOn: null }}
        today={today}
        width={90}
        size={{ art: 76, height: 84 }}
        caption="amount"
        onOpen={jest.fn()}
        onMenu={jest.fn()}
        actions={actions}
      />,
    );
    expect(screen.getByText('Running low')).toBeOnTheScreen();
  });
});

const rice: ShoppingItem = {
  id: 'rice',
  name: 'Rice',
  quantity: 1.5,
  unit: 'kg',
  checked: false,
  source: 'auto',
  updatedAt: 0,
};

describe('shopping', () => {
  it('shopping tile is an accessible checkbox', async () => {
    const onToggle = jest.fn();
    const { rerender } = await render(<ShoppingTile item={rice} category="grains" onToggle={onToggle} />);
    const box = screen.getByRole('checkbox', { name: 'Rice, 1.5 kg' });
    expect(box).not.toBeChecked();
    expect(screen.getByText('Running low')).toBeOnTheScreen();

    await fireEvent.press(box);
    expect(onToggle).toHaveBeenCalledWith('rice');

    await rerender(<ShoppingTile item={{ ...rice, checked: true }} category="grains" onToggle={onToggle} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.queryByText('Running low')).toBeNull();
  });

  it('shows the amount of every tile, and why an automatic item is there', async () => {
    const { rerender } = await render(<ShoppingTile item={rice} category="grains" onToggle={jest.fn()} />);
    expect(screen.getByText('1.5 kg')).toBeOnTheScreen();
    expect(screen.getByText('Running low')).toBeOnTheScreen();

    await rerender(<ShoppingTile item={{ ...rice, source: 'manual' }} category="grains" onToggle={jest.fn()} />);
    expect(screen.getByText('1.5 kg')).toBeOnTheScreen();
    expect(screen.queryByText('Running low')).toBeNull();
  });

  it('basket shows only checked items and unchecks on tap', async () => {
    const onToggle = jest.fn();
    const eggs: ShoppingItem = { ...rice, id: 'eggs', name: 'Eggs', quantity: 6, unit: 'un', checked: true };
    await render(
      <BasketPanel
        items={[rice, eggs]}
        pantry={[]}
        isKeyboardOpen={false}
        moving={false}
        onToggle={onToggle}
        onMove={jest.fn()}
      />,
    );
    expect(screen.queryByRole('checkbox', { name: 'Rice, 1.5 kg' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move 1 to pantry' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Eggs, 6', checked: true }));
    expect(onToggle).toHaveBeenCalledWith('eggs');
  });

  it('moves the basket items to the end of the list with very large text', async () => {
    jest.mocked(useLargeText).mockReturnValue(true);
    const eggs: ShoppingItem = { ...rice, id: 'eggs', name: 'Eggs', quantity: 6, unit: 'un', checked: true };
    const contents = { items: [rice, eggs], pantry: [], onToggle: jest.fn() };

    const panel = await render(
      <BasketPanel {...contents} isKeyboardOpen={false} moving={false} onMove={jest.fn()} />,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Move 1 to pantry' })).toBeOnTheScreen();
    await panel.unmount();

    await render(<BasketListFooter {...contents} />);
    expect(screen.getByRole('checkbox', { name: 'Eggs, 6', checked: true })).toBeOnTheScreen();
    jest.mocked(useLargeText).mockReturnValue(false);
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
