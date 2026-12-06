import { act, renderHook, waitFor } from '@testing-library/react';

jest.mock('../services/visitRecordApiClient', () => ({
  listPublicVisitedPlaces: jest.fn(),
}));

import { listPublicVisitedPlaces } from '../services/visitRecordApiClient';
import { usePublicVisitedPlacesLoader } from './usePublicVisitedPlacesLoader';

describe('usePublicVisitedPlacesLoader', () => {
  beforeEach(() => {
    listPublicVisitedPlaces.mockReset();
  });

  it('loads and shapes the link owner places', async () => {
    listPublicVisitedPlaces.mockResolvedValue(['CA', 'NV']);

    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader('alice', 'us-state')
    );

    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.visitedPlaceIds).toEqual({ CA: true, NV: true });
    expect(listPublicVisitedPlaces).toHaveBeenCalledWith(
      'alice',
      'us-state'
    );
  });

  it('does not request data without a public owner id', () => {
    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader(null, 'country')
    );

    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({});
    expect(listPublicVisitedPlaces).not.toHaveBeenCalled();
  });

  it('reports errors and retries the same public request', async () => {
    listPublicVisitedPlaces
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(['FR']);

    const { result } = renderHook(() =>
      usePublicVisitedPlacesLoader('alice', 'country')
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.visitedPlaceIds).toEqual({ FR: true });
    expect(listPublicVisitedPlaces).toHaveBeenCalledTimes(2);
  });

  it('clears a previous owner\'s places while the next owner is loading, and when the owner is removed', async () => {
    listPublicVisitedPlaces.mockResolvedValueOnce(['CA']).mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ username }) => usePublicVisitedPlacesLoader(username, 'us-state'),
      { initialProps: { username: 'alice' } }
    );
    await waitFor(() => expect(result.current.visitedPlaceIds).toEqual({ CA: true }));

    rerender({ username: 'bob' });
    expect(result.current.status).toBe('loading');
    expect(result.current.visitedPlaceIds).toEqual({});

    rerender({ username: null });
    expect(result.current.status).toBe('ready');
    expect(result.current.visitedPlaceIds).toEqual({});
    expect(listPublicVisitedPlaces).toHaveBeenCalledTimes(2);
  });

  describe('when the owner or category changes while a request is still in flight', () => {
    function deferredRequests() {
      const requests = [];
      listPublicVisitedPlaces.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            requests.push({ resolve, reject });
          })
      );
      return requests;
    }

    it.each([
      ['username', { username: 'alice', category: 'us-state' }, { username: 'bob', category: 'us-state' }],
      ['category', { username: 'alice', category: 'us-state' }, { username: 'alice', category: 'country' }],
    ])('ignores the late result of the earlier request when the %s changes', async (_name, first, second) => {
      const requests = deferredRequests();
      const { result, rerender } = renderHook(
        ({ username, category }) => usePublicVisitedPlacesLoader(username, category),
        { initialProps: first }
      );
      rerender(second);
      expect(listPublicVisitedPlaces).toHaveBeenNthCalledWith(1, first.username, first.category);
      expect(listPublicVisitedPlaces).toHaveBeenNthCalledWith(2, second.username, second.category);

      await act(async () => {
        requests[1].resolve(['NV']);
      });
      expect(result.current.visitedPlaceIds).toEqual({ NV: true });

      await act(async () => {
        requests[0].resolve(['CA']);
      });

      expect(result.current.status).toBe('ready');
      expect(result.current.visitedPlaceIds).toEqual({ NV: true });
    });

    it('ignores the late failure of the earlier request', async () => {
      const requests = deferredRequests();
      const { result, rerender } = renderHook(
        ({ username }) => usePublicVisitedPlacesLoader(username, 'us-state'),
        { initialProps: { username: 'alice' } }
      );
      rerender({ username: 'bob' });
      await act(async () => {
        requests[1].resolve(['NV']);
      });

      await act(async () => {
        requests[0].reject(new Error('late failure'));
      });

      expect(result.current.status).toBe('ready');
      expect(result.current.visitedPlaceIds).toEqual({ NV: true });
    });

  });
});
