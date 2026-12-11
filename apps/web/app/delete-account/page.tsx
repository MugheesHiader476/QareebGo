import type { Metadata } from 'next';
import { LegalPage } from '@/components/doc';
import { SITE } from '@/lib/site';

export const metadata: Metadata = { title: 'Delete your account' };

export default function DeleteAccount() {
	return (
		<LegalPage
			title="Delete your QareebGo account"
			titleUr="اپنا قریب گو اکاؤنٹ ختم کریں"
			en={
				<>
					<h2>In the app</h2>
					<ol className="list-decimal ps-5">
						<li>Open QareebGo and go to Account.</li>
						<li>Tap &quot;Delete my account&quot;.</li>
						<li>Type DELETE, enter your password and confirm.</li>
					</ol>
					<p>
						Deletion is refused until running orders are finished, a shop&apos;s QareebGo bill is
						paid, and a rider has no job and no cash still owed to a shop.
					</p>
					<h2>Without the app</h2>
					<p>
						Send a message from your registered phone number to {SITE.supportPhone} or email{' '}
						{SITE.supportEmail} with &quot;Delete my account&quot;. We confirm your number and
						delete within 7 days.
					</p>
					<h2>What is deleted</h2>
					<ul>
						<li>
							At once: name, phone number, saved addresses, delivery addresses on past orders, push
							tokens, rider location and emergency contact. You are signed out everywhere.
						</li>
						<li>Verification documents (CNIC, licence): within one year of closing.</li>
					</ul>
					<h2>What is kept</h2>
					<p>
						Order, payment and bill records, without your name or phone, as financial records
						required by law. Your number can sign up again later as a new account.
					</p>
				</>
			}
			ur={
				<>
					<h2>ایپ میں</h2>
					<ol className="list-decimal ps-5">
						<li>قریب گو کھولیں اور اکاؤنٹ پر جائیں۔</li>
						<li>&quot;میرا اکاؤنٹ ختم کریں&quot; دبائیں۔</li>
						<li>DELETE لکھیں، اپنا پاس ورڈ ڈالیں اور تصدیق کریں۔</li>
					</ol>
					<p>
						جاری آرڈر مکمل ہونے، دکان کا بل ادا ہونے اور رائیڈر کے پاس کوئی کام یا دکان کی رقم نہ
						ہونے تک اکاؤنٹ ختم نہیں ہوتا۔
					</p>
					<h2>ایپ کے بغیر</h2>
					<p>
						اپنے رجسٹرڈ نمبر سے {SITE.supportPhone} پر پیغام بھیجیں یا {SITE.supportEmail} پر ای میل
						کریں۔ ہم 7 دن میں اکاؤنٹ ختم کر دیں گے۔
					</p>
					<h2>کیا مٹایا جاتا ہے</h2>
					<p>
						فوراً: نام، فون نمبر، پتے، نوٹیفکیشن ٹوکن، رائیڈر کا مقام اور ہنگامی رابطہ۔ تصدیقی
						دستاویزات ایک سال کے اندر۔
					</p>
					<h2>کیا رہتا ہے</h2>
					<p>
						آرڈر اور ادائیگی کا ریکارڈ، آپ کے نام اور نمبر کے بغیر، قانونی مالی ریکارڈ کے طور پر۔
					</p>
				</>
			}
		/>
	);
}
