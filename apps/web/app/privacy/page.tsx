import type { Metadata } from 'next';
import { LegalPage } from '@/components/doc';
import { SITE } from '@/lib/site';

export const metadata: Metadata = { title: 'Privacy Policy' };

export default function Privacy() {
	return (
		<LegalPage
			title="Privacy Policy"
			titleUr="رازداری کی پالیسی"
			en={
				<>
					<p>
						QareebGo is run by {SITE.businessName}, {SITE.city} (&quot;we&quot;). This policy
						explains what the QareebGo Android app collects, why, who sees it and how you can delete
						it.
					</p>
					<h2>What we collect</h2>
					<ul>
						<li>
							<b>Everyone:</b> phone number and password (to sign in; the password is stored only as
							a one-way hash), name, language, and device push token.
						</li>
						<li>
							<b>Buyers:</b> delivery addresses and map pins, orders, ratings and complaints.
						</li>
						<li>
							<b>Shop owners:</b> shop details and location, product photos, CNIC number and CNIC
							photos for verification, payment references and screenshots for QareebGo bills.
						</li>
						<li>
							<b>Riders:</b> CNIC, driving licence and vehicle photos, an emergency contact, and
							<b>
								{' '}
								precise location while you are online or on a job, including when the app is in the
								background (a notification shows while it is on)
							</b>{' '}
							— used only to offer nearby jobs and show the buyer where the parcel is. Location
							stops when you go offline.
						</li>
						<li>
							<b>Technical:</b> error reports and security logs (no phone numbers, codes or
							addresses are written to logs).
						</li>
					</ul>
					<h2>How it is used</h2>
					<p>
						To run orders and deliveries, verify shops and riders, prevent fraud, send order push
						notifications, settle weekly bills, and handle complaints. We do not sell your data and
						do not show ads.
					</p>
					<h2>Who sees it</h2>
					<ul>
						<li>
							The shop you order from sees your name, phone and delivery address for that order.
						</li>
						<li>The rider on your order sees the pickup and drop point and a contact number.</li>
						<li>
							Service providers that host our servers, send push notifications, and store files —
							only to provide those services.
						</li>
						<li>Authorities, when Pakistani law requires it.</li>
					</ul>
					<h2>Security</h2>
					<p>
						Data is sent over HTTPS. CNIC numbers are encrypted. Verification photos are private,
						watermarked when viewed, and every staff view is recorded.
					</p>
					<h2>How long we keep it</h2>
					<p>
						Account data is kept while your account is open. Order and payment records are kept as
						financial records. Verification documents are removed one year after an account closes.
					</p>
					<h2>Deleting your account</h2>
					<p>
						In the app: Account → Delete my account. Or see{' '}
						<a href="/delete-account">Delete your account</a>.
					</p>
					<h2>Children</h2>
					<p>QareebGo is not meant for children under 18.</p>
					<h2>Contact</h2>
					<p>
						{SITE.supportEmail} · {SITE.supportPhone}
					</p>
				</>
			}
			ur={
				<>
					<p>
						قریب گو {SITE.businessName}، {SITE.city} چلاتا ہے۔ یہ پالیسی بتاتی ہے کہ ایپ کون سی
						معلومات لیتی ہے، کیوں، کون دیکھتا ہے اور آپ انہیں کیسے مٹا سکتے ہیں۔
					</p>
					<h2>ہم کیا لیتے ہیں</h2>
					<ul>
						<li>
							سب: فون نمبر اور پاس ورڈ (لاگ اِن کے لیے؛ پاس ورڈ صرف ناقابلِ واپسی ہیش کی صورت میں
							محفوظ)، نام، زبان، نوٹیفکیشن ٹوکن۔
						</li>
						<li>خریدار: ڈلیوری کے پتے اور نقشے کا نشان، آرڈر، ریٹنگ اور شکایات۔</li>
						<li>
							دکاندار: دکان کی تفصیل اور جگہ، اشیاء کی تصاویر، تصدیق کے لیے شناختی کارڈ نمبر اور
							تصاویر، بل کی ادائیگی کے حوالے اور اسکرین شاٹ۔
						</li>
						<li>
							رائیڈر: شناختی کارڈ، ڈرائیونگ لائسنس، گاڑی کی تصاویر، ہنگامی رابطہ، اور
							<b> آن لائن یا کام پر ہوتے ہوئے درست مقام، ایپ بند ہو تب بھی</b> — صرف قریبی کام
							دکھانے اور خریدار کو پارسل کی جگہ دکھانے کے لیے۔ آف لائن ہوتے ہی مقام بند ہو جاتا ہے۔
						</li>
					</ul>
					<h2>استعمال</h2>
					<p>
						آرڈر اور ڈلیوری چلانا، دکانوں اور رائیڈرز کی تصدیق، دھوکہ روکنا، پُش اطلاعات بھیجنا، ہفتہ
						وار بل اور شکایات۔ ہم آپ کا ڈیٹا نہیں بیچتے اور اشتہار نہیں دکھاتے۔
					</p>
					<h2>کون دیکھتا ہے</h2>
					<p>
						جس دکان سے آپ آرڈر کریں وہ اس آرڈر کے لیے آپ کا نام، فون اور پتہ دیکھتی ہے؛ رائیڈر پِک اپ
						اور ڈراپ کی جگہ دیکھتا ہے؛ سرور اور نوٹیفکیشن فراہم کرنے والی کمپنیاں؛ اور قانون کے
						مطابق سرکاری ادارے۔
					</p>
					<h2>کتنی دیر رکھتے ہیں</h2>
					<p>
						اکاؤنٹ کھلا ہونے تک۔ آرڈر اور ادائیگی کا ریکارڈ مالی ریکارڈ کے طور پر رہتا ہے۔ تصدیقی
						دستاویزات اکاؤنٹ بند ہونے کے ایک سال بعد مٹا دی جاتی ہیں۔
					</p>
					<h2>اکاؤنٹ مٹانا</h2>
					<p>ایپ میں: اکاؤنٹ ← میرا اکاؤنٹ ختم کریں۔</p>
					<h2>رابطہ</h2>
					<p>
						{SITE.supportEmail} · {SITE.supportPhone}
					</p>
				</>
			}
		/>
	);
}
