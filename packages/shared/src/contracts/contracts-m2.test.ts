import { describe, expect, it } from 'vitest';
import {
	createCategoryBody,
	masterProductImportRow,
	suggestCategoryBody,
	updateCategoryBody,
	updateMasterProductBody,
} from './catalog';
import { bulkStockBody, createProductBody, updateProductBody } from './products';
import {
	APPROVAL_CHECKLIST,
	checklistFor,
	approveVerificationBody,
	attachDocumentBody,
	createShopBody,
	payoutInput,
	shopHoursSchema,
	updateOnboardingBody,
} from './shops';

const uuid = '01a1dd00-0000-7000-8000-000000000001';

describe('catalog contracts', () => {
	it('categories need a dashed slug and an Urdu name written in Urdu', () => {
		const base = {
			slug: 'kites',
			nameEn: 'Kites',
			nameUr: 'پتنگ',
			nameRoman: 'Patang',
			defaultSizeClass: 'S',
		};
		expect(createCategoryBody.parse(base)).toMatchObject({ parentId: null, isRestricted: false });
		expect(createCategoryBody.safeParse({ ...base, slug: 'Kites Big' }).success).toBe(false);
		expect(createCategoryBody.safeParse({ ...base, nameUr: 'Patang' }).success).toBe(false);
		expect(updateCategoryBody.safeParse({}).success).toBe(false);
		expect(updateCategoryBody.parse({ isActive: false })).toEqual({ isActive: false });
	});

	it('suggestion text is 2–120 characters; barcodes are 8–14 digits', () => {
		expect(suggestCategoryBody.parse({ text: '  cheeni ' }).text).toBe('cheeni');
		expect(suggestCategoryBody.safeParse({ text: 'x' }).success).toBe(false);
		expect(suggestCategoryBody.safeParse({ text: 'ab', barcode: '123' }).success).toBe(false);
	});

	it('master product imports convert numbers and reject unknown columns', () => {
		expect(
			masterProductImportRow.parse({
				categorySlug: 'tea',
				nameEn: 'Tapal 950g',
				weightGrams: '950',
			}),
		).toMatchObject({
			weightGrams: 950,
		});
		expect(
			masterProductImportRow.safeParse({ categorySlug: 'tea', nameEn: 'Tapal', colour: 'red' })
				.success,
		).toBe(false);
		expect(updateMasterProductBody.safeParse({}).success).toBe(false);
		expect(updateMasterProductBody.parse({ isActive: false })).toEqual({ isActive: false });
	});
});

describe('shop onboarding contracts', () => {
	it('payout numbers depend on the method', () => {
		expect(
			payoutInput.safeParse({
				method: 'JAZZCASH',
				accountTitle: 'Ali Khan',
				accountNumber: '0300 1234567',
			}).success,
		).toBe(true);
		expect(
			payoutInput.safeParse({
				method: 'EASYPAISA',
				accountTitle: 'Ali Khan',
				accountNumber: '12345',
			}).success,
		).toBe(false);
		expect(
			payoutInput.safeParse({
				method: 'BANK',
				accountTitle: 'Ali Khan',
				accountNumber: 'PK36SCBL0000001123456702',
				bankName: 'SCB',
			}).success,
		).toBe(true);
		expect(
			payoutInput.safeParse({
				method: 'BANK',
				accountTitle: 'Ali Khan',
				accountNumber: '0123456789',
			}).success,
		).toBe(false); // bank name
		expect(payoutInput.safeParse({ method: 'OFFICE', accountTitle: 'Ali Khan' }).success).toBe(
			true,
		);
	});

	it('opening hours: 24-hour times, each day once, closed days need no times', () => {
		expect(
			shopHoursSchema.safeParse([{ weekday: 0, opensAt: null, closesAt: null, closed: true }])
				.success,
		).toBe(true);
		expect(
			shopHoursSchema.safeParse([{ weekday: 0, opensAt: '9:00', closesAt: '21:00' }]).success,
		).toBe(false);
		expect(
			shopHoursSchema.safeParse([
				{ weekday: 1, opensAt: '09:00', closesAt: '21:00' },
				{ weekday: 1, opensAt: '10:00', closesAt: '20:00' },
			]).success,
		).toBe(false);
	});

	it('location is sent as a pair, and updates must change something', () => {
		const shop = {
			name: 'Ali Store',
			shopType: 'GROCERY',
			landmarkText: 'Near masjid',
			lat: 31.27,
			lng: 72.31,
		};
		expect(createShopBody.safeParse(shop).success).toBe(true);
		expect(createShopBody.safeParse({ ...shop, shopType: 'CASINO' }).success).toBe(false);
		expect(updateOnboardingBody.safeParse({ lat: 31.2 }).success).toBe(false);
		expect(updateOnboardingBody.safeParse({}).success).toBe(false);
		expect(updateOnboardingBody.parse({ cnic: '35202-1234567-3' }).cnic).toBe('3520212345673');
		expect(
			attachDocumentBody.safeParse({ docType: 'SHOP_FRONT', fileId: uuid, capturedLat: 31 })
				.success,
		).toBe(false);
		expect(attachDocumentBody.safeParse({ docType: 'PASSPORT', fileId: uuid }).success).toBe(false);
	});

	it('approval checklists: shops and riders each have their own (the server checks all are ticked)', () => {
		const all = Object.fromEntries(APPROVAL_CHECKLIST.map((k) => [k, true]));
		expect(approveVerificationBody.safeParse({ checklist: all }).success).toBe(true);
		expect(approveVerificationBody.safeParse({ checklist: { adult: false } }).success).toBe(false);
		expect(checklistFor('SHOP')).toEqual(APPROVAL_CHECKLIST);
		expect(checklistFor('RIDER')).toContain('licenceValid');
	});
});

describe('product contracts', () => {
	const base = { name: 'Dalda 1L', categoryId: uuid, pricePaisa: 60_000 };

	it('prices are whole paisa from Rs 1; the "was" price must be higher', () => {
		expect(createProductBody.safeParse(base).success).toBe(true);
		expect(createProductBody.safeParse({ ...base, pricePaisa: 99 }).success).toBe(false);
		expect(createProductBody.safeParse({ ...base, pricePaisa: 100.5 }).success).toBe(false);
		expect(createProductBody.safeParse({ ...base, compareAtPaisa: 60_000 }).success).toBe(false);
		expect(createProductBody.safeParse({ ...base, compareAtPaisa: 70_000 }).success).toBe(true);
	});

	it('tracked stock needs a quantity; at most 5 photos', () => {
		expect(createProductBody.safeParse({ ...base, stockMode: 'TRACKED' }).success).toBe(false);
		expect(
			createProductBody.safeParse({ ...base, stockMode: 'TRACKED', stockQty: 3 }).success,
		).toBe(true);
		expect(
			createProductBody.safeParse({ ...base, imageFileIds: Array(6).fill(uuid) }).success,
		).toBe(false);
		expect(updateProductBody.safeParse({}).success).toBe(false);
		expect(updateProductBody.parse({ hidden: true })).toEqual({ hidden: true });
		expect(bulkStockBody.safeParse({ items: [] }).success).toBe(false);
	});
});
