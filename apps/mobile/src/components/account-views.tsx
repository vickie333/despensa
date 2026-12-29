import type { SymbolViewProps } from 'expo-symbols';
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { AccountEmails, AccountFailure, AccountProfile, UnsyncedData } from '@/account/account-types';
import { Radius, Spacing } from '@/constants/theme';
import { useAnnouncement } from '@/hooks/use-announcement';
import { useTheme } from '@/hooks/use-theme';

import { GoogleButton } from './google-button';
import { Icon } from './icon';
import { ProductArt } from './product-art';
import { Plank } from './shelf';
import { Button, Separator, Text } from './ui';

const WHERE_DELETED_ITEMS_ARE = 'On this phone and in your account';
const GOOGLE_NOT_CONFIGURED_MESSAGE = "Google sign-in isn't set up in this build.";
const COMBINING_FAILED_MESSAGE = "Couldn't finish combining. Your items are safe on this phone.";
const DELETION_FAILED_MESSAGE = "Couldn't delete your account. Check your connection and try again.";

const DELETION_RUNNING_MESSAGE =
  "Your account is still being deleted. This can take a few minutes. If it doesn't finish, close the app and open it again.";

const countLabel = (count: number, singular: string, plural: string) => `${count} ${count === 1 ? singular : plural}`;

/** The words for a failed account action. A cancelled one says nothing. */
function noticeFor(reason: AccountFailure, fallback: string): string | null {
  if (reason === 'cancelled') return null;
  if (reason === 'not-configured') return GOOGLE_NOT_CONFIGURED_MESSAGE;
  return fallback;
}

/** The notice shown above the Google button after a failed sign-in. */
export function signInNotice(reason: AccountFailure): string | null {
  return noticeFor(reason, "Couldn't sign in. Check your connection and try again. Your pantry hasn't changed.");
}

export function deleteNotice(reason: AccountFailure): string | null {
  if (reason === 'user-mismatch') return 'Choose the Google account you signed in with.';
  return noticeFor(reason, DELETION_FAILED_MESSAGE);
}

export function unsyncedAlert({ count, onlyCopy, lowPower }: UnsyncedData & { lowPower: boolean }) {
  const isOne = count === 1;
  if (onlyCopy) {
    const lost = isOne ? 'your 1 item is' : `all ${count} items are`;
    return {
      title: 'This pantry is only on this phone',
      message: `It was never added to your account. If you sign out now, ${lost} lost.`,
    };
  }

  const title = isOne ? "1 change hasn't synced" : `${count} changes haven't synced`;
  const lost = isOne ? 'that change is' : 'those changes are';
  const warning = `If you sign out now, ${lost} lost. The rest stays in your account.`;
  if (!lowPower) return { title, message: warning };

  const [they, them] = isOne ? ['it', 'it'] : ['they', 'them'];
  const reason = `Low power mode is on, so ${they} can't sync. Turn it off and try again to keep ${them}.`;
  return { title, message: `${reason}\n\n${warning}` };
}

export function differentAccountAlert({ previous, next }: AccountEmails) {
  return {
    title: 'This is a different account',
    message: `This phone's pantry belongs to ${previous}. Combine it with ${next}?`,
  };
}

/** Scrolls when the text is large. The footer stays at the bottom when everything fits. */
function AccountLayout({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['bottom']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {children}
        {footer && <View style={styles.footer}>{footer}</View>}
      </ScrollView>
    </SafeAreaView>
  );
}

function Card({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>{children}</View>
  );
}

function ErrorNotice({ message }: { message: string }) {
  const theme = useTheme();
  useAnnouncement(message);
  return (
    <View
      accessible
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: theme.surface }]}>
      <View style={[styles.dot, { backgroundColor: theme.danger }]} />
      <Text variant="secondary" color="text" style={styles.flexible}>
        {message}
      </Text>
    </View>
  );
}

function Benefit({ icon, title, body }: { icon: SymbolViewProps['name']; title: string; body: string }) {
  const theme = useTheme();
  return (
    <View style={styles.benefit}>
      <Icon name={icon} size={24} tintColor={theme.accentText} />
      <View style={styles.flexible}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="secondary">{body}</Text>
      </View>
    </View>
  );
}

interface SignInViewProps {
  /** `expired`: this phone was signed in and the session ended. */
  variant: 'guest' | 'expired';
  notice: string | null;
  loading: boolean;
  onContinue: () => void;
  /** `expired` only: the way out for someone who will not sign in again. */
  signOut?: { loading: boolean; disabled: boolean; onPress: () => void };
}

