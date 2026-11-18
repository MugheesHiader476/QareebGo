/** Sections of the Catalog area + the notice line set by actions (?notice= / ?error=). */
import { Notice, Tabs } from '@/components/ui';

const ITEMS = [
	{ key: 'categories', label: 'Categories', href: '/catalog' },
	{ key: 'suggestions', label: 'Suggested search words', href: '/catalog/suggestions' },
	{ key: 'master', label: 'Master products', href: '/catalog/master' },
	{ key: 'moderation', label: 'Product review', href: '/catalog/moderation' },
];

export function CatalogTabs({
	active,
	notice,
	error,
}: {
	active: string;
	notice?: string;
	error?: string;
}) {
	return (
		<div className="space-y-4">
			<Tabs items={ITEMS} active={active} />
			{error ? <Notice>{error.slice(0, 600)}</Notice> : null}
			{notice ? <Notice tone="done">{notice.slice(0, 600)}</Notice> : null}
		</div>
	);
}
