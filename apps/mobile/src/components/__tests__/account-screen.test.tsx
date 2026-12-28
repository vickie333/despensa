import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';

import type { AccountFailure, AccountResult, SignInOptions } from '@/account/account-types';
import AccountScreen from '@/app/account';
import { type AccountView, type SignOutResult, useAppStore } from '@/state/store';

jest.mock('expo-router', () => ({ router: {}, Stack: { Screen: () => null } }));

const DELETION_FAILED = "Couldn't delete your account. Check your connection and try again.";
const profile = { googleId: 'google-ana', name: 'Ana Torres', email: 'ana.torres@example.com' };

const deleteAccount = jest.fn<Promise<AccountResult>, []>(async () => ({ ok: true }));
const dismissDeletionFailure = jest.fn(async () => {});
type SignOutOptions = { discardUnsynced?: boolean };
const signOut = jest.fn<Promise<SignOutResult>, [SignOutOptions?]>(async () => ({ status: 'signed-out' }));
const signInWithGoogle = jest.fn<Promise<AccountResult>, [SignInOptions]>(async () => ({ ok: true }));

async function renderAccount(account: Partial<AccountView>, { isDeletingAccount = false } = {}) {
  useAppStore.setState({
    account: {
      state: 'linked',
      profile,
      busy: false,
      inviteDismissed: true,
      deletionFailed: false,
      isDeletionRunning: false,
      ...account,
    },
    isDeletingAccount,
    deleteAccount,
    dismissDeletionFailure,
    signOut,
    signInWithGoogle,
  });
  return render(<AccountScreen />);
}

/** The buttons of the last alert shown, by their text. */
function alertButton(alert: jest.SpyInstance, text: string): AlertButton {
  const buttons: AlertButton[] = alert.mock.lastCall?.[2] ?? [];
  const button = buttons.find((candidate) => candidate.text === text);
  if (!button) throw new Error(`No "${text}" button`);
  return button;
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('account screen, when the session ended', () => {
  const WARNING = 'If you sign out now, those changes are lost. The rest stays in your account.';
  const LOW_POWER = "Low power mode is on, so they can't sync. Turn it off and try again to keep them.";

  it('signs out at once when nothing would be lost', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    await renderAccount({ state: 'expired' });

    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledWith({ discardUnsynced: false });
    expect(alert).not.toHaveBeenCalled();
  });

  it.each<[string, boolean, string]>([
    ['', false, WARNING],
    [', and that low power mode blocked the sync', true, `${LOW_POWER}\n\n${WARNING}`],
  ])('warns how many changes would be lost%s', async (_name, lowPower, message) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    signOut.mockResolvedValueOnce({ status: 'unsynced', count: 3, onlyCopy: false, lowPower });
    await renderAccount({ state: 'expired' });

    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

    expect(alert).toHaveBeenCalledWith("3 changes haven't synced", message, expect.anything());
    await act(() => alertButton(alert, 'Sign out anyway').onPress?.());
    expect(signOut).toHaveBeenLastCalledWith({ discardUnsynced: true });
  });

  it('cannot sign out while an action runs', async () => {
    await renderAccount({ state: 'expired', busy: true });

    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOut).not.toHaveBeenCalled();
  });

  it('is not offered to a guest', async () => {
    await renderAccount({ state: 'guest', profile: null });

    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });
});

describe('account screen, signing in with a different account', () => {
  const emails = { previous: 'ana.torres@example.com', next: 'bea.ruiz@example.com' };

  async function askToCombine() {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const answers: boolean[] = [];
    signInWithGoogle.mockImplementationOnce(async ({ confirmCombine }) => {
      answers.push(await confirmCombine(emails));
      return { ok: true };
    });
    await renderAccount({ state: 'expired' });
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
    return { alert, answers };
  }

  it('names both accounts', async () => {
    const { alert } = await askToCombine();

    expect(alert).toHaveBeenCalledWith(
      'This is a different account',
      "This phone's pantry belongs to ana.torres@example.com. Combine it with bea.ruiz@example.com?",
      expect.anything(),
      expect.objectContaining({ cancelable: true }),
    );
  });

  it.each([
    ['Combine', true],
    ['Cancel', false],
  ])('answers %s with %s', async (text, answer) => {
    const { alert, answers } = await askToCombine();

    await act(() => alertButton(alert, text).onPress?.());

    expect(answers).toEqual([answer]);
  });

  it('counts a dismissed alert as Cancel', async () => {
    const { alert, answers } = await askToCombine();

    await act(() => alert.mock.lastCall?.[3]?.onDismiss?.());

    expect(answers).toEqual([false]);
  });
});

describe('account screen, after a deletion', () => {
  it.each<[string, Partial<AccountView>]>([
    ['stalled', { state: 'deleting' }],
    ['failed', { state: 'linked', deletionFailed: true }],
  ])('says that it %s and offers to try again', async (_name, account) => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await renderAccount(account);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(DELETION_FAILED)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith(DELETION_FAILED);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it('says that the deletion is still running, until it ends', async () => {
    await renderAccount({ state: 'deleting', isDeletionRunning: true });

    expect(screen.getByText(/^Your account is still being deleted\./)).toBeTruthy();
    expect(screen.queryByText(DELETION_FAILED)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();

    const { account } = useAppStore.getState();
    const failed = { ...account, state: 'linked' as const, deletionFailed: true, isDeletionRunning: false };
    await act(() => useAppStore.setState({ account: failed }));

    expect(screen.getByText(DELETION_FAILED)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('keeps the notice while the background check runs', async () => {
    await renderAccount({ state: 'deleting', busy: true });

    expect(screen.getByText(DELETION_FAILED)).toBeTruthy();
    expect(screen.queryByText('Deleting your account')).toBeNull();
  });

  it.each<[string, Partial<AccountView>]>([
    ['a stalled deletion', { state: 'deleting' }],
    ['a failed deletion', { state: 'linked', deletionFailed: true }],
  ])('shows the spinner while the user retries %s', async (_name, account) => {
    await renderAccount(account, { isDeletingAccount: true });

    expect(screen.getByText('Deleting your account')).toBeTruthy();
    expect(screen.queryByText(DELETION_FAILED)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each<[AccountFailure, string]>([
    ['user-mismatch', 'Choose the Google account you signed in with.'],
    ['cancelled', DELETION_FAILED],
  ])('after a retry that ends in %s says "%s"', async (reason, message) => {
    // The retry also moves the state, as settling a stalled deletion does.
    deleteAccount.mockImplementationOnce(async () => {
      const { account } = useAppStore.getState();
      useAppStore.setState({ account: { ...account, state: 'linked', deletionFailed: true } });
      return { ok: false, reason };
    });
    await renderAccount({ state: 'deleting' });

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getByText(message)).toBeTruthy();
  });

  it('forgets the failure when the user leaves', async () => {
    await renderAccount({ deletionFailed: true });

    await act(() => screen.unmount());

    expect(dismissDeletionFailure).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the user leaves a stalled deletion', async () => {
    await renderAccount({ state: 'deleting' });

    await act(() => screen.unmount());

    expect(dismissDeletionFailure).not.toHaveBeenCalled();
  });
});

describe('account screen, opened during a sign-in', () => {
  it.each<[string, Partial<AccountView>, string]>([
    ['a phone that was signed in', { profile }, 'Sign in again'],
    ['a guest', { profile: null }, 'Keep your pantry when you change phones'],
  ])('keeps the view of %s', async (_name, account, heading) => {
    await renderAccount({ state: 'connecting', busy: true, ...account });

    expect(screen.getByText(heading)).toBeTruthy();
  });
});