export function SignInView({ variant, notice, loading, onContinue, signOut }: SignInViewProps) {
  const isGuest = variant === 'guest';
  return (
    <AccountLayout
      footer={
        <>
          {notice && <ErrorNotice message={notice} />}
          <GoogleButton loading={loading} onPress={onContinue} />
          {!isGuest && signOut && (
            <Button
              kind="secondary"
              label="Sign out"
              loading={signOut.loading}
              disabled={signOut.disabled}
              onPress={signOut.onPress}
            />
          )}
          {isGuest && (
            <Text variant="caption" style={styles.centered}>
              Already use Despensa on another phone? Both pantries are combined. If an item is on both, the newest
              version stays.
            </Text>
          )}
        </>
      }>
      <SignInCard>
        <Text variant="title" accessibilityRole="header">
          {isGuest ? 'Keep your pantry when you change phones' : 'Sign in again'}
        </Text>
        <Text variant="secondary">
          {isGuest
            ? 'Right now this pantry can only be opened on this phone.'
            : "Your session ended. Your pantry is still on this phone, but changes won't sync until you sign in."}
        </Text>
      </SignInCard>
      {isGuest && (
        <Card>
          <Benefit
            icon={{ ios: 'arrow.triangle.2.circlepath', android: 'sync' }}
            title="Same pantry on every phone"
            body="Changes show up within about 30 seconds."
          />
          <Benefit
            icon={{ ios: 'shield', android: 'shield' }}
            title="Safe if you lose this phone"
            body="Sign in on a new one and it all comes back."
          />
        </Card>
      )}
    </AccountLayout>
  );
}

/** The names whose drawings stand on the sign-in card. */
const SIGN_IN_SHELF = ['Milk', 'Coffee', 'Eggs', 'Rice'];

/** The card that says what signing in is for, with a small shelf at its foot. */
function SignInCard({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.signInCard, { backgroundColor: theme.ground }]}>
      <View style={styles.signInText}>{children}</View>
      <View>
        <View style={styles.signInShelf}>
          {SIGN_IN_SHELF.map((name) => (
            <ProductArt key={name} name={name} size={62} />
          ))}
        </View>
        <Plank />
      </View>
    </View>
  );
}

