import { fireEvent, render, screen } from '@testing-library/react-native';

import { AccountInviteView } from '@/components/account-invite';
import {
  DeleteAccountView,
  deleteNotice,
  LinkedView,
  MergingView,
  ProgressView,
  signInNotice,
  SignInView,
  unsyncedAlert,
} from '@/components/account-views';

const profile = { googleId: 'google-ana', name: 'Ana Torres', email: 'ana.torres@example.com' };
const COMBINE_NOTE =
  'Already use Despensa on another phone? Both pantries are combined. If an item is on both, the newest version stays.';

const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

describe('sign-in view', () => {
  it('explains the account to a guest and offers Google', async () => {
    const onContinue = jest.fn();
    await render(<SignInView variant="guest" notice={null} loading={false} onContinue={onContinue} />);

    expect(screen.getByText('Keep your pantry when you change phones')).toBeTruthy();
    expect(screen.getByText('Right now this pantry can only be opened on this phone.')).toBeTruthy();
    expect(screen.getByText('Same pantry on every phone')).toBeTruthy();
    expect(screen.getByText('Changes show up within about 30 seconds.')).toBeTruthy();
    expect(screen.getByText('Safe if you lose this phone')).toBeTruthy();
    expect(screen.getByText('Sign in on a new one and it all comes back.')).toBeTruthy();
    expect(screen.getByText(COMBINE_NOTE)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await press('Continue with Google');
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('blocks a second tap while connecting', async () => {
    const onContinue = jest.fn();
    await render(<SignInView variant="guest" notice={null} loading onContinue={onContinue} />);

    await press('Continue with Google');

    expect(onContinue).not.toHaveBeenCalled();
  });

  it('asks to sign in again when the session ended', async () => {
    await render(<SignInView variant="expired" notice={null} loading={false} onContinue={jest.fn()} />);

    expect(screen.getByText('Sign in again')).toBeTruthy();
    expect(
      screen.getByText(
        "Your session ended. Your pantry is still on this phone, but changes won't sync until you sign in.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    expect(screen.queryByText(COMBINE_NOTE)).toBeNull();
  });

  it('also offers to sign out when the session ended', async () => {
    const onPress = jest.fn();
    const signOut = { loading: false, disabled: false, onPress };
    await render(
      <SignInView variant="expired" notice={null} loading={false} onContinue={jest.fn()} signOut={signOut} />,
    );

    await press('Sign out');

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows why signing in failed', async () => {
    const notice = signInNotice('failed');
    await render(<SignInView variant="guest" notice={notice} loading={false} onContinue={jest.fn()} />);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(
      screen.getByText("Couldn't sign in. Check your connection and try again. Your pantry hasn't changed."),
    ).toBeTruthy();
    expect(signInNotice('not-configured')).toBe("Google sign-in isn't set up in this build.");
    expect(signInNotice('cancelled')).toBeNull();
  });
});

describe('combining and progress', () => {
  it('asks to keep the app open while combining', async () => {
    await render(<MergingView attemptFailed={false} onRetry={jest.fn()} />);

    expect(screen.getByText('Combining your pantries')).toBeTruthy();
    expect(
      screen.getByText('Bringing in the items from your other phone. Keep the app open for a moment.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets the user retry after a failed attempt', async () => {
    const onRetry = jest.fn();
    await render(<MergingView attemptFailed onRetry={onRetry} />);

    expect(screen.getByText("Couldn't finish combining. Your items are safe on this phone.")).toBeTruthy();
    await press('Try again');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says what it is doing', async () => {
    await render(<ProgressView title="Signing out" />);
    expect(screen.getByText('Signing out')).toBeTruthy();
  });
});

describe('linked view', () => {
  const synced = {
    profile,
    pantryCount: 24,
    listCount: 6,
    unsyncedCount: 0,
    online: true,
    signingOut: false,
    onSignOut: jest.fn(),
    onDelete: jest.fn(),
  };

  it('shows who is signed in and what is synced', async () => {
    const onSignOut = jest.fn();
    const onDelete = jest.fn();
    await render(<LinkedView {...synced} onSignOut={onSignOut} onDelete={onDelete} />);

    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('Ana Torres')).toBeTruthy();
    expect(screen.getByText('ana.torres@example.com')).toBeTruthy();
    expect(screen.getByText('Everything is synced')).toBeTruthy();
    expect(screen.getByText('24 pantry items and 6 on your list.')).toBeTruthy();
    await press('Sign out');
    await press('Delete account');
    expect(onSignOut).toHaveBeenCalled();
    expect(onDelete).toHaveBeenCalled();
  });

  it('uses the singular for one item', async () => {
    await render(<LinkedView {...synced} pantryCount={1} listCount={1} />);
    expect(screen.getByText('1 pantry item and 1 on your list.')).toBeTruthy();
  });

  it('counts the changes waiting while offline', async () => {
    await render(<LinkedView {...synced} unsyncedCount={3} online={false} />);
    expect(screen.getByText('3 changes waiting to sync')).toBeTruthy();
    expect(screen.getByText("You're offline.")).toBeTruthy();
  });

  it('uses the singular for one change and only mentions offline when it is', async () => {
    await render(<LinkedView {...synced} unsyncedCount={1} />);
    expect(screen.getByText('1 change waiting to sync')).toBeTruthy();
    expect(screen.queryByText("You're offline.")).toBeNull();
  });

  it('words the unsynced warning for one and for several changes', () => {
    expect(unsyncedAlert({ count: 3, onlyCopy: false, lowPower: false })).toEqual({
      title: "3 changes haven't synced",
      message: 'If you sign out now, those changes are lost. The rest stays in your account.',
    });
    expect(unsyncedAlert({ count: 1, onlyCopy: false, lowPower: false })).toEqual({
      title: "1 change hasn't synced",
      message: 'If you sign out now, that change is lost. The rest stays in your account.',
    });
  });

  it('says first that low power mode blocked the sync', () => {
    expect(unsyncedAlert({ count: 3, onlyCopy: false, lowPower: true })).toEqual({
      title: "3 changes haven't synced",
      message:
        "Low power mode is on, so they can't sync. Turn it off and try again to keep them.\n\n" +
        'If you sign out now, those changes are lost. The rest stays in your account.',
    });
    expect(unsyncedAlert({ count: 1, onlyCopy: false, lowPower: true })).toEqual({
      title: "1 change hasn't synced",
      message:
        "Low power mode is on, so it can't sync. Turn it off and try again to keep it.\n\n" +
        'If you sign out now, that change is lost. The rest stays in your account.',
    });
  });

  it('does not promise a copy in the account when the pantry never reached it', () => {
    expect(unsyncedAlert({ count: 24, onlyCopy: true, lowPower: false })).toEqual({
      title: 'This pantry is only on this phone',
      message: 'It was never added to your account. If you sign out now, all 24 items are lost.',
    });
    expect(unsyncedAlert({ count: 1, onlyCopy: true, lowPower: false }).message).toBe(
      'It was never added to your account. If you sign out now, your 1 item is lost.',
    );
  });
});

describe('delete account view', () => {
  const base = {
    pantryCount: 24,
    listCount: 6,
    stillRunning: false,
    notice: null,
    deleting: false,
    onDelete: jest.fn(),
    onKeep: jest.fn(),
  };

  it('says what will be deleted', async () => {
    const onDelete = jest.fn();
    const onKeep = jest.fn();
    await render(<DeleteAccountView {...base} onDelete={onDelete} onKeep={onKeep} />);

    expect(screen.getByText('This deletes your pantry for good')).toBeTruthy();
    expect(screen.getByText("It can't be undone, and there is no copy to restore.")).toBeTruthy();
    expect(screen.getByText('24 pantry items')).toBeTruthy();
    expect(screen.getByText('6 shopping list items')).toBeTruthy();
    expect(screen.getAllByText('On this phone and in your account')).toHaveLength(2);
    expect(screen.getByText('Your Despensa account')).toBeTruthy();
    expect(screen.getByText("Your Google account isn't affected")).toBeTruthy();
    expect(screen.getByText("Google will ask you to confirm it's you.")).toBeTruthy();
    await press('Delete account');
    await press('Keep my account');
    expect(onDelete).toHaveBeenCalled();
    expect(onKeep).toHaveBeenCalled();
  });

  it('uses the singular for one item', async () => {
    await render(<DeleteAccountView {...base} pantryCount={1} listCount={1} />);
    expect(screen.getByText('1 pantry item')).toBeTruthy();
    expect(screen.getByText('1 shopping list item')).toBeTruthy();
  });

  it('explains a failed deletion', async () => {
    await render(<DeleteAccountView {...base} notice={deleteNotice('failed')} />);
    expect(screen.getByText("Couldn't delete your account. Check your connection and try again.")).toBeTruthy();
    expect(deleteNotice('user-mismatch')).toBe('Choose the Google account you signed in with.');
    expect(deleteNotice('cancelled')).toBeNull();
  });
});

describe('account invite', () => {
  it('invites a guest to sign in and can be closed', async () => {
    const onSignIn = jest.fn();
    const onDismiss = jest.fn();
    await render(<AccountInviteView onSignIn={onSignIn} onDismiss={onDismiss} />);

    expect(screen.getByText('Use your pantry on another phone')).toBeTruthy();
    expect(screen.getByText('Sign in with Google to keep it safe and in sync.')).toBeTruthy();
    await press('Sign in');
    await press('Dismiss');
    expect(onSignIn).toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalled();
  });
});
