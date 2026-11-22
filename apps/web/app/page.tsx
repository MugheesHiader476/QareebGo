import { SITE } from '@/lib/site';

export default function Home() {
	return (
		<div className="py-6">
			{/* eslint-disable-next-line @next/next/no-img-element -- static brand logo */}
			<img src="/brand/qareebgo-logo-horizontal.svg" alt="QareebGo" width={240} height={64} />
			<h1 className="mt-6">Order from shops near you</h1>
			<p>
				QareebGo is an Android app for {SITE.city}: verified local shops list their products, you
				order and pay the shop directly, and a verified rider brings it to your door.
			</p>
			<p className="urdu" lang="ur" dir="rtl">
				قریب گو ایک اینڈرائیڈ ایپ ہے: اپنے ضلع کی تصدیق شدہ دکانوں سے آرڈر کریں، رقم براہِ راست دکان
				کو دیں، اور تصدیق شدہ رائیڈر سامان آپ کے دروازے تک پہنچائے گا۔
			</p>
			<a
				href={SITE.playStoreUrl}
				className="mt-4 inline-block rounded-lg bg-brand px-5 py-3 font-semibold text-white no-underline">
				Get it on Google Play · گوگل پلے سے حاصل کریں
			</a>
			<p className="mt-8 text-sm text-muted">
				Shopping happens only in the app. This website has the app&apos;s policies and support
				details.
			</p>
		</div>
	);
}
