import { renderHook } from '@testing-library/react';
import {
  useSession,
  useSelectedPlaceCategory,
  useVisitedPlaceIdsByCategory,
  useInfoPanelPlaceId,
  usePendingPlaceIds,
  useToastError,
} from './sharedState';

const EMPTY_BY_CATEGORY = { 'us-state': {}, 'us-county': {}, 'canada-state': {}, country: {} };

describe('sharedState hooks', () => {
  test('default values', () => {
    expect(renderHook(() => useSession()).result.current[0]).toBeNull();
    expect(renderHook(() => useSelectedPlaceCategory()).result.current[0]).toBe('us-state');
    expect(renderHook(() => useVisitedPlaceIdsByCategory()).result.current[0]).toEqual(EMPTY_BY_CATEGORY);
    expect(renderHook(() => useInfoPanelPlaceId()).result.current[0]).toBeNull();
    expect(renderHook(() => usePendingPlaceIds()).result.current[0]).toEqual(EMPTY_BY_CATEGORY);
    expect(renderHook(() => useToastError()).result.current[0]).toBeNull();
  });
});
