import type { Metadata } from 'next';
import { LegalPage } from '@/components/doc';
import { SITE } from '@/lib/site';

export const metadata: Metadata = { title: 'Terms of Use' };

export default function Terms() {
	return (
		<LegalPage
			title="Terms of Use"
			titleUr="استعمال کی شرائط"
			en={
				<>
					<p>
						By using QareebGo you agree to these terms. QareebGo is run by {SITE.businessName},{' '}
						{SITE.city}.
					</p>
					<h2>What QareebGo is</h2>
					<p>
						QareebGo connects buyers with independent local shops and independent riders. Shops sell
						the products; riders deliver them. QareebGo is not the seller.
					</p>
					<h2>Paying</h2>
					<ul>
						<li>
							Buyers pay the shop directly — cash on delivery or a transfer agreed with the shop.
						</li>
						<li>The shop pays the rider&apos;s delivery fee in cash at pickup.</li>
						<li>
							Cash a rider collects for a shop must be handed back to that shop; the shop confirms
							it in the app.
						</li>
						<li>
							Each week shops receive a bill for QareebGo&apos;s commission and delivery share,
							payable within the time shown in the app.
						</li>
					</ul>
					<h2>Refunds and complaints</h2>
					<p>
						If you are not satisfied, complain from the order screen. The shop is responsible for
						refunds. QareebGo staff review complaints and may warn or suspend shops and riders.
					</p>
					<h2>Your account</h2>
					<ul>
						<li>Use your own phone number; keep your password and recovery code private.</li>
						<li>Shops and riders must give true identity documents and keep them current.</li>
						<li>
							Prohibited and restricted goods may not be listed. We may remove listings and suspend
							accounts that break these terms or the law.
						</li>
					</ul>
					<h2>Limits</h2>
					<p>
						The service is provided as it is. To the extent the law allows, QareebGo is not
						responsible for the quality of goods sold by shops.
					</p>
					<h2>Law</h2>
					<p>These terms are governed by the laws of Pakistan.</p>
					<h2>Contact</h2>
					<p>
						{SITE.supportEmail} · {SITE.supportPhone}
					</p>
				</>
			}
			ur={
				<>
					<p>قریب گو استعمال کر کے آپ ان شرائط سے متفق ہوتے ہیں۔</p>
					<h2>قریب گو کیا ہے</h2>
					<p>
						قریب گو خریداروں کو مقامی دکانوں اور آزاد رائیڈرز سے ملاتا ہے۔ سامان دکان بیچتی ہے اور
						رائیڈر پہنچاتا ہے۔ قریب گو بیچنے والا نہیں ہے۔
					</p>
					<h2>ادائیگی</h2>
					<ul>
						<li>خریدار رقم براہِ راست دکان کو دیتا ہے۔</li>
						<li>دکان رائیڈر کو ڈلیوری کی فیس پِک اپ پر نقد دیتی ہے۔</li>
						<li>رائیڈر جو نقد رقم وصول کرے وہ دکان کو واپس کرے؛ دکان ایپ میں تصدیق کرتی ہے۔</li>
						<li>دکانوں کو ہر ہفتے قریب گو کے کمیشن اور ڈلیوری حصے کا بل ملتا ہے۔</li>
					</ul>
					<h2>رقم واپسی اور شکایات</h2>
					<p>
						مطمئن نہ ہوں تو آرڈر کی اسکرین سے شکایت کریں۔ رقم واپسی دکان کی ذمہ داری ہے۔ قریب گو کا
						عملہ شکایات دیکھتا ہے اور دکان یا رائیڈر کو تنبیہ یا معطل کر سکتا ہے۔
					</p>
					<h2>اکاؤنٹ</h2>
					<p>
						اپنا فون نمبر استعمال کریں اور اپنا پاس ورڈ اور ریکوری کوڈ کسی کو نہ بتائیں۔ ممنوعہ
						اشیاء نہیں بیچی جا سکتیں۔ شرائط توڑنے والے اکاؤنٹ معطل ہو سکتے ہیں۔
					</p>
					<h2>قانون</h2>
					<p>یہ شرائط پاکستان کے قوانین کے تحت ہیں۔</p>
				</>
			}
		/>
	);
}
