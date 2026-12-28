import { Alert, AppState, type AppStateStatus } from 'react-native';

import { showAlert } from '@/components/show-alert';

it('keeps an alert requested in the background until the app is back, and shows it once', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const remove = jest.fn();
  let changeState: (status: AppStateStatus) => void = () => {};
  // The React Native mock makes it a function, which `jest.replaceProperty` refuses.
  Object.defineProperty(AppState, 'currentState', { value: 'background' });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    changeState = listener as typeof changeState;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });

  showAlert('Title', 'Message');
  expect(alert).not.toHaveBeenCalled();

  changeState('active');
  expect(alert).toHaveBeenCalledWith('Title', 'Message');
  expect(remove).toHaveBeenCalledTimes(1);
});
