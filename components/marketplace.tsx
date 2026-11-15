'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { useBasket } from '@/components/basket-provider';
import { Icon } from '@/components/icons';
import { categories, money, products } from '@/lib/products';

export function Marketplace({ fullMarket = false }: { fullMarket?: boolean }) {
	const [category, setCategory] = useState('All essentials');
	const [query, setQuery] = useState('');
	const [sort, setSort] = useState('Recommended');
	const { quantities, changeQuantity, city } = useBasket();
	const [notice, setNotice] = useState('');
	const filtered = products
		.filter(
			(product) =>
				(category === 'All essentials' || product.category === category) &&
				`${product.name} ${product.shop} ${product.category}`
					.toLowerCase()
					.includes(query.toLowerCase().trim()),
		)
		.sort((a, b) =>
			sort === 'Price: low to high'
				? a.price - b.price
				: sort === 'Price: high to low'
					? b.price - a.price
					: 0,
		);
	const visible =
		fullMarket ||
		query ||
		category !== 'All essentials' ||
		sort !== 'Recommended'
			? filtered
			: filtered.slice(0, 4);

	function addProduct(id: string, name: string) {
		changeQuantity(id, 1);
		setNotice(`${name} added to your basket.`);
	}

	return (
		<main id="main-content">
			{!fullMarket ? (
				<section className="hero page-container" aria-labelledby="hero-title">
					<div className="hero-copy">
						<span className="eyebrow">
							<span className="status-dot" />
							BIG LOVE FOR LOCAL
						</span>
						<h1 id="hero-title">
							Your neighborhood.
							<br />
							<span>At your doorstep.</span>
						</h1>
						<p>
							Fresh finds. Everyday essentials. Your favorite local shops.
							<br className="desktop-break" /> All a little closer with
							QareebGo.
						</p>
						<a className="button-primary hero-cta" href="#market">
							Explore the market
							<Icon name="arrow" />
						</a>
						<div className="hero-note">
							<span className="small-check">
								<Icon name="check" width={12} height={12} />
							</span>
							Shop local. Feel good. Repeat.
						</div>
					</div>
					<div className="hero-visual">
						<Image
							src="/images/market.jpg"
							alt="Abundant fresh produce at a neighborhood grocery market"
							fill
							sizes="(max-width: 760px) 100vw, 55vw"
							priority
							className="hero-image"
						/>
						<div className="hero-image-shade" />
						<span className="image-note">
							<Icon name="pin" width={15} height={15} />
							Good things grow close to home.
						</span>
						<div className="freshness-card">
							<span className="freshness-icon">
								<Icon name="leaf" width={23} height={23} />
							</span>
							<div>
								<strong>Picked with care.</strong>
								<span>From your neighborhood, with love.</span>
							</div>
						</div>
						<div className="local-stamp">
							<Icon name="heart" width={19} height={19} />
							<span>
								LOVE LOCAL
								<br />
								<strong>SHOP LOCAL</strong>
							</span>
						</div>
					</div>
				</section>
			) : (
				<section className="page-container shop-intro">
					<span className="eyebrow">
						<span className="status-dot" />
						YOUR LOCAL MARKET
					</span>
					<h1>Everyday good things.</h1>
					<p>Find your next favorite from the shops around you.</p>
				</section>
			)}

			{!fullMarket && (
				<div className="page-container">
					<div className="benefits">
						<div>
							<span className="benefit-icon">
								<Icon name="store" />
							</span>
							<span>
								<strong>Local at heart</strong>
								<small>Discover neighborhood favorites</small>
							</span>
						</div>
						<div>
							<span className="benefit-icon">
								<Icon name="leaf" />
							</span>
							<span>
								<strong>Freshness comes first</strong>
								<small>Good quality, thoughtfully picked</small>
							</span>
						</div>
						<div>
							<span className="benefit-icon">
								<Icon name="bag" />
							</span>
							<span>
								<strong>Everyday, made easier</strong>
								<small>Your essentials in one happy place</small>
							</span>
						</div>
					</div>
				</div>
			)}

			<section
				id="market"
				className="page-container market-section"
				aria-labelledby="category-title">
				<div className="section-heading">
					<div>
						<span className="section-kicker">A LITTLE OF EVERYTHING</span>
						<h2 id="category-title">What’s on your list?</h2>
					</div>
					<p className="section-aside">Big on choice. Close to home.</p>
				</div>
				<div className="category-grid">
					{categories.map((item) => (
						<button
							type="button"
							key={item.name}
							onClick={() => setCategory(item.name)}
							className={`category-card ${category === item.name ? 'selected' : ''}`}
							aria-pressed={category === item.name}>
							<span className="category-icon">
								<Icon name={item.icon} width={28} height={28} />
							</span>
							<strong>{item.name}</strong>
							<small>{item.subtitle}</small>
						</button>
					))}
				</div>

				<div className="products-heading">
					<div>
						<span className="section-kicker">HANDPICKED FOR YOUR EVERYDAY</span>
						<h2>
							{category === 'All essentials'
								? fullMarket
									? 'Explore the market'
									: 'Meet your new favorites'
								: category}
						</h2>
						<p>Little essentials. A whole lot of goodness.</p>
					</div>
					{!fullMarket && (
						<Link href="/shop" className="text-link">
							View all products
							<Icon name="arrow" width={17} height={17} />
						</Link>
					)}
				</div>
				<div className="market-toolbar">
					<div className="search-input">
						<Icon name="search" width={18} height={18} />
						<input
							type="search"
							aria-label="Search products or shops"
							placeholder="Search for something good…"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
						/>
					</div>
					<div className="market-location">
						<span className="status-dot" />
						Browsing in {city}
					</div>
					<div className="hs-dropdown relative inline-flex [--placement:bottom-right]">
						<button
							id="sort-toggle"
							type="button"
							className="hs-dropdown-toggle sort-button"
							aria-expanded="false"
							aria-haspopup="menu">
							<span className="text-muted">Sort:</span> {sort}
							<Icon name="chevron" width={14} height={14} />
						</button>
						<div
							className="hs-dropdown-menu group dropdown-panel hidden opacity-0 hs-dropdown-open:opacity-100"
							role="menu"
							aria-labelledby="sort-toggle">
							{['Recommended', 'Price: low to high', 'Price: high to low'].map(
								(option) => (
									<button
										type="button"
										key={option}
										className="dropdown-item"
										role="menuitemradio"
										aria-checked={sort === option}
										onClick={() => setSort(option)}>
										{option}
										{sort === option && (
											<Icon
												className="ml-auto text-brand"
												name="check"
												width={14}
												height={14}
											/>
										)}
									</button>
								),
							)}
						</div>
					</div>
				</div>

				<p className="sr-only" role="status">
					{visible.length} products shown
				</p>
				<div className="product-grid">
					{visible.map((product) => (
						<article key={product.id} className="product-card">
							<div className="product-image">
								<Image
									src={product.image}
									alt={product.name}
									fill
									sizes="(max-width: 520px) 90vw, (max-width: 1000px) 45vw, 25vw"
									className="object-cover transition-transform duration-500 group-hover:scale-105"
								/>
								<span className={`product-badge ${product.color}`}>
									{product.badge}
								</span>
							</div>
							<div className="product-info">
								<span className="product-shop">
									<Icon name="store" width={12} height={12} />
									{product.shop}
								</span>
								<h3>{product.name}</h3>
								<p className="product-unit">{product.unit}</p>
								<div className="product-bottom">
									<div>
										<strong>{money(product.price)}</strong>
										{product.previousPrice && (
											<del>{money(product.previousPrice)}</del>
										)}
									</div>
									<button
										type="button"
										className={`add-button ${quantities[product.id] ? 'added' : ''}`}
										disabled={quantities[product.id] >= 99}
										onClick={() => addProduct(product.id, product.name)}
										aria-label={`Add ${product.name} to basket`}>
										{quantities[product.id] ? (
											<span>{quantities[product.id]}</span>
										) : (
											<Icon name="plus" width={17} height={17} />
										)}
										<span>{quantities[product.id] ? 'in basket' : 'Add'}</span>
									</button>
								</div>
							</div>
						</article>
					))}
				</div>
				{visible.length === 0 && (
					<div className="no-results">
						<Icon name="search" width={32} height={32} />
						<h3>No matches just yet.</h3>
						<p>Try another search or explore a different category.</p>
						<button
							className="text-link"
							type="button"
							onClick={() => {
								setQuery('');
								setCategory('All essentials');
							}}>
							Clear filters
							<Icon name="arrow" width={16} height={16} />
						</button>
					</div>
				)}
				<p role="status" className="basket-notice">
					{notice}
				</p>
			</section>

			<section
				className="page-container local-banner"
				aria-labelledby="local-title">
				<div className="banner-art">
					<Icon name="store" width={66} height={66} />
					<span className="banner-spark spark-one">✳</span>
					<span className="banner-spark spark-two">✳</span>
				</div>
				<div>
					<span className="section-kicker">SMALL SHOPS. BIG HEART.</span>
					<h2 id="local-title">A better day starts in your neighborhood.</h2>
					<p>
						Behind every local shop is a familiar face. Let’s keep them close.
					</p>
				</div>
				<Link href="/how-it-works" className="button-light">
					Get to know QareebGo
					<Icon name="arrow" width={18} height={18} />
				</Link>
			</section>
			<section className="page-container closing-note">
				<Icon name="heart" width={15} height={15} />
				<span>Thoughtfully local. Happily QareebGo.</span>
			</section>
		</main>
	);
}
