import type { Metadata } from 'next';
import { LegalPage } from '@/components/doc';
import { SITE } from '@/lib/site';

export const metadata: Metadata = { title: 'Support' };

export default function Support() {
	return (
		<LegalPage
			title="Support"
			titleUr="مدد"
			en={
				<>
					<p>
						<b>Problem with an order?</b> Open the order in the app and tap &quot;Complain&quot; —
						it reaches the shop and QareebGo staff with the order details.
					</p>
					<p>
						<b>Anything else:</b> WhatsApp or call {SITE.supportPhone}, or email {SITE.supportEmail}
						. Never share your password or recovery code with anyone — QareebGo staff will never ask
						for them. Lost both? Contact us: we check that the account is yours and give you a
						one-time reset code.
					</p>
					<p>
						{SITE.businessName}, {SITE.city}
					</p>
				</>
			}
			ur={
				<>
					<p>
						<b>آرڈر میں مسئلہ؟</b> ایپ میں آرڈر کھولیں اور &quot;شکایت&quot; دبائیں۔
					</p>
					<p>
						<b>باقی سب:</b> {SITE.supportPhone} پر واٹس ایپ یا کال کریں، یا {SITE.supportEmail} پر
						ای میل کریں۔ اپنا پاس ورڈ یا ریکوری کوڈ کسی کو نہ بتائیں — قریب گو کا عملہ کبھی نہیں
						مانگے گا۔ دونوں کھو گئے؟ ہم سے رابطہ کریں: ہم تصدیق کر کے آپ کو ایک بار کا ری سیٹ کوڈ
						دیں گے۔
					</p>
				</>
			}
		/>
	);
}
