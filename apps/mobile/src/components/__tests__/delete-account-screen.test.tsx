import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { AccountResult } from '@/account/account-types';
import DeleteAccountScreen from '@/app/delete-account';
import { type AccountView, useAppStore } from '@/state/store';

jest.mock('expo-router', () => ({
  router: { dismissTo: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
}));

const deleteAccount = jest.fn<Promise<AccountResult>, []>();

function setAccount(account: Partial<AccountView>) {
  useAppStore.setState({ account: { ...useAppStore.getState().account, ...account } });
}

beforeEach(() => {
  jest.clearAllMocks();
  setAccount({ state: 'linked', isDeletionRunning: false });
  useAppStore.setState({ deleteAccount });
});

describe('delete account screen', () => {
  it('goes back to the pantry once the account is deleted', async () => {
    deleteAccount.mockImplementation(async () => {
      setAccount({ state: 'guest' });
      return { ok: true };
    });
    await render(<DeleteAccountScreen />);
    expect(router.dismissTo).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));

    expect(router.dismissTo).toHaveBeenCalledTimes(1);
    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });

  it('says that a late deletion is still running, and leaves when it ends', async () => {
    deleteAccount.mockImplementation(async () => {
      setAccount({ state: 'deleting', isDeletionRunning: true });
      return { ok: false, reason: 'failed' };
    });
    await render(<DeleteAccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));

    expect(screen.getByText(/^Your account is still being deleted\./)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText("Google will ask you to confirm it's you.")).toBeNull();
    expect(router.dismissTo).not.toHaveBeenCalled();

    await act(() => setAccount({ state: 'guest', isDeletionRunning: false }));

    expect(router.dismissTo).toHaveBeenCalledWith('/');
  });
});
