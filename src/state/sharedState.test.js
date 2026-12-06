import { renderHook } from '@testing-library/react';
import {
  useSession,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
  useLocalSaveNotice,
  useGuestTransferNotice,
  useInfoPanelPlaceId,
  usePendingPlaceIds,
  useToastError,
  useSignOutReason,
} from './sharedState';
import { PLACE_CATEGORIES } from '../routing/routes';

// These tests only check the initial values the app relies on. Reading and
// writing a shared value is the make-shared-state-hook library's behavior, and
// seeding the visited places from local storage is covered by
// sharedState.guestMarks.test.js.
describe('sharedState default values', () => {
  const emptyByCategory = () => Object.fromEntries(PLACE_CATEGORIES.map((category) => [category, {}]));

  test('useSession starts signed out', () => {
    const { result } = renderHook(() => useSession());
    expect(result.current[0]).toBeNull();
  });

  test('useSelectedPlaceCategory defaults to us-state', () => {
    const { result } = renderHook(() => useSelectedPlaceCategory());
    expect(result.current[0]).toBe('us-state');
  });

  test('useVisitedPlaceIdsByCategory starts with an empty slice for every category when nothing is saved locally', () => {
    const { result } = renderHook(() => useVisitedPlaceIdsByCategory());
    expect(result.current[0]).toEqual(emptyByCategory());
  });

  test('useLocalSaveNotice starts with no notice', () => {
    const { result } = renderHook(() => useLocalSaveNotice());
    expect(result.current[0]).toBeNull();
  });

  test('useGuestTransferNotice starts with no notice', () => {
    const { result } = renderHook(() => useGuestTransferNotice());
    expect(result.current[0]).toBeNull();
  });

  test('useInfoPanelPlaceId starts with no place selected', () => {
    const { result } = renderHook(() => useInfoPanelPlaceId());
    expect(result.current[0]).toBeNull();
  });

  test('usePendingPlaceIds starts with an empty slice for every category', () => {
    const { result } = renderHook(() => usePendingPlaceIds());
    expect(result.current[0]).toEqual(emptyByCategory());
  });

  test('useToastError starts with no error', () => {
    const { result } = renderHook(() => useToastError());
    expect(result.current[0]).toBeNull();
  });

  test('useSignOutReason starts with no reason', () => {
    const { result } = renderHook(() => useSignOutReason());
    expect(result.current[0]).toBeNull();
  });
});
