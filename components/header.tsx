'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Brand } from '@/components/brand';
import { useBasket } from '@/components/basket-provider';
import { Icon } from '@/components/icons';
import { money, products } from '@/lib/products';

export function Header() {
	const pathname = usePathname();
	const { count, city, setCity, quantities, total, changeQuantity } =
		useBasket();

	// These DOM-owned Preline nodes remount on navigation, while basket state
	// stays in the root provider. This prevents duplicate listeners on shared UI.
	return (
		<div key={pathname}>
			<div className="announcement">
				<Icon name="leaf" width={14} height={14} />
				<span>A little closer. A little fresher. A lot more local.</span>
				<span className="announcement-right">
					Your neighborhood marketplace
				</span>
			</div>
			<header className="site-header">
				<div className="page-container header-inner">
					<Brand />
					<div className="hs-dropdown relative inline-flex [--placement:bottom-left]">
						<button
							id="location-toggle"
							type="button"
							className="hs-dropdown-toggle location-button"
							aria-expanded="false"
							aria-haspopup="menu">
							<span className="location-icon">
								<Icon name="pin" />
							</span>
							<span>
								<span className="location-label">Browsing in</span>
								<strong>{city}, Pakistan</strong>
							</span>
							<Icon name="chevron" width={15} height={15} />
						</button>
						<div
							className="hs-dropdown-menu group dropdown-panel hidden opacity-0 hs-dropdown-open:opacity-100"
							role="menu"
							aria-labelledby="location-toggle">
							<p className="dropdown-caption">Choose a demo location</p>
							{['Lahore', 'Karachi', 'Islamabad'].map((location) => (
								<button
									key={location}
									type="button"
									role="menuitemradio"
									aria-checked={city === location}
									onClick={() => setCity(location)}
									className="dropdown-item">
									<Icon name="pin" width={16} height={16} />
									{location}
									{city === location && (
										<Icon
											className="ml-auto text-brand"
											name="check"
											width={16}
											height={16}
										/>
									)}
								</button>
							))}
						</div>
					</div>
					<nav aria-label="Main navigation" className="desktop-nav">
						<Link
							className={pathname === '/shop' ? 'active-link' : ''}
							href="/shop">
							Explore the market
						</Link>
						<Link
							className={pathname === '/how-it-works' ? 'active-link' : ''}
							href="/how-it-works">
							How it works
						</Link>
					</nav>
					<button
						type="button"
						className="basket-button"
						data-hs-overlay="#basket-drawer"
						aria-haspopup="dialog"
						aria-controls="basket-drawer"
						aria-label={`Open basket, ${count} items`}>
						<Icon name="bag" />
						<span className="basket-label">My basket</span>
						<span className="basket-count">{count}</span>
					</button>
					<div className="hs-dropdown relative mobile-menu">
						<button
							id="mobile-nav-toggle"
							type="button"
							className="hs-dropdown-toggle icon-button"
							aria-label="Open navigation"
							aria-expanded="false"
							aria-haspopup="menu">
							<Icon name="menu" />
						</button>
						<div
							className="hs-dropdown-menu dropdown-panel hidden opacity-0 hs-dropdown-open:opacity-100"
							role="menu"
							aria-labelledby="mobile-nav-toggle">
							<Link role="menuitem" className="dropdown-item" href="/shop">
								Explore the market
							</Link>
							<Link
								role="menuitem"
								className="dropdown-item"
								href="/how-it-works">
								How it works
							</Link>
						</div>
					</div>
				</div>
			</header>
			<div
				id="basket-drawer"
				className="hs-overlay hidden fixed inset-y-0 end-0 z-80 w-full max-w-md bg-white shadow-xl translate-x-full hs-overlay-open:translate-x-0 transition-transform duration-300"
				role="dialog"
				tabIndex={-1}
				aria-labelledby="basket-title">
				<div className="flex h-full flex-col">
					<div className="flex items-center justify-between border-b border-line p-6">
						<h2 id="basket-title" className="text-xl font-bold">
							Your basket <span className="text-muted">({count})</span>
						</h2>
						<button
							type="button"
							className="icon-button"
							aria-label="Close basket"
							data-hs-overlay="#basket-drawer">
							<Icon name="close" />
						</button>
					</div>
					<div className="flex-1 overflow-y-auto p-6">
						{count === 0 ? (
							<div className="empty-basket">
								<span className="empty-icon">
									<Icon name="bag" width={36} height={36} />
								</span>
								<h3>Good things belong here.</h3>
								<p>Explore the market and add a few local favorites.</p>
								<button
									type="button"
									className="button-primary mt-6"
									data-hs-overlay="#basket-drawer">
									Keep exploring
									<Icon name="arrow" />
								</button>
							</div>
						) : (
							<ul className="space-y-6">
								{products
									.filter((product) => quantities[product.id] > 0)
									.map((product) => (
										<li key={product.id} className="flex gap-4">
											<Image
												src={product.image}
												alt={product.name}
												width={76}
												height={76}
												className="h-19 w-19 rounded-xl object-cover"
											/>
											<div className="min-w-0 flex-1">
												<h3 className="font-semibold">{product.name}</h3>
												<p className="mt-1 text-sm text-muted">
													{product.unit} · {money(product.price)}
												</p>
												<div className="mt-3 flex items-center justify-between">
													<div className="quantity-control">
														<button
															aria-label={`Remove one ${product.name}`}
															onClick={() => changeQuantity(product.id, -1)}>
															<Icon name="minus" width={14} height={14} />
														</button>
														<span>{quantities[product.id]}</span>
														<button
															aria-label={`Add one ${product.name}`}
															disabled={quantities[product.id] >= 99}
															onClick={() => changeQuantity(product.id, 1)}>
															<Icon name="plus" width={14} height={14} />
														</button>
													</div>
													<strong className="text-sm">
														{money(product.price * quantities[product.id])}
													</strong>
												</div>
											</div>
										</li>
									))}
							</ul>
						)}
					</div>
					<div className="border-t border-line p-6">
						<div className="mb-4 flex justify-between text-lg font-bold">
							<span>Subtotal</span>
							<span>{money(total)}</span>
						</div>
						<p className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-muted">
							You’re exploring a demo marketplace. Checkout, payments, and
							deliveries aren’t available yet. Your basket stays with you while
							you browse, and resets on refresh.
						</p>
					</div>
				</div>
			</div>
		</div>
	);
}