/** A spinner with what is going on. */
export function ProgressView({ title, body }: { title: string; body?: string }) {
  const theme = useTheme();
  useAnnouncement(title);
  return (
    <SafeAreaView edges={['bottom']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.centeredContent}>
        <ActivityIndicator size="large" color={theme.accent} />
        <Text variant="heading" accessibilityRole="header" style={styles.centered}>
          {title}
        </Text>
        {body && (
          <Text variant="secondary" style={styles.centered}>
            {body}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** What went wrong, and a way to try again when that can help. */
function FailedAttemptView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  useAnnouncement(message);
  return (
    <AccountLayout footer={onRetry && <Button label="Try again" onPress={onRetry} />}>
      <Text variant="heading" accessibilityRole="alert">
        {message}
      </Text>
    </AccountLayout>
  );
}

interface AttemptViewProps {
  /** No attempt is running and the last one did not finish. */
  attemptFailed: boolean;
  onRetry: () => void;
}

export function MergingView({ attemptFailed, onRetry }: AttemptViewProps) {
  if (attemptFailed) return <FailedAttemptView message={COMBINING_FAILED_MESSAGE} onRetry={onRetry} />;
  return (
    <ProgressView
      title="Combining your pantries"
      body="Bringing in the items from your other phone. Keep the app open for a moment."
    />
  );
}

interface DeletionViewProps extends AttemptViewProps {
  /** Why the last retry failed. Null shows the general message. */
  notice: string | null;
  /** The server may still finish it, so there is nothing to retry yet. */
  stillRunning: boolean;
}

export function DeletionView({ attemptFailed, notice, stillRunning, onRetry }: DeletionViewProps) {
  if (attemptFailed && stillRunning) return <FailedAttemptView message={DELETION_RUNNING_MESSAGE} />;
  if (attemptFailed) return <FailedAttemptView message={notice ?? DELETION_FAILED_MESSAGE} onRetry={onRetry} />;
  return <ProgressView title="Deleting your account" />;
}

function ProfileCard({ profile }: { profile: AccountProfile }) {
  const theme = useTheme();
  return (
    <Card>
      <View style={styles.profile}>
        <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
          <Text variant="heading" color="accentText">
            {profile.name.trim().charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={styles.flexible}>
          <Text variant="bodyStrong">{profile.name}</Text>
          <Text variant="secondary">{profile.email}</Text>
        </View>
      </View>
    </Card>
  );
}

interface SyncSummary {
  pantryCount: number;
  listCount: number;
  /** Changes that have not reached the account yet. */
  unsyncedCount: number;
  online: boolean;
}

function syncSummary({ pantryCount, listCount, unsyncedCount, online }: SyncSummary) {
  if (unsyncedCount > 0) {
    const title = `${countLabel(unsyncedCount, 'change', 'changes')} waiting to sync`;
    return { title, detail: online ? null : "You're offline." };
  }
  const pantry = countLabel(pantryCount, 'pantry item', 'pantry items');
  return { title: 'Everything is synced', detail: `${pantry} and ${listCount} on your list.` };
}

function SyncCard(props: SyncSummary) {
  const theme = useTheme();
  const { title, detail } = syncSummary(props);
  const dotColor = props.unsyncedCount > 0 ? theme.warning : theme.accent;
  return (
    <Card>
      <View style={styles.syncTitle}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text variant="bodyStrong" style={styles.flexible}>
          {title}
        </Text>
      </View>
      {detail && <Text variant="secondary">{detail}</Text>}
    </Card>
  );
}

interface LinkedViewProps extends SyncSummary {
  profile: AccountProfile | null;
  signingOut: boolean;
  onSignOut: () => void;
  onDelete: () => void;
}

export function LinkedView({ profile, signingOut, onSignOut, onDelete, ...summary }: LinkedViewProps) {
  return (
    <AccountLayout
      footer={
        <>
          <Button kind="secondary" label="Sign out" loading={signingOut} onPress={onSignOut} />
          <Button kind="danger" label="Delete account" disabled={signingOut} onPress={onDelete} />
        </>
      }>
      {profile && <ProfileCard profile={profile} />}
      <SyncCard {...summary} />
    </AccountLayout>
  );
}

function DeletedRow({ title, detail }: { title: string; detail: string }) {
  return (
    <View>
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="secondary">{detail}</Text>
    </View>
  );
}

interface DeleteAccountViewProps {
  pantryCount: number;
  listCount: number;
  notice: string | null;
  deleting: boolean;
  /** Too late to keep the account, and nothing to retry: only the notice is shown. */
  stillRunning: boolean;
  onDelete: () => void;
  onKeep: () => void;
}

export function DeleteAccountView(props: DeleteAccountViewProps) {
  const { pantryCount, listCount, notice, deleting, stillRunning, onDelete, onKeep } = props;
  const choices = (
    <>
      {notice && <ErrorNotice message={notice} />}
      <Text variant="caption" style={styles.centered}>
        {"Google will ask you to confirm it's you."}
      </Text>
      <Button kind="dangerFilled" label="Delete account" loading={deleting} onPress={onDelete} />
      <Button kind="secondary" label="Keep my account" disabled={deleting} onPress={onKeep} />
    </>
  );
  return (
    <AccountLayout
      footer={stillRunning && !deleting ? <ErrorNotice message={DELETION_RUNNING_MESSAGE} /> : choices}>
      <Text variant="title" accessibilityRole="header">
        This deletes your pantry for good
      </Text>
      <Text variant="secondary">{"It can't be undone, and there is no copy to restore."}</Text>
      <Card>
        <DeletedRow title={countLabel(pantryCount, 'pantry item', 'pantry items')} detail={WHERE_DELETED_ITEMS_ARE} />
        <Separator />
        <DeletedRow
          title={countLabel(listCount, 'shopping list item', 'shopping list items')}
          detail={WHERE_DELETED_ITEMS_ARE}
        />
        <Separator />
        <DeletedRow title="Your Despensa account" detail="Your Google account isn't affected" />
      </Card>
    </AccountLayout>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, padding: Spacing.md, gap: Spacing.md },
  centeredContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: Spacing.xl, gap: Spacing.md },
  footer: { marginTop: 'auto', gap: 12 },
  card: { borderRadius: Radius.card, padding: Spacing.md, gap: 12 },
  signInCard: { borderRadius: Radius.card, overflow: 'hidden', gap: Spacing.md },
  signInText: { paddingHorizontal: Spacing.md, paddingTop: Spacing.md, gap: Spacing.sm },
  signInShelf: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end' },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    borderRadius: Radius.card,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flexible: { flex: 1 },
  centered: { textAlign: 'center' },
  benefit: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: Radius.pill, alignItems: 'center', justifyContent: 'center' },
  syncTitle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
