import Link from 'next/link';

export default function NotFound() {
	return (
		<div className="py-16 text-center">
			<h1>Page not found</h1>
			<p className="urdu">یہ صفحہ نہیں ملا</p>
			<Link href="/">Back to QareebGo</Link>
		</div>
	);
}
