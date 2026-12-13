import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
	default: {
		getItem: vi.fn(async () => null),
		setItem: vi.fn(async () => undefined),
		removeItem: vi.fn(async () => undefined),
	},
}));

const { flushStockQueue, isRetryable, useStockQueue } = await import('./stock-queue');

const A = '0190f000-0000-7000-8000-00000000000a';
const B = '0190f000-0000-7000-8000-00000000000b';
const offline = Object.assign(new Error('No internet'), { isNetwork: true, status: 0 });

describe('offline stock switches (D-106)', () => {
	beforeEach(() =>
		useStockQueue.setState({ pending: {}, offline: false, refused: null, sending: false }),
	);

	it('the latest choice per product wins and goes in one request', async () => {
		useStockQueue.getState().set(A, false);
		useStockQueue.getState().set(A, true);
		useStockQueue.getState().set(B, false);
		const send = vi.fn(async () => ({ updated: 2 }));
		expect(await flushStockQueue(send)).toBe(0);
		expect(send).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledWith([
			{ id: A, inStock: true },
			{ id: B, inStock: false },
		]);
	});

	it('no signal: everything is kept and sent on the next try', async () => {
		useStockQueue.getState().set(A, false);
		const failing = vi.fn(async () => {
			throw offline;
		});
		expect(await flushStockQueue(failing)).toBe(1);
		expect(useStockQueue.getState()).toMatchObject({ offline: true, pending: { [A]: false } });

		const ok = vi.fn(async () => ({ updated: 1 }));
		expect(await flushStockQueue(ok)).toBe(0);
		expect(useStockQueue.getState().offline).toBe(false);
	});

	it('a switch flipped again while sending is not lost', async () => {
		useStockQueue.getState().set(A, false);
		const send = vi.fn(async () => {
			if (send.mock.calls.length === 1) useStockQueue.getState().set(A, true);
			return { updated: 1 };
		});
		expect(await flushStockQueue(send)).toBe(0);
		expect(send).toHaveBeenNthCalledWith(2, [{ id: A, inStock: true }]);
	});

	it('a refusal from the server is shown once and not retried forever', async () => {
		useStockQueue.getState().set(A, false);
		const refuse = vi.fn(async () => {
			throw Object.assign(new Error('Not found'), { status: 404, code: 'NOT_FOUND' });
		});
		expect(await flushStockQueue(refuse)).toBe(0);
		expect(useStockQueue.getState().refused).toMatchObject({ status: 404 });
		expect(isRetryable({ status: 503 })).toBe(true);
		expect(isRetryable({ status: 422 })).toBe(false);
	});
});
