import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon, type IconName } from '@/components/icons';

export const metadata: Metadata = { title: 'How it works' };

const steps: { title: string; description: string; icon: IconName }[] = [
	{
		title: 'Find your good things',
		description:
			'Explore everyday essentials from our sample neighborhood shops. Search for a favorite or browse a category.',
		icon: 'search',
	},
	{
		title: 'Make a little basket',
		description:
			'Add the things you love, adjust quantities, and see your subtotal. Your basket follows you as you explore.',
		icon: 'bag',
	},
	{
		title: 'Help us shape what’s next',
		description:
			'This is the first look at QareebGo. Real shops, ordering, and delivery will come with a future launch.',
		icon: 'heart',
	},
];
const questions = [
	{
		question: 'Can I place a real order?',
		answer:
			'Not yet. This is a working marketplace demo with sample products and prices. Checkout, payments, seller accounts, and delivery services are not connected.',
	},
	{
		question: 'Which cities can I explore?',
		answer:
			'You can switch between Lahore, Karachi, and Islamabad in the location menu. These are demo locations showing the same sample catalog, rather than confirmed delivery areas.',
	},
	{
		question: 'Will my basket be saved?',
		answer:
			'Your basket stays with you when you navigate between pages. Refreshing or closing the page clears it. No account or personal information is needed to try the demo.',
	},
	{
		question: 'What is QareebGo all about?',
		answer:
			'QareebGo is about bringing neighborhood shopping a little closer: fresh essentials, everyday favorites, and the local businesses that make a neighborhood feel like home.',
	},
];

export default function HowItWorksPage() {
	return (
		<main id="main-content" className="page-container how-page">
			<div className="how-heading">
				<span className="eyebrow">
					<span className="status-dot" />
					LOCAL FEELS GOOD
				</span>
				<h1>
					A little closer.
					<br />
					<span>A whole lot easier.</span>
				</h1>
				<p>Meet QareebGo, a neighborhood marketplace in the making.</p>
			</div>
			<div className="steps-grid">
				{steps.map((step, index) => (
					<article className="step-card" key={step.title}>
						<span className="step-icon">
							<Icon name={step.icon} width={28} height={28} />
						</span>
						<span className="step-number">0{index + 1}</span>
						<h2>{step.title}</h2>
						<p>{step.description}</p>
					</article>
				))}
			</div>
			<section className="faq-section" aria-labelledby="faq-title">
				<div>
					<span className="section-kicker">A FEW GOOD QUESTIONS</span>
					<h2 id="faq-title">Glad you asked.</h2>
					<p>Here’s a little more about your local market.</p>
					<Link href="/shop" className="button-primary mt-7">
						Explore the market
						<Icon name="arrow" />
					</Link>
				</div>
				<div className="hs-accordion-group">
					{questions.map((item, index) => (
						<div
							className="hs-accordion faq-item"
							id={`faq-${index}`}
							key={item.question}>
							<h3>
								<button
									type="button"
									id={`faq-toggle-${index}`}
									className="hs-accordion-toggle"
									aria-expanded="false"
									aria-controls={`faq-answer-${index}`}>
									{item.question}
									<Icon
										name="plus"
										className="hs-accordion-active:rotate-45 transition-transform"
										width={18}
										height={18}
									/>
								</button>
							</h3>
							<div
								id={`faq-answer-${index}`}
								className="hs-accordion-content hidden overflow-hidden transition-[height] duration-300"
								role="region"
								aria-labelledby={`faq-toggle-${index}`}>
								<p>{item.answer}</p>
							</div>
						</div>
					))}
				</div>
			</section>
		</main>
	);
}
