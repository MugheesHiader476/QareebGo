import type { Metadata } from 'next';
import { Marketplace } from '@/components/marketplace';

export const metadata: Metadata = { title: 'Explore the market' };

export default function ShopPage() {
	return <Marketplace fullMarket />;
}
